import { FieldValue } from 'firebase-admin/firestore';
import type {
  Employee,
  Leave,
  PunchAdjustment,
  PunchRecord,
  Schedule,
  WorkLocation,
} from '../../../../shared/types';
import type { PunchLite } from '../../../../shared/timesheet';
import { col, db, tenantRef } from './app';
import { randomToken } from './crypto';

export async function getEmployee(tenantId: string, employeeId: string): Promise<Employee | null> {
  const snap = await col(tenantId, 'employees').doc(employeeId).get();
  return snap.exists ? ({ id: snap.id, ...snap.data() } as Employee) : null;
}

export async function getEmployees(tenantId: string, ids: string[]): Promise<Map<string, Employee>> {
  const out = new Map<string, Employee>();
  const unique = [...new Set(ids)];
  if (!unique.length) return out;
  const refs = unique.map((id) => col(tenantId, 'employees').doc(id));
  const snaps = await db.getAll(...refs);
  for (const s of snaps) if (s.exists) out.set(s.id, { id: s.id, ...s.data() } as Employee);
  return out;
}

export async function getLocations(tenantId: string): Promise<WorkLocation[]> {
  const snap = await col(tenantId, 'locations').get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as WorkLocation);
}

const secretsRef = (tenantId: string) => col(tenantId, 'private').doc('locationSecrets');

/** Segredos dos QR Codes de local — nunca legíveis pelo cliente (regra `private`). */
export async function getLocationSecrets(tenantId: string): Promise<Record<string, string>> {
  const snap = await secretsRef(tenantId).get();
  return (snap.data() as Record<string, string> | undefined) ?? {};
}

export async function ensureLocationSecret(tenantId: string, locationId: string, rotate = false): Promise<string> {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(secretsRef(tenantId));
    const current = (snap.data() as Record<string, string> | undefined)?.[locationId];
    if (current && !rotate) return current;
    const secret = randomToken(32);
    tx.set(secretsRef(tenantId), { [locationId]: secret }, { merge: true });
    return secret;
  });
}

export async function audit(
  tenantId: string,
  actorUid: string,
  action: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  await col(tenantId, 'auditLog').add({ actorUid, action, details, atMs: Date.now() });
}

/**
 * Eventos que entram no AFD além das marcações (tipo 2 = empresa, tipo 5 = empregado).
 * Recebem NSR do mesmo sequenciador das marcações.
 */
export async function addAfdEvent(
  tenantId: string,
  event:
    | { type: 2; responsibleCpf: string }
    | { type: 5; operation: 'I' | 'A' | 'E'; cpf: string; name: string; responsibleCpf: string },
): Promise<void> {
  await col(tenantId, 'afdEvents').add({ ...event, recordedAtMs: Date.now(), nsr: null });
}

export async function getSchedule(tenantId: string, scheduleId: string | null | undefined): Promise<Schedule | null> {
  if (!scheduleId) return null;
  const snap = await col(tenantId, 'schedules').doc(scheduleId).get();
  return snap.exists ? ({ id: snap.id, ...snap.data() } as Schedule) : null;
}

export interface TimesheetData {
  punches: PunchLite[];
  adjustments: PunchAdjustment[];
  leaves: Leave[];
  holidays: Set<string>;
}

/** Carrega tudo o que o motor de jornada precisa para um colaborador num período. */
export async function loadTimesheetData(
  tenantId: string,
  employeeId: string,
  start: string,
  end: string,
): Promise<TimesheetData> {
  const [punchSnap, adjSnap, leaveSnap, holidaySnap] = await Promise.all([
    col(tenantId, 'punches')
      .where('employeeId', '==', employeeId)
      .where('localDate', '>=', start)
      .where('localDate', '<=', end)
      .get(),
    col(tenantId, 'punchAdjustments')
      .where('employeeId', '==', employeeId)
      .where('date', '>=', start)
      .where('date', '<=', end)
      .get(),
    col(tenantId, 'leaves').where('employeeId', '==', employeeId).where('status', '==', 'approved').get(),
    col(tenantId, 'holidays').where('date', '>=', start).where('date', '<=', end).get(),
  ]);
  return {
    punches: punchSnap.docs.map((d) => {
      const p = d.data() as PunchRecord;
      return { id: d.id, localDate: p.localDate, localTime: p.localTime, flags: p.flags };
    }),
    adjustments: adjSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as PunchAdjustment),
    leaves: leaveSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Leave).filter((l) => l.endDate >= start && l.startDate <= end),
    holidays: new Set(holidaySnap.docs.map((d) => String(d.data().date))),
  };
}

export const serverNow = () => FieldValue.serverTimestamp();
export { tenantRef };
