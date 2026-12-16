import { onCall } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions/v2';
import type { PunchInput, PunchRecord, Role, Tenant } from '../../../../shared/types';
import { DEFAULT_SETTINGS } from '../../../../shared/types';
import { localDate, localTime } from '../../../../shared/time';
import { col, db, tenantRef } from '../core/app';
import { hmacSha256, sha256Hex } from '../core/crypto';
import { getEmployees, getLocations, getLocationSecrets } from '../core/data';
import { fail, loadActiveTenant, requireCaller } from '../core/guards';
import { evaluatePunch, REJECT_MESSAGE } from '../core/punchRules';
import { punchHash, punchRecordBody } from '../core/afd';

export interface PunchResult {
  id: string;
  status: 'accepted' | 'duplicate' | 'rejected';
  message?: string;
  flags?: string[];
  localDate?: string;
  localTime?: string;
}

export interface Actor {
  role: Role;
  employeeId: string | null;
  deviceId: string | null;
  channel?: 'whatsapp';
}

/**
 * Núcleo de gravação de marcações — usado pelo app, pelo quiosque e pelo WhatsApp.
 * Idempotente: o mesmo `id` enviado duas vezes não duplica a marcação.
 */
export async function acceptPunches(tenant: Tenant, actor: Actor, inputs: PunchInput[]): Promise<PunchResult[]> {
  const settings = { ...DEFAULT_SETTINGS, ...tenant.settings, features: { ...DEFAULT_SETTINGS.features, ...tenant.settings?.features } };
  const tz = settings.timezone;
  const nowMs = Date.now();

  const [employees, locations, secrets, deviceSnap] = await Promise.all([
    getEmployees(tenant.id, inputs.map((i) => i?.employeeId).filter((x): x is string => typeof x === 'string')),
    getLocations(tenant.id),
    inputs.some((i) => i?.method === 'app_qr') ? getLocationSecrets(tenant.id) : Promise.resolve({} as Record<string, string>),
    actor.deviceId ? col(tenant.id, 'devices').doc(actor.deviceId).get() : Promise.resolve(null),
  ]);
  if (actor.role === 'kiosk' && deviceSnap?.data()?.status !== 'active') fail('permission-denied', 'Quiosque desativado.');
  const deviceLocationId = (deviceSnap?.data()?.locationId as string | undefined) ?? null;

  const results: PunchResult[] = [];
  // Ordena para que a checagem de "duplicada em < 1 min" funcione dentro do lote.
  const ordered = [...inputs].sort((a, b) => (a?.markedAtMs ?? 0) - (b?.markedAtMs ?? 0));
  const lastByEmployee = new Map<string, number | null>();

  for (const input of ordered) {
    const id = typeof input?.id === 'string' ? input.id : '';
    const ref = id ? col(tenant.id, 'punches').doc(id) : null;
    if (ref) {
      const existing = await ref.get();
      if (existing.exists) {
        const p = existing.data() as PunchRecord;
        results.push({ id, status: 'duplicate', flags: p.flags, localDate: p.localDate, localTime: p.localTime });
        continue;
      }
    }

    const employee = employees.get(input?.employeeId) ?? null;
    if (employee && !lastByEmployee.has(employee.id)) {
      const last = await col(tenant.id, 'punches')
        .where('employeeId', '==', employee.id)
        .orderBy('markedAtMs', 'desc')
        .limit(1)
        .get();
      lastByEmployee.set(employee.id, last.empty ? null : (last.docs[0].data().markedAtMs as number));
    }

    const evaluation = evaluatePunch(input, {
      nowMs,
      tenantId: tenant.id,
      settings,
      caller: { role: actor.role, employeeId: actor.employeeId, deviceLocationId, channel: actor.channel },
      employee,
      locations,
      locationSecret: (locId) => secrets[locId] ?? null,
      hmac: hmacSha256,
      sha256Hex,
      lastPunchMs: employee ? lastByEmployee.get(employee.id) ?? null : null,
    });

    if (!evaluation.ok || !ref || !employee) {
      const reason = evaluation.ok ? 'INVALID_PAYLOAD' : evaluation.reason;
      await col(tenant.id, 'punchRejections').add({
        punchId: id || null,
        employeeId: input?.employeeId ?? null,
        reason,
        actor,
        payload: JSON.parse(JSON.stringify({ ...input, badgeToken: input?.badgeToken ? '[redacted]' : null })),
        atMs: nowMs,
      });
      results.push({ id, status: 'rejected', message: REJECT_MESSAGE[reason] });
      continue;
    }

    const record: PunchRecord = {
      id,
      tenantId: tenant.id,
      employeeId: employee.id,
      employeeName: employee.name,
      cpf: employee.cpf,
      method: input.method,
      collector: evaluation.collector,
      markedAtMs: Math.round(input.markedAtMs),
      recordedAtMs: nowMs,
      localDate: localDate(input.markedAtMs, tz),
      localTime: localTime(input.markedAtMs, tz),
      online: evaluation.online,
      location: input.location
        ? { lat: input.location.lat, lng: input.location.lng, accuracy: input.location.accuracy ?? null, mocked: !!input.location.mocked }
        : null,
      locationId: evaluation.locationId,
      distanceM: evaluation.distanceM,
      flags: evaluation.flags,
      face: input.face ?? null,
      device: {
        id: input.device.id,
        model: input.device.model ?? null,
        os: input.device.os ?? null,
        appVersion: input.device.appVersion ?? null,
      },
      nsr: null,
      hash: null,
      sequencedAtMs: null,
    };

    try {
      await ref.create(record);
      lastByEmployee.set(employee.id, record.markedAtMs);
      results.push({ id, status: 'accepted', flags: record.flags, localDate: record.localDate, localTime: record.localTime });
    } catch (err: unknown) {
      // Corrida entre duas sincronizações do mesmo aparelho: já existe → idempotente.
      if ((err as { code?: number }).code === 6) results.push({ id, status: 'duplicate' });
      else throw err;
    }
  }
  return results;
}

/** Chamado pelo app e pelo quiosque para enviar marcações (online ou da fila offline). */
export const syncPunches = onCall({ enforceAppCheck: false }, async (req) => {
  const caller = requireCaller(req, ['employee', 'manager', 'admin', 'kiosk']);
  const punches = (req.data as { punches?: unknown })?.punches;
  if (!Array.isArray(punches) || punches.length === 0 || punches.length > 100) {
    fail('invalid-argument', 'Envie entre 1 e 100 marcações por vez.');
  }
  const tenant = await loadActiveTenant(caller.tenantId);
  const results = await acceptPunches(tenant, { role: caller.role, employeeId: caller.employeeId, deviceId: caller.deviceId }, punches as PunchInput[]);
  return { results, serverTimeMs: Date.now() };
});

/** Âncora de horário: o app calcula o deslocamento do relógio local em relação ao servidor. */
export const serverTime = onCall(async () => ({ nowMs: Date.now() }));

// ---------------------------------------------------------------------------
// Sequenciador de NSR
// ---------------------------------------------------------------------------

/**
 * Atribui NSR (sequencial, sem lacunas, por empresa) e o hash SHA-256 encadeado às marcações
 * e eventos do AFD, na ordem de gravação. Roda com 1 instância e concorrência 1 para evitar
 * disputa no contador — cada execução processa o lote pendente inteiro.
 */
export async function sequenceTenant(tenantId: string): Promise<number> {
  const tenantSnap = await tenantRef(tenantId).get();
  const tz = (tenantSnap.data()?.settings?.timezone as string | undefined) ?? DEFAULT_SETTINGS.timezone;
  const counterRef = col(tenantId, 'counters').doc('afd');
  let processed = 0;

  for (;;) {
    const n = await db.runTransaction(async (tx) => {
      const counter = await tx.get(counterRef);
      let nsr = (counter.data()?.nsr as number | undefined) ?? 0;
      let lastHash = (counter.data()?.lastPunchHash as string | undefined) ?? null;

      const [punches, events] = await Promise.all([
        tx.get(col(tenantId, 'punches').where('nsr', '==', null).orderBy('recordedAtMs').limit(200)),
        tx.get(col(tenantId, 'afdEvents').where('nsr', '==', null).orderBy('recordedAtMs').limit(100)),
      ]);
      const pending = [
        ...punches.docs.map((d) => ({ kind: 'punch' as const, d, at: d.data().recordedAtMs as number })),
        ...events.docs.map((d) => ({ kind: 'event' as const, d, at: d.data().recordedAtMs as number })),
      ].sort((a, b) => a.at - b.at || a.d.id.localeCompare(b.d.id));

      const now = Date.now();
      for (const item of pending) {
        nsr += 1;
        if (item.kind === 'punch') {
          const p = item.d.data() as PunchRecord;
          const body = punchRecordBody({
            nsr,
            markedAtMs: p.markedAtMs,
            recordedAtMs: p.recordedAtMs,
            timeZone: tz,
            cpf: p.cpf,
            collector: p.collector,
            online: p.online,
          });
          const hash = punchHash(body, lastHash);
          lastHash = hash;
          tx.update(item.d.ref, { nsr, hash, sequencedAtMs: now });
        } else {
          tx.update(item.d.ref, { nsr, sequencedAtMs: now });
        }
      }
      if (pending.length) tx.set(counterRef, { nsr, lastPunchHash: lastHash, updatedAtMs: now }, { merge: true });
      return pending.length;
    });
    processed += n;
    if (n < 100) break;
  }
  return processed;
}

const sequencerOpts = { maxInstances: 1, concurrency: 1, retry: true } as const;

export const sequencePunches = onDocumentCreated(
  { document: 'tenants/{tenantId}/punches/{punchId}', ...sequencerOpts },
  async (event) => {
    const n = await sequenceTenant(event.params.tenantId);
    if (n) logger.debug(`NSR atribuído a ${n} registro(s)`, { tenantId: event.params.tenantId });
  },
);

export const sequenceAfdEvents = onDocumentCreated(
  { document: 'tenants/{tenantId}/afdEvents/{eventId}', ...sequencerOpts },
  async (event) => {
    await sequenceTenant(event.params.tenantId);
  },
);
