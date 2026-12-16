import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { computeTimesheet } from '../../../shared/timesheet';
import { dateRange, monthRange } from '../../../shared/time';
import type { Employee, Leave, PunchAdjustment, PunchRecord, Schedule } from '../../../shared/types';
import { db } from './firebase';
import { todayIso } from './hooks';

/** Calcula o espelho de um colaborador no mês (mesmo motor usado pelo backend e pelo app). */
export async function loadTimesheet(tenantId: string, employee: Employee, month: string) {
  const { start, end } = monthRange(month);
  const base = (name: string) => collection(db, 'tenants', tenantId, name);
  const [p, a, l, h, s, sig] = await Promise.all([
    getDocs(query(base('punches'), where('employeeId', '==', employee.id), where('localDate', '>=', start), where('localDate', '<=', end))),
    getDocs(query(base('punchAdjustments'), where('employeeId', '==', employee.id), where('date', '>=', start), where('date', '<=', end))),
    getDocs(query(base('leaves'), where('employeeId', '==', employee.id), where('status', '==', 'approved'))),
    getDocs(query(base('holidays'), where('date', '>=', start), where('date', '<=', end))),
    employee.scheduleId ? getDoc(doc(db, 'tenants', tenantId, 'schedules', employee.scheduleId)) : Promise.resolve(null),
    getDoc(doc(db, 'tenants', tenantId, 'timesheetSignatures', `${employee.id}_${month}`)),
  ]);
  const schedule = s?.exists() ? ({ id: s.id, ...s.data() } as Schedule) : null;
  const dates = dateRange(start, end).filter(
    (d) => (!employee.admissionDate || d >= employee.admissionDate) && (!employee.terminationDate || d <= employee.terminationDate),
  );
  const result = computeTimesheet({
    employeeId: employee.id,
    dates,
    schedule,
    punches: p.docs.map((d) => {
      const x = d.data() as PunchRecord;
      return { id: d.id, localDate: x.localDate, localTime: x.localTime, flags: x.flags };
    }),
    adjustments: a.docs.map((d) => ({ id: d.id, ...d.data() }) as PunchAdjustment),
    leaves: l.docs.map((d) => ({ id: d.id, ...d.data() }) as Leave),
    holidays: new Set(h.docs.map((d) => String(d.data().date))),
    today: todayIso(),
  });
  return { ...result, schedule, signature: sig.exists() ? (sig.data() as { hash: string; signedAtMs: number }) : null };
}
