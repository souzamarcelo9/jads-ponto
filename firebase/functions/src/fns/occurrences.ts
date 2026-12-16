import { onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions/v2';
import type { Employee, Occurrence, PunchAdjustment, Tenant } from '../../../../shared/types';
import { DEFAULT_SETTINGS } from '../../../../shared/types';
import { computeTimesheet } from '../../../../shared/timesheet';
import { addDays, dateRange, localDate } from '../../../../shared/time';
import { col, db } from '../core/app';
import { audit, getSchedule, loadTimesheetData } from '../core/data';
import { fail, isDate, isTime, requireCaller, str } from '../core/guards';

const occurrenceId = (o: Occurrence) =>
  `${o.date}_${o.employeeId}_${o.type}${o.punchIds?.length === 1 ? `_${o.punchIds[0]}` : ''}`.slice(0, 1400);

/**
 * Recalcula o Relatório de Ocorrências de um colaborador num período.
 * Mantém status/observação que o RH já tenha dado; remove ocorrências que deixaram de existir
 * (ex.: após um ajuste aprovado) se ainda estiverem "abertas".
 */
export async function recomputeEmployeeOccurrences(tenant: Tenant, employee: Employee, start: string, end: string): Promise<number> {
  const tz = tenant.settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  const today = localDate(Date.now(), tz);
  const schedule = await getSchedule(tenant.id, employee.scheduleId);
  // Carrega 1 dia antes para avaliar interjornada no primeiro dia.
  const data = await loadTimesheetData(tenant.id, employee.id, addDays(start, -1), end);
  const prev = computeTimesheet({
    employeeId: employee.id,
    dates: [addDays(start, -1)],
    schedule,
    ...data,
    today,
  }).days[0];
  const { days } = computeTimesheet({
    employeeId: employee.id,
    dates: dateRange(start, end).filter((d) => (!employee.admissionDate || d >= employee.admissionDate) && (!employee.terminationDate || d <= employee.terminationDate)),
    schedule,
    ...data,
    today,
    previousDayLastPunchMinutes: prev?.punches.length ? prev.punches[prev.punches.length - 1].minutes : null,
  });

  const found = days.flatMap((d) => d.occurrences);
  const existing = await col(tenant.id, 'occurrences')
    .where('employeeId', '==', employee.id)
    .where('date', '>=', start)
    .where('date', '<=', end)
    .get();
  const keep = new Set(found.map(occurrenceId));
  const batch = db.batch();
  for (const doc of existing.docs) {
    if (!keep.has(doc.id) && (doc.data().status ?? 'open') === 'open') batch.delete(doc.ref);
  }
  const existingIds = new Set(existing.docs.map((d) => d.id));
  for (const o of found) {
    const ref = col(tenant.id, 'occurrences').doc(occurrenceId(o));
    const base = { ...o, employeeName: employee.name, updatedAtMs: Date.now() };
    batch.set(ref, existingIds.has(ref.id) ? base : { ...base, status: 'open', createdAtMs: Date.now() }, { merge: true });
  }
  await batch.commit();
  return found.length;
}

/** Todo dia às 03:00 (Brasília) recalcula os últimos 3 dias (pega marcações offline tardias). */
export const nightlyOccurrences = onSchedule(
  { schedule: '0 3 * * *', timeZone: 'America/Sao_Paulo', timeoutSeconds: 540, memory: '512MiB' },
  async () => {
    const tenants = await db.collection('tenants').where('status', 'in', ['trial', 'active']).get();
    for (const t of tenants.docs) {
      const tenant = { id: t.id, ...t.data() } as Tenant;
      const tz = tenant.settings?.timezone ?? DEFAULT_SETTINGS.timezone;
      const end = addDays(localDate(Date.now(), tz), -1);
      const start = addDays(end, -2);
      const emps = await col(tenant.id, 'employees').where('active', '==', true).get();
      let total = 0;
      for (const e of emps.docs) {
        try {
          total += await recomputeEmployeeOccurrences(tenant, { id: e.id, ...e.data() } as Employee, start, end);
        } catch (err) {
          logger.error('Falha ao calcular ocorrências', { tenantId: tenant.id, employeeId: e.id, err });
        }
      }
      logger.info(`Ocorrências recalculadas`, { tenantId: tenant.id, total });
    }
  },
);

export const recomputeOccurrences = onCall({ timeoutSeconds: 300 }, async (req) => {
  const caller = requireCaller(req, ['admin', 'manager']);
  const { start, end, employeeId } = req.data as { start: string; end: string; employeeId?: string };
  if (!isDate(start) || !isDate(end) || start > end) fail('invalid-argument', 'Período inválido.');
  if (dateRange(start, end).length > 62) fail('invalid-argument', 'Período máximo: 62 dias.');
  const tenantSnap = await db.collection('tenants').doc(caller.tenantId).get();
  const tenant = { id: tenantSnap.id, ...tenantSnap.data() } as Tenant;
  const emps = employeeId
    ? [await col(caller.tenantId, 'employees').doc(employeeId).get()]
    : (await col(caller.tenantId, 'employees').where('active', '==', true).get()).docs;
  let total = 0;
  for (const e of emps) if (e.exists) total += await recomputeEmployeeOccurrences(tenant, { id: e.id, ...e.data() } as Employee, start, end);
  return { total };
});

/** RH aprova/recusa solicitações de ajuste. As marcações originais NUNCA são alteradas. */
export const reviewAdjustment = onCall(async (req) => {
  const caller = requireCaller(req, ['admin', 'manager']);
  const { requestId, approve, note } = req.data as { requestId: string; approve: boolean; note?: string };
  const reqRef = col(caller.tenantId, 'adjustmentRequests').doc(str(requestId, 'requestId'));
  const snap = await reqRef.get();
  if (!snap.exists) fail('not-found', 'Solicitação não encontrada.');
  const r = snap.data()!;
  if (r.status !== 'pending') fail('failed-precondition', 'Solicitação já analisada.');
  if (r.kind === 'include' && (!isDate(r.date) || !isTime(r.time))) fail('invalid-argument', 'Solicitação com data/hora inválida.');

  await db.runTransaction(async (tx) => {
    tx.update(reqRef, { status: approve ? 'approved' : 'rejected', reviewedBy: caller.uid, reviewedAtMs: Date.now(), reviewNote: note ?? null });
    if (approve) {
      const adj: Omit<PunchAdjustment, 'id'> = {
        employeeId: r.employeeId,
        kind: r.kind,
        date: r.date,
        time: r.time ?? undefined,
        punchId: r.punchId ?? undefined,
        reason: r.reason,
        requestId: reqRef.id,
        approvedBy: caller.uid,
        approvedAtMs: Date.now(),
      };
      tx.set(col(caller.tenantId, 'punchAdjustments').doc(), adj);
    }
  });
  await audit(caller.tenantId, caller.uid, approve ? 'adjustment.approve' : 'adjustment.reject', { requestId });
  if (approve) {
    const tenantSnap = await db.collection('tenants').doc(caller.tenantId).get();
    const empSnap = await col(caller.tenantId, 'employees').doc(r.employeeId).get();
    if (empSnap.exists) {
      await recomputeEmployeeOccurrences(
        { id: tenantSnap.id, ...tenantSnap.data() } as Tenant,
        { id: empSnap.id, ...empSnap.data() } as Employee,
        r.date,
        r.date,
      );
    }
  }
  return { ok: true };
});
