/**
 * Conformidade: AFD (Portaria 671), assinatura do espelho, biometria e direitos do titular (LGPD).
 */
import { onCall } from 'firebase-functions/v2/https';
import { defineString } from 'firebase-functions/params';
import type { Employee, PunchRecord, Tenant } from '../../../../shared/types';
import { DEFAULT_SETTINGS } from '../../../../shared/types';
import { computeTimesheet } from '../../../../shared/timesheet';
import { dateRange, localDate, monthRange } from '../../../../shared/time';
import { col, db } from '../core/app';
import { sha256Hex } from '../core/crypto';
import { audit, getEmployee, getSchedule, loadTimesheetData } from '../core/data';
import { fail, isDate, loadActiveTenant, requireCaller, str } from '../core/guards';
import { buildAfd, inPeriod, type AfdEntry } from '../core/afd';

/** Dados do desenvolvedor do REP-P (você), definidos no deploy: firebase functions:config / .env */
const REP_INPI_NUMBER = defineString('REP_INPI_NUMBER', { default: '00000000000000000' });
const DEVELOPER_ID = defineString('DEVELOPER_CNPJ', { default: '00000000000000' });

export const BIOMETRIC_TERM_VERSION = '2026-12-v1';

// ---------------------------------------------------------------------------
// AFD
// ---------------------------------------------------------------------------
export const exportAfd = onCall({ timeoutSeconds: 300, memory: '1GiB' }, async (req) => {
  const caller = requireCaller(req, ['admin']);
  const { start, end } = req.data as { start: string; end: string };
  if (!isDate(start) || !isDate(end) || start > end) fail('invalid-argument', 'Período inválido.');
  const tenant = await loadActiveTenant(caller.tenantId);
  const tz = tenant.settings?.timezone ?? DEFAULT_SETTINGS.timezone;

  // O AFD é cumulativo: tipos 2 e 5 anteriores ao período não entram, mas o NSR é contínuo.
  const [punchSnap, eventSnap] = await Promise.all([
    col(tenant.id, 'punches').where('localDate', '>=', start).where('localDate', '<=', end).get(),
    col(tenant.id, 'afdEvents').get(),
  ]);
  const entries: AfdEntry[] = [];
  let pending = 0;
  for (const d of punchSnap.docs) {
    const p = d.data() as PunchRecord;
    if (p.nsr === null || !p.hash) {
      pending++;
      continue;
    }
    entries.push({ kind: 'punch', nsr: p.nsr, markedAtMs: p.markedAtMs, recordedAtMs: p.recordedAtMs, cpf: p.cpf, collector: p.collector, online: p.online, hash: p.hash });
  }
  for (const d of eventSnap.docs) {
    const e = d.data();
    if (e.nsr === null) continue;
    const entry: AfdEntry =
      e.type === 2
        ? { kind: 'company', nsr: e.nsr, recordedAtMs: e.recordedAtMs, responsibleCpf: e.responsibleCpf }
        : { kind: 'employee', nsr: e.nsr, recordedAtMs: e.recordedAtMs, operation: e.operation, cpf: e.cpf, name: e.name, responsibleCpf: e.responsibleCpf };
    if (inPeriod(entry, start, end, tz)) entries.push(entry);
  }

  const afd = buildAfd({
    employer: { idType: tenant.employerIdType, id: tenant.employerId, legalName: tenant.legalName, address: tenant.address },
    developer: { idType: '1', id: DEVELOPER_ID.value(), inpiNumber: REP_INPI_NUMBER.value() },
    timeZone: tz,
    startDate: start,
    endDate: end,
    generatedAtMs: Date.now(),
    entries,
  });
  await audit(tenant.id, caller.uid, 'afd.export', { start, end, counts: afd.counts });
  return { fileName: afd.fileName, contentBase64: afd.content.toString('base64'), counts: afd.counts, pendingSequencing: pending };
});

// ---------------------------------------------------------------------------
// Espelho de ponto: assinatura eletrônica simples (Lei 14.063/2020) pelo colaborador
// ---------------------------------------------------------------------------
async function timesheetFor(tenant: Tenant, employee: Employee, month: string) {
  const { start, end } = monthRange(month);
  const tz = tenant.settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  const [schedule, data] = await Promise.all([getSchedule(tenant.id, employee.scheduleId), loadTimesheetData(tenant.id, employee.id, start, end)]);
  return computeTimesheet({ employeeId: employee.id, dates: dateRange(start, end), schedule, ...data, today: localDate(Date.now(), tz) });
}

export const signTimesheet = onCall(async (req) => {
  const caller = requireCaller(req, ['employee', 'manager', 'admin']);
  const month = str((req.data as { month: string }).month, 'mês');
  if (!/^\d{4}-\d{2}$/.test(month)) fail('invalid-argument', 'Mês inválido (AAAA-MM).');
  const tenant = await loadActiveTenant(caller.tenantId);
  const tz = tenant.settings?.timezone ?? DEFAULT_SETTINGS.timezone;
  if (month >= localDate(Date.now(), tz).slice(0, 7)) fail('failed-precondition', 'Só é possível assinar meses já encerrados.');
  const employee = await getEmployee(tenant.id, caller.employeeId ?? '');
  if (!employee) fail('not-found', 'Colaborador não encontrado.');
  const sheet = await timesheetFor(tenant, employee, month);
  const canonical = JSON.stringify({
    tenantId: tenant.id,
    employeeId: employee.id,
    cpf: employee.cpf,
    month,
    days: sheet.days.map((d) => ({ date: d.date, punches: d.punches.map((p) => p.time), worked: d.workedMinutes, balance: d.balanceMinutes })),
    totals: sheet.totals,
  });
  const hash = sha256Hex(canonical);
  const ref = col(tenant.id, 'timesheetSignatures').doc(`${employee.id}_${month}`);
  await ref.set({
    employeeId: employee.id,
    employeeName: employee.name,
    month,
    hash,
    totals: sheet.totals,
    signedAtMs: Date.now(),
    ip: req.rawRequest?.ip ?? null,
    userAgent: req.rawRequest?.headers['user-agent'] ?? null,
  });
  return { hash, totals: sheet.totals };
});

// ---------------------------------------------------------------------------
// Biometria facial (dado pessoal sensível — LGPD art. 5º II e art. 11)
// ---------------------------------------------------------------------------

/**
 * Salva o modelo facial do próprio colaborador. Guardamos SOMENTE o vetor numérico (embedding),
 * nunca a foto. Exige aceite do termo de biometria na mesma chamada.
 */
export const saveFaceTemplate = onCall(async (req) => {
  const caller = requireCaller(req, ['employee', 'manager', 'admin']);
  const { embedding, modelVersion, consentAccepted } = req.data as { embedding: number[]; modelVersion: string; consentAccepted: boolean };
  if (consentAccepted !== true) fail('failed-precondition', 'É necessário aceitar o termo de uso de biometria.');
  if (!Array.isArray(embedding) || embedding.length < 64 || embedding.length > 1024 || !embedding.every(Number.isFinite)) {
    fail('invalid-argument', 'Modelo facial inválido.');
  }
  const tenant = await loadActiveTenant(caller.tenantId);
  if (!tenant.settings.features.face) fail('failed-precondition', 'Reconhecimento facial não habilitado para esta empresa.');
  const employeeId = caller.employeeId ?? '';
  const now = Date.now();
  const batch = db.batch();
  batch.set(col(tenant.id, 'faceTemplates').doc(employeeId), {
    embedding: embedding.map((v) => Math.round(v * 1e6) / 1e6),
    modelVersion: str(modelVersion, 'modelVersion', { max: 40 }),
    createdAtMs: now,
  });
  batch.update(col(tenant.id, 'employees').doc(employeeId), {
    faceEnrolled: true,
    'consents.biometric': { accepted: true, version: BIOMETRIC_TERM_VERSION, atMs: now },
  });
  batch.set(col(tenant.id, 'consentLog').doc(), { employeeId, type: 'biometric', accepted: true, version: BIOMETRIC_TERM_VERSION, atMs: now, ip: req.rawRequest?.ip ?? null });
  await batch.commit();
  return { ok: true };
});

/** Revogação do consentimento (pelo titular) ou exclusão pelo RH: apaga o modelo facial. */
export const deleteFaceTemplate = onCall(async (req) => {
  const caller = requireCaller(req, ['employee', 'manager', 'admin']);
  const employeeId = str((req.data as { employeeId?: string })?.employeeId ?? caller.employeeId, 'employeeId');
  if (caller.role !== 'admin' && employeeId !== caller.employeeId) fail('permission-denied', 'Acesso negado.');
  const now = Date.now();
  const batch = db.batch();
  batch.delete(col(caller.tenantId, 'faceTemplates').doc(employeeId));
  batch.update(col(caller.tenantId, 'employees').doc(employeeId), {
    faceEnrolled: false,
    'consents.biometric': { accepted: false, version: BIOMETRIC_TERM_VERSION, atMs: now },
  });
  batch.set(col(caller.tenantId, 'consentLog').doc(), { employeeId, type: 'biometric', accepted: false, byUid: caller.uid, atMs: now });
  await batch.commit();
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Direitos do titular (LGPD art. 18): confirmação, acesso e portabilidade
// ---------------------------------------------------------------------------
export const recordConsent = onCall(async (req) => {
  const caller = requireCaller(req, ['employee', 'manager', 'admin']);
  const { type, version, accepted } = req.data as { type: string; version: string; accepted: boolean };
  if (!['privacy', 'location', 'whatsapp'].includes(type)) fail('invalid-argument', 'Tipo de termo inválido.');
  const now = Date.now();
  await col(caller.tenantId, 'employees').doc(caller.employeeId ?? '-').update({ [`consents.${type}`]: { accepted: !!accepted, version: str(version, 'versão'), atMs: now } });
  await col(caller.tenantId, 'consentLog').add({ employeeId: caller.employeeId, type, accepted: !!accepted, version, atMs: now, ip: req.rawRequest?.ip ?? null });
  return { ok: true };
});

export const exportMyData = onCall({ timeoutSeconds: 120 }, async (req) => {
  const caller = requireCaller(req, ['employee', 'manager', 'admin']);
  const employeeId = caller.employeeId ?? '';
  const employee = await getEmployee(caller.tenantId, employeeId);
  if (!employee) fail('not-found', 'Colaborador não encontrado.');
  const byEmployee = (name: string) => col(caller.tenantId, name).where('employeeId', '==', employeeId).get();
  const [punches, adjustments, requests, leaves, occurrences, consents, payslips, face] = await Promise.all([
    byEmployee('punches'),
    byEmployee('punchAdjustments'),
    byEmployee('adjustmentRequests'),
    byEmployee('leaves'),
    byEmployee('occurrences'),
    byEmployee('consentLog'),
    byEmployee('payslips'),
    col(caller.tenantId, 'faceTemplates').doc(employeeId).get(),
  ]);
  const rows = (s: FirebaseFirestore.QuerySnapshot) => s.docs.map((d) => ({ id: d.id, ...d.data() }));
  const { badgeTokenHash: _omit, ...profile } = employee;
  await audit(caller.tenantId, caller.uid, 'lgpd.exportMyData', { employeeId });
  return {
    generatedAt: new Date().toISOString(),
    controller: 'Seu empregador (controlador). JADS Ponto atua como operador dos dados.',
    profile,
    biometric: face.exists ? { enrolled: true, modelVersion: face.data()!.modelVersion, createdAtMs: face.data()!.createdAtMs, note: 'Guardamos apenas um vetor numérico, nunca a sua foto.' } : { enrolled: false },
    punches: rows(punches),
    adjustments: rows(adjustments),
    adjustmentRequests: rows(requests),
    leaves: rows(leaves),
    occurrences: rows(occurrences),
    consents: rows(consents),
    payslips: rows(payslips),
  };
});
