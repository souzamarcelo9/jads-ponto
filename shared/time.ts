/**
 * Utilitários de data/hora com fuso horário explícito (sem dependências).
 * Toda regra trabalhista é avaliada no fuso da empresa (ex.: America/Sao_Paulo),
 * nunca no fuso do servidor.
 */

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** Deslocamento em minutos em relação ao UTC (ex.: -180 para -03:00). */
  offsetMinutes: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

/** Decompõe um instante (epoch ms) nas partes de data/hora locais do fuso informado. */
export function toLocalParts(epochMs: number, timeZone: string): LocalParts {
  const parts = getFormatter(timeZone).formatToParts(new Date(epochMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour') % 24;
  const minute = get('minute');
  const second = get('second');
  // Deslocamento = (hora local interpretada como UTC) - instante real.
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const offsetMinutes = Math.round((asUtc - Math.floor(epochMs / 1000) * 1000) / 60000);
  return { year, month, day, hour, minute, second, offsetMinutes };
}

export const pad = (n: number, size = 2) => String(Math.abs(Math.trunc(n))).padStart(size, '0');

export function localDate(epochMs: number, timeZone: string): string {
  const p = toLocalParts(epochMs, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function localTime(epochMs: number, timeZone: string): string {
  const p = toLocalParts(epochMs, timeZone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** "-0300" */
export function formatOffset(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  return `${sign}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`;
}

/**
 * Formato "DH" do AFD (Portaria 671, Anexo V): AAAA-MM-ddThh:mm:00ZZZZZ
 * Segundos sempre "00"; fuso com sinal e 4 dígitos (ex.: 2026-12-06T08:01:00-0300).
 */
export function formatAfdDateTime(epochMs: number, timeZone: string): string {
  const p = toLocalParts(epochMs, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:00${formatOffset(p.offsetMinutes)}`;
}

/** Converte data local + "HH:mm" em epoch ms no fuso informado. */
export function localToEpoch(date: string, time: string, timeZone: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm, 0);
  // Duas iterações resolvem corretamente inclusive em transições de horário de verão.
  let ts = guess - toLocalParts(guess, timeZone).offsetMinutes * 60000;
  ts = guess - toLocalParts(ts, timeZone).offsetMinutes * 60000;
  return ts;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** 0 = domingo … 6 = sábado */
export function weekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function fromMinutes(total: number): string {
  const sign = total < 0 ? '-' : '';
  const abs = Math.abs(Math.round(total));
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** Lista as datas (YYYY-MM-DD) de um intervalo fechado. */
export function dateRange(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function monthRange(month: string): { start: string; end: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${pad(last)}` };
}
