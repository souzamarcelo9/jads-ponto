/**
 * Motor de jornada do JADS Ponto: espelho de ponto, banco de horas e Relatório de Ocorrências.
 * Funções puras — usadas pelo job noturno (Cloud Functions), pelo painel e testadas com Vitest.
 *
 * Regras de referência (CLT):
 *  - art. 58 §1º: variações de até 5 min por marcação, limitadas a 10 min diários, não são computadas.
 *  - art. 59: hora extra limitada a 2 h diárias.
 *  - art. 66: intervalo mínimo de 11 h entre jornadas (interjornada).
 *  - art. 71: jornada acima de 6 h exige intervalo mínimo de 1 h (intrajornada).
 */
import type {
  Leave,
  LeaveType,
  Occurrence,
  PunchAdjustment,
  PunchFlag,
  Schedule,
  TimeInterval,
} from './types';
import { addDays, daysBetween, fromMinutes, toMinutes, weekday } from './time';

export interface PunchLite {
  id: string;
  localDate: string;
  localTime: string;
  flags?: PunchFlag[];
}

export interface DayPunch {
  id: string;
  /** "HH:mm" exibido */
  time: string;
  /** Minutos desde 00:00 do dia de trabalho (pode passar de 1440 em turno noturno). */
  minutes: number;
  flags: PunchFlag[];
  source: 'punch' | 'adjustment';
}

export interface DaySummary {
  date: string;
  expected: TimeInterval[];
  expectedMinutes: number;
  punches: DayPunch[];
  workedMinutes: number;
  balanceMinutes: number;
  leave: LeaveType | null;
  holiday: boolean;
  occurrences: Occurrence[];
}

export interface TimesheetTotals {
  expectedMinutes: number;
  workedMinutes: number;
  balanceMinutes: number;
  overtimeMinutes: number;
  absences: number;
  lateMinutes: number;
}

const DEFAULT_TOLERANCE = 10;

export function intervalMinutes(iv: TimeInterval): number {
  const s = toMinutes(iv.start);
  const e = toMinutes(iv.end);
  return e > s ? e - s : e + 1440 - s;
}

export function expectedIntervals(schedule: Schedule | null | undefined, date: string): TimeInterval[] {
  if (!schedule) return [];
  if (schedule.kind === 'cycle' && schedule.cycle?.pattern?.length) {
    const len = schedule.cycle.pattern.length;
    const idx = ((daysBetween(schedule.cycle.startDate, date) % len) + len) % len;
    return schedule.cycle.pattern[idx] ?? [];
  }
  return schedule.weekly?.[String(weekday(date))] ?? [];
}

function hasOvernight(intervals: TimeInterval[]): TimeInterval | null {
  return intervals.find((iv) => toMinutes(iv.end) <= toMinutes(iv.start)) ?? null;
}

/**
 * Agrupa marcações por dia de trabalho. Marcações da madrugada que pertencem a um turno
 * noturno iniciado no dia anterior são atribuídas ao dia anterior (minutos + 1440).
 */
export function assignWorkdays(
  punches: PunchLite[],
  schedule: Schedule | null | undefined,
): Map<string, DayPunch[]> {
  const out = new Map<string, DayPunch[]>();
  for (const p of punches) {
    let date = p.localDate;
    let minutes = toMinutes(p.localTime);
    const prev = addDays(p.localDate, -1);
    const overnight = hasOvernight(expectedIntervals(schedule, prev));
    if (overnight && minutes <= toMinutes(overnight.end) + 240) {
      date = prev;
      minutes += 1440;
    }
    const list = out.get(date) ?? [];
    list.push({ id: p.id, time: p.localTime, minutes, flags: p.flags ?? [], source: 'punch' });
    out.set(date, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.minutes - b.minutes);
  return out;
}

export function applyAdjustments(
  byDay: Map<string, DayPunch[]>,
  adjustments: PunchAdjustment[],
  schedule?: Schedule | null,
): void {
  const disregarded = new Set(adjustments.filter((a) => a.kind === 'disregard' && a.punchId).map((a) => a.punchId!));
  for (const [date, list] of byDay) {
    byDay.set(
      date,
      list.filter((p) => !disregarded.has(p.id)),
    );
  }
  for (const a of adjustments) {
    if (a.kind !== 'include' || !a.time) continue;
    let date = a.date;
    let minutes = toMinutes(a.time);
    // Inclusão na madrugada que fecha um turno noturno iniciado no dia anterior → pertence ao dia anterior
    // (mesma regra das marcações em assignWorkdays).
    const prev = addDays(a.date, -1);
    const overnight = hasOvernight(expectedIntervals(schedule, prev));
    if (overnight && minutes <= toMinutes(overnight.end) + 240) {
      date = prev;
      minutes += 1440;
    } else {
      const sameDay = byDay.get(a.date) ?? [];
      // Sem escala noturna: inclusão de madrugada após uma noite trabalhada no mesmo dia.
      if (sameDay.length && minutes < sameDay[0].minutes && sameDay[sameDay.length - 1].minutes > 1080) minutes += 1440;
    }
    const list = byDay.get(date) ?? [];
    list.push({ id: `adj:${a.id}`, time: a.time, minutes, flags: [], source: 'adjustment' });
    list.sort((x, y) => x.minutes - y.minutes);
    byDay.set(date, list);
  }
}

export function workedMinutes(punches: DayPunch[]): number {
  let total = 0;
  for (let i = 0; i + 1 < punches.length; i += 2) total += punches[i + 1].minutes - punches[i].minutes;
  return total;
}

function leaveOn(leaves: Leave[], employeeId: string, date: string): Leave | null {
  return (
    leaves.find(
      (l) => l.employeeId === employeeId && l.status === 'approved' && l.startDate <= date && date <= l.endDate,
    ) ?? null
  );
}

const CRITICAL_FLAGS: PunchFlag[] = ['MOCK_LOCATION', 'QR_TIME_MISMATCH'];
const SUSPICIOUS_FLAGS: PunchFlag[] = [
  'MOCK_LOCATION',
  'OUTSIDE_GEOFENCE',
  'QR_TIME_MISMATCH',
  'FACE_LOW_SCORE',
  'CLOCK_SKEW',
  'LATE_SYNC',
  'CLOCK_UNVERIFIED',
];

export interface TimesheetInput {
  employeeId: string;
  dates: string[];
  schedule: Schedule | null | undefined;
  punches: PunchLite[];
  adjustments: PunchAdjustment[];
  leaves: Leave[];
  holidays: Set<string>;
  /** Data local de hoje — dias futuros e o dia corrente não geram falta. */
  today: string;
  /** Última marcação do dia anterior ao período (para checar interjornada no 1º dia). */
  previousDayLastPunchMinutes?: number | null;
}

export function computeTimesheet(input: TimesheetInput): { days: DaySummary[]; totals: TimesheetTotals } {
  const { employeeId, schedule, today } = input;
  const tolerance = schedule?.toleranceMinutes ?? DEFAULT_TOLERANCE;
  const byDay = assignWorkdays(input.punches, schedule);
  applyAdjustments(byDay, input.adjustments, schedule);

  const days: DaySummary[] = [];
  const totals: TimesheetTotals = {
    expectedMinutes: 0,
    workedMinutes: 0,
    balanceMinutes: 0,
    overtimeMinutes: 0,
    absences: 0,
    lateMinutes: 0,
  };
  let prevLast: number | null = input.previousDayLastPunchMinutes ?? null;

  for (const date of input.dates) {
    const punches = byDay.get(date) ?? [];
    const leave = leaveOn(input.leaves, employeeId, date);
    const holiday = input.holidays.has(date);
    const scheduled = expectedIntervals(schedule, date);
    const expected = leave || holiday ? [] : scheduled;
    const expectedMin = expected.reduce((acc, iv) => acc + intervalMinutes(iv), 0);
    const worked = workedMinutes(punches);
    const occ: Occurrence[] = [];
    const push = (o: Omit<Occurrence, 'employeeId' | 'date'>) => occ.push({ employeeId, date, ...o });
    const isPast = date < today;
    const isClosed = date <= today;

    if (leave && punches.length) {
      push({
        type: 'PUNCH_DURING_LEAVE',
        severity: 'warning',
        message: `Marcação registrada durante ${leave.type}`,
        punchIds: punches.map((p) => p.id),
      });
    }

    if (expected.length && !punches.length && isPast) {
      push({ type: 'ABSENCE', severity: 'critical', message: 'Nenhuma marcação em dia de trabalho', minutes: expectedMin });
      totals.absences++;
    }

    if (punches.length % 2 === 1 && isPast) {
      push({
        type: 'ODD_PUNCHES',
        severity: 'warning',
        message: `${punches.length} marcação(ões) — número ímpar`,
        punchIds: punches.map((p) => p.id),
      });
    } else if (expected.length && punches.length && punches.length < expected.length * 2 && isPast) {
      push({
        type: 'MISSING_PUNCHES',
        severity: 'warning',
        message: `${punches.length} de ${expected.length * 2} marcações esperadas`,
      });
    }

    if (expected.length && punches.length && isClosed) {
      const firstStart = toMinutes(expected[0].start);
      const late = punches[0].minutes - firstStart;
      if (late > tolerance) {
        push({ type: 'LATE_ARRIVAL', severity: 'info', message: `Atraso de ${fromMinutes(late)}`, minutes: late });
        totals.lateMinutes += late;
      }
      if (punches.length % 2 === 0) {
        const lastIv = expected[expected.length - 1];
        let lastEnd = toMinutes(lastIv.end);
        if (lastEnd <= toMinutes(lastIv.start)) lastEnd += 1440;
        const early = lastEnd - punches[punches.length - 1].minutes;
        if (early > tolerance) {
          push({ type: 'EARLY_LEAVE', severity: 'info', message: `Saída ${fromMinutes(early)} antes do previsto`, minutes: early });
        }
      }
    }

    const extra = worked - expectedMin;
    if (!leave && punches.length >= 2 && punches.length % 2 === 0 && extra > tolerance) {
      totals.overtimeMinutes += extra;
      push(
        extra > 120
          ? { type: 'EXCESS_OVERTIME', severity: 'warning', message: `Hora extra de ${fromMinutes(extra)} (limite legal: 2h)`, minutes: extra }
          : { type: 'OVERTIME', severity: 'info', message: `Hora extra de ${fromMinutes(extra)}`, minutes: extra },
      );
    }

    if (worked > 360 && punches.length % 2 === 0) {
      if (punches.length === 2) {
        push({ type: 'SHORT_BREAK', severity: 'warning', message: 'Jornada acima de 6h sem intervalo registrado' });
      } else {
        let longest = 0;
        for (let i = 1; i + 1 < punches.length; i += 2) longest = Math.max(longest, punches[i + 1].minutes - punches[i].minutes);
        if (longest < 60) {
          push({ type: 'SHORT_BREAK', severity: 'warning', message: `Intervalo de ${fromMinutes(longest)} (mínimo 1h)`, minutes: longest });
        }
      }
    }

    if (punches.length && prevLast !== null) {
      const rest = punches[0].minutes + 1440 - prevLast;
      if (rest < 660) {
        push({ type: 'SHORT_REST', severity: 'warning', message: `Interjornada de ${fromMinutes(rest)} (mínimo 11h)`, minutes: rest });
      }
    }

    for (const p of punches) {
      const bad = p.flags.filter((f) => SUSPICIOUS_FLAGS.includes(f));
      if (bad.length) {
        push({
          type: 'SUSPICIOUS_PUNCH',
          severity: bad.some((f) => CRITICAL_FLAGS.includes(f)) ? 'critical' : 'warning',
          message: `Marcação ${p.time}: ${bad.join(', ')}`,
          punchIds: [p.id],
        });
      }
    }

    // Variações dentro da tolerância não contam (art. 58 §1º).
    const balance = Math.abs(worked - expectedMin) <= tolerance ? 0 : worked - expectedMin;
    const effectiveBalance = !isClosed ? 0 : balance;
    totals.expectedMinutes += expectedMin;
    totals.workedMinutes += worked;
    totals.balanceMinutes += effectiveBalance;

    days.push({
      date,
      expected,
      expectedMinutes: expectedMin,
      punches,
      workedMinutes: worked,
      balanceMinutes: effectiveBalance,
      leave: leave?.type ?? null,
      holiday,
      occurrences: occ,
    });

    // Dia sem marcação "zera" a interjornada (descanso > 24h).
    prevLast = punches.length ? punches[punches.length - 1].minutes : null;
  }

  return { days, totals };
}
