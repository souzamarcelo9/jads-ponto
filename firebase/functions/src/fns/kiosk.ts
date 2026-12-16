/**
 * Quiosque (equivalente ao "PontoREP"): um tablet/celular fixo na empresa onde todos
 * registram o ponto por crachá QR ou reconhecimento facial — inclusive sem internet.
 */
import { onCall } from 'firebase-functions/v2/https';
import type { Employee, Tenant, WorkLocation } from '../../../../shared/types';
import { normalizeSlug } from '../../../../shared/cpf';
import { signLocationQr } from '../../../../shared/qr';
import { auth, col, db } from '../core/app';
import { activationCode, hmacSha256, sha256Hex } from '../core/crypto';
import { audit, ensureLocationSecret } from '../core/data';
import { fail, loadActiveTenant, requireCaller, str } from '../core/guards';

const ACTIVATION_TTL_MS = 24 * 60 * 60 * 1000;

export const createKioskActivation = onCall(async (req) => {
  const caller = requireCaller(req, ['admin']);
  const { name, locationId } = req.data as { name: string; locationId: string };
  const loc = await col(caller.tenantId, 'locations').doc(str(locationId, 'local')).get();
  if (!loc.exists) fail('not-found', 'Local não encontrado.');
  const code = activationCode();
  const ref = col(caller.tenantId, 'devices').doc();
  await ref.set({
    name: str(name, 'nome do quiosque', { max: 60 }),
    locationId: loc.id,
    status: 'pending',
    activationCodeHash: sha256Hex(code.replace('-', '')),
    activationExpiresAtMs: Date.now() + ACTIVATION_TTL_MS,
    createdAtMs: Date.now(),
  });
  await audit(caller.tenantId, caller.uid, 'kiosk.create', { deviceId: ref.id });
  return { deviceId: ref.id, code, expiresInHours: 24 };
});

/** Sem login: o tablet troca código da empresa + código de ativação por um token de quiosque. */
export const activateKiosk = onCall(async (req) => {
  const { slug, code } = req.data as { slug: string; code: string };
  const slugSnap = await db.collection('tenantSlugs').doc(normalizeSlug(str(slug, 'código da empresa'))).get();
  if (!slugSnap.exists) fail('not-found', 'Empresa não encontrada.');
  const tenantId = slugSnap.data()!.tenantId as string;
  await loadActiveTenant(tenantId);
  const codeHash = sha256Hex(str(code, 'código de ativação').toUpperCase().replace(/[^A-Z0-9]/g, ''));
  const found = await col(tenantId, 'devices').where('activationCodeHash', '==', codeHash).limit(1).get();
  const device = found.docs[0];
  if (!device || device.data().status !== 'pending' || device.data().activationExpiresAtMs < Date.now()) {
    fail('permission-denied', 'Código de ativação inválido ou expirado.');
  }
  const uid = `kiosk_${tenantId}_${device.id}`;
  try {
    await auth.getUser(uid);
    await auth.updateUser(uid, { disabled: false });
  } catch {
    await auth.createUser({ uid, displayName: `Quiosque ${device.data().name}` });
  }
  await auth.setCustomUserClaims(uid, { tenantId, role: 'kiosk', deviceId: device.id });
  await device.ref.update({ status: 'active', uid, activationCodeHash: null, activatedAtMs: Date.now() });
  // Requer o papel "Service Account Token Creator" na conta de serviço das Functions.
  const token = await auth.createCustomToken(uid, { tenantId, role: 'kiosk', deviceId: device.id });
  return { token, tenantId, deviceId: device.id };
});

/**
 * Pacote que o quiosque guarda (criptografado) para operar offline:
 * colaboradores ativos, hashes dos crachás, modelos faciais e o segredo do QR dinâmico.
 */
export const kioskBootstrap = onCall(async (req) => {
  const caller = requireCaller(req, ['kiosk']);
  const tenant: Tenant = await loadActiveTenant(caller.tenantId);
  const deviceRef = col(caller.tenantId, 'devices').doc(caller.deviceId ?? '-');
  const device = await deviceRef.get();
  if (!device.exists || device.data()!.status !== 'active') fail('permission-denied', 'Quiosque desativado pelo RH.');
  const locationId = device.data()!.locationId as string;

  const [locSnap, empSnap, faceSnap, secret] = await Promise.all([
    col(caller.tenantId, 'locations').doc(locationId).get(),
    col(caller.tenantId, 'employees').where('active', '==', true).get(),
    tenant.settings.features.face ? col(caller.tenantId, 'faceTemplates').get() : Promise.resolve(null),
    ensureLocationSecret(caller.tenantId, locationId),
  ]);

  const employees = empSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as Employee)
    // Quiosque vê apenas quem trabalha neste local (ou quem não tem local restrito).
    .filter((e) => !e.locationIds?.length || e.locationIds.includes(locationId))
    .map((e) => ({
      id: e.id,
      name: e.name,
      badgeTokenHash: e.badgeTokenHash ?? null,
      allowedMethods: e.allowedMethods ?? [],
      faceEnrolled: !!e.faceEnrolled,
    }));
  const allowed = new Set(employees.map((e) => e.id));
  const faceTemplates = faceSnap
    ? faceSnap.docs
        .filter((d) => allowed.has(d.id))
        .map((d) => ({ employeeId: d.id, embedding: d.data().embedding as number[], modelVersion: d.data().modelVersion as string }))
    : [];

  await deviceRef.update({ lastBootstrapAtMs: Date.now(), employeeCount: employees.length });
  return {
    tenant: { id: tenant.id, name: tenant.name, legalName: tenant.legalName, brand: tenant.brand, settings: tenant.settings },
    device: { id: device.id, name: device.data()!.name, locationId },
    location: locSnap.exists ? ({ id: locSnap.id, ...locSnap.data() } as WorkLocation) : null,
    qrSecret: secret,
    employees,
    faceTemplates,
    issuedAtMs: Date.now(),
  };
});

export const revokeKiosk = onCall(async (req) => {
  const caller = requireCaller(req, ['admin']);
  const deviceId = str((req.data as { deviceId: string }).deviceId, 'deviceId');
  const ref = col(caller.tenantId, 'devices').doc(deviceId);
  const snap = await ref.get();
  if (!snap.exists) fail('not-found', 'Quiosque não encontrado.');
  const uid = snap.data()!.uid as string | undefined;
  if (uid) {
    await auth.updateUser(uid, { disabled: true });
    await auth.revokeRefreshTokens(uid);
  }
  await ref.update({ status: 'revoked', revokedAtMs: Date.now() });
  await audit(caller.tenantId, caller.uid, 'kiosk.revoke', { deviceId });
  return { ok: true };
});

/** QR estático para imprimir e afixar no local (ou girar o segredo, invalidando os antigos). */
export const getLocationQr = onCall(async (req) => {
  const caller = requireCaller(req, ['admin']);
  const { locationId, rotate } = req.data as { locationId: string; rotate?: boolean };
  const loc = await col(caller.tenantId, 'locations').doc(str(locationId, 'local')).get();
  if (!loc.exists) fail('not-found', 'Local não encontrado.');
  const secret = await ensureLocationSecret(caller.tenantId, loc.id, !!rotate);
  if (rotate) await audit(caller.tenantId, caller.uid, 'location.rotateQr', { locationId: loc.id });
  return { qr: signLocationQr(hmacSha256, secret, caller.tenantId, loc.id, 0), name: loc.data()!.name };
});
