import { onCall } from 'firebase-functions/v2/https';
import type { Tenant } from '../../../../shared/types';
import { DEFAULT_BRAND, DEFAULT_SETTINGS } from '../../../../shared/types';
import { isValidCnpj, isValidCpf, normalizeSlug, onlyDigits } from '../../../../shared/cpf';
import { auth, col, db, tenantRef } from '../core/app';
import { addAfdEvent } from '../core/data';
import { fail, requireSuperAdmin, str } from '../core/guards';
import { upsertEmployeeInternal } from './employees';

interface CreateTenantInput {
  name: string;
  legalName: string;
  employerId: string;
  address: string;
  slug?: string;
  plan?: string;
  trialDays?: number;
  brand?: Partial<Tenant['brand']>;
  admin: { name: string; cpf: string; password: string; email?: string };
}

/**
 * Onboarding de uma nova empresa cliente (somente o dono da plataforma — você).
 * Cria a empresa, o slug de login, o primeiro administrador e o evento tipo 2 do AFD.
 */
export const createTenant = onCall(async (req) => {
  const superUid = requireSuperAdmin(req);
  const data = req.data as CreateTenantInput;
  const name = str(data.name, 'nome fantasia', { min: 2, max: 80 });
  const legalName = str(data.legalName, 'razão social', { min: 2, max: 150 });
  const employerId = onlyDigits(str(data.employerId, 'CNPJ/CPF'));
  const employerIdType = employerId.length === 14 ? '1' : '2';
  if (employerIdType === '1' ? !isValidCnpj(employerId) : !isValidCpf(employerId)) fail('invalid-argument', 'CNPJ/CPF do empregador inválido.');
  const slug = normalizeSlug(data.slug || name);
  if (slug.length < 3) fail('invalid-argument', 'Código da empresa muito curto.');
  if (!data.admin) fail('invalid-argument', 'Informe o administrador da empresa.');
  // Valida TUDO antes de reservar o código: uma falha depois não pode deixar o código "preso".
  str(data.admin.name, 'nome do administrador', { min: 3, max: 120 });
  const adminCpf = onlyDigits(str(data.admin.cpf, 'CPF do administrador'));
  if (!isValidCpf(adminCpf)) fail('invalid-argument', 'CPF do administrador inválido.');
  str(data.admin.password, 'senha provisória', { min: 8, max: 64 });

  const ref = db.collection('tenants').doc();
  const slugRef = db.collection('tenantSlugs').doc(slug);
  const tenant: Omit<Tenant, 'id'> & Record<string, unknown> = {
    slug,
    name,
    legalName,
    employerId,
    employerIdType,
    address: str(data.address, 'endereço', { max: 100 }),
    status: 'trial',
    plan: data.plan || 'mvp',
    trialEndsAtMs: Date.now() + (data.trialDays ?? 14) * 86400000,
    brand: { ...DEFAULT_BRAND, ...(data.brand ?? {}) },
    settings: DEFAULT_SETTINGS,
    createdAtMs: Date.now(),
    createdBy: superUid,
  };

  await db.runTransaction(async (tx) => {
    const existing = await tx.get(slugRef);
    if (existing.exists) fail('already-exists', `O código "${slug}" já está em uso.`);
    tx.set(ref, tenant);
    tx.set(slugRef, { tenantId: ref.id, name, brand: tenant.brand, active: true });
    tx.set(col(ref.id, 'counters').doc('afd'), { nsr: 0, lastPunchHash: null });
  });

  try {
    const { employeeId } = await upsertEmployeeInternal(
      { id: ref.id, ...(tenant as Omit<Tenant, 'id'>) },
      { ...data.admin, role: 'admin' },
      { uid: superUid, employeeId: null },
    );
    await addAfdEvent(ref.id, { type: 2, responsibleCpf: adminCpf });
    return { tenantId: ref.id, slug, adminEmployeeId: employeeId };
  } catch (err) {
    // Desfaz a criação para liberar o código de acesso e não deixar empresa sem administrador.
    await removeTenantData(ref.id, slug).catch(() => undefined);
    throw err;
  }
});

/** Apaga a empresa, o código de acesso, os logins e os vínculos de WhatsApp. */
async function removeTenantData(tenantId: string, slug: string): Promise<void> {
  const [employees, devices] = await Promise.all([col(tenantId, 'employees').get(), col(tenantId, 'devices').get()]);
  const uids = [...employees.docs.map((d) => d.data().uid), ...devices.docs.map((d) => d.data().uid)].filter(
    (u): u is string => typeof u === 'string',
  );
  if (uids.length) await auth.deleteUsers(uids);
  const phones = employees.docs.map((d) => d.data().phone).filter((p): p is string => typeof p === 'string');
  await Promise.all(phones.map((p) => db.collection('whatsappIndex').doc(p).delete()));
  const slugSnap = await db.collection('tenantSlugs').doc(slug).get();
  if (slugSnap.exists && slugSnap.data()?.tenantId === tenantId) await slugSnap.ref.delete();
  await db.recursiveDelete(tenantRef(tenantId));
}

/**
 * Exclui uma empresa de TESTE (status trial/suspensa/cancelada) que ainda não tem marcações.
 * Empresas com marcações não podem ser apagadas aqui: registros de ponto têm guarda legal.
 */
export const deleteTenant = onCall({ timeoutSeconds: 300 }, async (req) => {
  requireSuperAdmin(req);
  const { tenantId, confirmSlug } = req.data as { tenantId: string; confirmSlug: string };
  const snap = await tenantRef(str(tenantId, 'tenantId')).get();
  if (!snap.exists) fail('not-found', 'Empresa não encontrada.');
  const t = snap.data() as Tenant;
  if (confirmSlug !== t.slug) fail('invalid-argument', 'Digite o código da empresa para confirmar.');
  if (t.status === 'active') fail('failed-precondition', 'Suspenda a empresa antes de excluí-la.');
  const punches = await col(snap.id, 'punches').limit(1).get();
  if (!punches.empty) fail('failed-precondition', 'A empresa já tem marcações de ponto; por obrigação legal elas não podem ser apagadas por aqui.');
  await removeTenantData(snap.id, t.slug);
  return { ok: true };
});

export const setTenantStatus = onCall(async (req) => {
  requireSuperAdmin(req);
  const { tenantId, status } = req.data as { tenantId: string; status: Tenant['status'] };
  if (!['trial', 'active', 'suspended', 'cancelled'].includes(status)) fail('invalid-argument', 'Status inválido.');
  const snap = await tenantRef(str(tenantId, 'tenantId')).get();
  if (!snap.exists) fail('not-found', 'Empresa não encontrada.');
  await snap.ref.update({ status, statusChangedAtMs: Date.now() });
  return { ok: true };
});
