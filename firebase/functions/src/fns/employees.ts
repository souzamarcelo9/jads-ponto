import { onCall } from 'firebase-functions/v2/https';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import type { Employee, PunchMethod, Role, Tenant } from '../../../../shared/types';
import { employeeLoginEmail, isValidCpf, onlyDigits, toE164BR } from '../../../../shared/cpf';
import { buildBadgeToken } from '../../../../shared/qr';
import { auth, col, db } from '../core/app';
import { randomToken, sha256Hex } from '../core/crypto';
import { addAfdEvent, audit, getEmployee } from '../core/data';
import { fail, isDate, loadActiveTenant, requireCaller, str } from '../core/guards';

const METHODS: PunchMethod[] = ['app_gps', 'app_qr', 'app_face', 'kiosk_qr', 'kiosk_face', 'whatsapp', 'web'];

export interface EmployeeInput {
  id?: string;
  name: string;
  cpf: string;
  email?: string;
  phone?: string;
  position?: string;
  department?: string;
  role?: Exclude<Role, 'kiosk'>;
  scheduleId?: string | null;
  locationIds?: string[];
  admissionDate?: string;
  allowedMethods?: PunchMethod[];
  admissionChecklist?: Record<string, boolean>;
  password?: string;
}

async function responsibleCpf(tenantId: string, employeeId: string | null): Promise<string> {
  if (!employeeId) return '0';
  return (await getEmployee(tenantId, employeeId))?.cpf ?? '0';
}

/** Cria ou atualiza colaborador + usuário de login (CPF + senha) + claims. */
export async function upsertEmployeeInternal(
  tenant: Tenant,
  data: EmployeeInput,
  actor: { uid: string; employeeId: string | null },
): Promise<{ employeeId: string }> {
  const name = str(data.name, 'nome', { min: 3, max: 120 });
  const cpf = onlyDigits(str(data.cpf, 'CPF'));
  if (!isValidCpf(cpf)) fail('invalid-argument', 'CPF inválido.');
  const role = data.role ?? 'employee';
  if (!['employee', 'manager', 'admin'].includes(role)) fail('invalid-argument', 'Perfil inválido.');
  const allowedMethods = (data.allowedMethods ?? []).filter((m) => METHODS.includes(m));
  const phone = data.phone ? toE164BR(data.phone) : null;
  if (data.phone && !phone) fail('invalid-argument', 'Telefone inválido. Use DDD + número.');
  if (data.admissionDate && !isDate(data.admissionDate)) fail('invalid-argument', 'Data de admissão inválida.');

  const employees = col(tenant.id, 'employees');
  const dup = await employees.where('cpf', '==', cpf).limit(2).get();
  const clash = dup.docs.find((d) => d.id !== data.id);
  if (clash) fail('already-exists', 'Já existe um colaborador com este CPF.');

  const isNew = !data.id;
  const ref = isNew ? employees.doc() : employees.doc(data.id!);
  const before = isNew ? null : ((await ref.get()).data() as Employee | undefined);
  if (!isNew && !before) fail('not-found', 'Colaborador não encontrado.');

  const loginEmail = employeeLoginEmail(tenant.slug, cpf);
  let uid = before?.uid ?? null;
  if (!uid) {
    const password = str(data.password, 'senha inicial', { min: 8, max: 64 });
    try {
      const user = await auth.createUser({ email: loginEmail, password, displayName: name });
      uid = user.uid;
    } catch (e: unknown) {
      if ((e as { code?: string }).code === 'auth/email-already-exists') {
        uid = (await auth.getUserByEmail(loginEmail)).uid;
        await auth.updateUser(uid, { password, displayName: name, disabled: false });
      } else throw e;
    }
  } else {
    await auth.updateUser(uid, { email: loginEmail, displayName: name, ...(data.password ? { password: data.password } : {}) });
  }
  await auth.setCustomUserClaims(uid, { tenantId: tenant.id, role, employeeId: ref.id });

  const doc: Partial<Employee> & Record<string, unknown> = {
    uid,
    name,
    cpf,
    email: data.email?.trim() || null,
    phone,
    position: data.position?.trim() || null,
    department: data.department?.trim() || null,
    role,
    scheduleId: data.scheduleId || null,
    locationIds: Array.isArray(data.locationIds) ? data.locationIds.slice(0, 50) : [],
    allowedMethods,
    admissionDate: data.admissionDate || null,
    admissionChecklist: data.admissionChecklist ?? before?.admissionChecklist ?? {},
    updatedAtMs: Date.now(),
  };
  if (isNew) {
    Object.assign(doc, { active: true, faceEnrolled: false, mustChangePassword: true, consents: {}, createdAtMs: Date.now() });
  } else if (data.password) {
    doc.mustChangePassword = true;
  }
  await ref.set(doc, { merge: true });

  // Índice global para o ponto por WhatsApp (telefone → colaborador).
  if (before?.phone && before.phone !== phone) await db.collection('whatsappIndex').doc(before.phone).delete();
  if (phone) await db.collection('whatsappIndex').doc(phone).set({ tenantId: tenant.id, employeeId: ref.id });

  const changedForAfd = isNew || before?.name !== name || before?.cpf !== cpf;
  if (changedForAfd) {
    await addAfdEvent(tenant.id, {
      type: 5,
      operation: isNew ? 'I' : 'A',
      cpf,
      name,
      responsibleCpf: await responsibleCpf(tenant.id, actor.employeeId),
    });
  }
  await audit(tenant.id, actor.uid, isNew ? 'employee.create' : 'employee.update', { employeeId: ref.id });
  return { employeeId: ref.id };
}

export const upsertEmployee = onCall(async (req) => {
  const caller = requireCaller(req, ['admin']);
  const tenant = await loadActiveTenant(caller.tenantId);
  return upsertEmployeeInternal(tenant, req.data as EmployeeInput, caller);
});

/** Desliga (ou reativa) o colaborador. Ao desligar, apaga a biometria imediatamente (LGPD). */
export const setEmployeeActive = onCall(async (req) => {
  const caller = requireCaller(req, ['admin']);
  const { employeeId, active, terminationDate } = req.data as { employeeId: string; active: boolean; terminationDate?: string };
  const emp = await getEmployee(caller.tenantId, str(employeeId, 'employeeId'));
  if (!emp) fail('not-found', 'Colaborador não encontrado.');
  if (emp.uid) await auth.updateUser(emp.uid, { disabled: !active });
  if (emp.uid && !active) await auth.revokeRefreshTokens(emp.uid);

  const ref = col(caller.tenantId, 'employees').doc(emp.id);
  if (!active) {
    await col(caller.tenantId, 'faceTemplates').doc(emp.id).delete();
    if (emp.phone) await db.collection('whatsappIndex').doc(emp.phone).delete();
    await ref.update({
      active: false,
      faceEnrolled: false,
      badgeTokenHash: null,
      terminationDate: isDate(terminationDate) ? terminationDate : new Date().toISOString().slice(0, 10),
      updatedAtMs: Date.now(),
    });
  } else {
    await ref.update({ active: true, terminationDate: null, updatedAtMs: Date.now() });
    if (emp.phone) await db.collection('whatsappIndex').doc(emp.phone).set({ tenantId: caller.tenantId, employeeId: emp.id });
  }
  await addAfdEvent(caller.tenantId, {
    type: 5,
    operation: active ? 'I' : 'E',
    cpf: emp.cpf,
    name: emp.name,
    responsibleCpf: await responsibleCpf(caller.tenantId, caller.employeeId),
  });
  await audit(caller.tenantId, caller.uid, active ? 'employee.reactivate' : 'employee.deactivate', { employeeId: emp.id });
  return { ok: true };
});

/** Gera um novo crachá QR (revoga o anterior). O token fica legível só pelo próprio colaborador e pelo RH. */
export const issueBadge = onCall(async (req) => {
  const caller = requireCaller(req, ['admin', 'manager', 'employee']);
  const employeeId = str((req.data as { employeeId?: string })?.employeeId ?? caller.employeeId, 'employeeId');
  if (caller.role === 'employee' && employeeId !== caller.employeeId) fail('permission-denied', 'Acesso negado.');
  const emp = await getEmployee(caller.tenantId, employeeId);
  if (!emp || !emp.active) fail('not-found', 'Colaborador não encontrado.');
  const token = buildBadgeToken(caller.tenantId, emp.id, randomToken(18));
  const ref = col(caller.tenantId, 'employees').doc(emp.id);
  await db.runTransaction(async (tx) => {
    tx.update(ref, { badgeTokenHash: sha256Hex(token), badgeIssuedAtMs: Date.now() });
    tx.set(ref.collection('private').doc('badge'), { token, issuedAtMs: Date.now() });
  });
  await audit(caller.tenantId, caller.uid, 'badge.issue', { employeeId: emp.id });
  return { token };
});

export const resetEmployeePassword = onCall(async (req) => {
  const caller = requireCaller(req, ['admin']);
  const { employeeId, password } = req.data as { employeeId: string; password: string };
  const emp = await getEmployee(caller.tenantId, str(employeeId, 'employeeId'));
  if (!emp?.uid) fail('not-found', 'Colaborador não encontrado.');
  await auth.updateUser(emp.uid, { password: str(password, 'senha', { min: 8, max: 64 }) });
  await auth.revokeRefreshTokens(emp.uid);
  await col(caller.tenantId, 'employees').doc(emp.id).update({ mustChangePassword: true });
  await audit(caller.tenantId, caller.uid, 'employee.resetPassword', { employeeId: emp.id });
  return { ok: true };
});

/** Mantém a cópia pública da marca (usada na tela de login) em sincronia com a empresa. */
export const syncTenantPublicProfile = onDocumentUpdated('tenants/{tenantId}', async (event) => {
  const after = event.data?.after.data() as Tenant | undefined;
  const before = event.data?.before.data() as Tenant | undefined;
  if (!after) return;
  if (JSON.stringify(after.brand) === JSON.stringify(before?.brand) && after.name === before?.name && after.status === before?.status) return;
  await db.collection('tenantSlugs').doc(after.slug).set(
    { tenantId: event.params.tenantId, name: after.name, brand: after.brand, active: after.status === 'active' || after.status === 'trial', updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
});
