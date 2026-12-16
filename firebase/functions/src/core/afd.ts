/**
 * Geração do AFD (Arquivo Fonte de Dados) para REP-P — Portaria MTP 671/2021, Anexo V.
 *
 * ⚠️ Antes de vender como "100% Portaria 671", valide os arquivos gerados no validador
 * oficial do Ministério do Trabalho e revise contra o leiaute vigente publicado em gov.br.
 * Pontos que dependem de confirmação estão marcados com "VALIDAR".
 */
import { createHash } from 'node:crypto';
import { formatAfdDateTime, localDate } from '../../../../shared/time';
import type { CollectorId } from '../../../../shared/types';

/** VALIDAR: versão do leiaute vigente (campo 251-253 do cabeçalho). */
export const AFD_LAYOUT_VERSION = '004';

// ---------- formatação de campos ----------

/** Campo numérico: zeros à esquerda; vazio → espaços. */
export function num(value: string | number | null | undefined, len: number): string {
  if (value === null || value === undefined || value === '') return ' '.repeat(len);
  const digits = String(value).replace(/\D/g, '');
  if (digits.length > len) throw new Error(`Campo numérico excede ${len} dígitos: ${digits}`);
  return digits.padStart(len, '0');
}

/** Campo alfanumérico: alinhado à esquerda, completado com espaços, sem quebras de linha. */
export function alpha(value: string | null | undefined, len: number): string {
  const clean = (value ?? '').replace(/[\r\n]/g, ' ');
  return clean.slice(0, len).padEnd(len, ' ');
}

/**
 * CRC-16 CCITT-TRUE / KERMIT (poly 0x1021 refletido = 0x8408, init 0, sem XOR final).
 * Verificação: "123456789" → 0x2189.
 */
export function crc16Kermit(input: string | Buffer): string {
  const bytes = typeof input === 'string' ? Buffer.from(input, 'latin1') : input;
  let crc = 0x0000;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0x8408 : crc >>> 1;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const withCrc = (body: string) => body + crc16Kermit(body);

// ---------- registros ----------

export interface AfdEmployer {
  idType: '1' | '2';
  id: string;
  cno?: string | null;
  legalName: string;
  address: string;
}

export interface AfdDeveloper {
  idType: '1' | '2';
  id: string;
  inpiNumber: string;
}

export function headerRecord(p: {
  employer: AfdEmployer;
  developer: AfdDeveloper;
  startDate: string;
  endDate: string;
  generatedAtMs: number;
  timeZone: string;
}): string {
  const body =
    num(0, 9) +
    '1' +
    p.employer.idType +
    alpha(p.employer.id, 14) +
    num(p.employer.cno, 14) +
    alpha(p.employer.legalName, 150) +
    num(p.developer.inpiNumber, 17) +
    p.startDate +
    p.endDate +
    formatAfdDateTime(p.generatedAtMs, p.timeZone) +
    AFD_LAYOUT_VERSION +
    p.developer.idType +
    alpha(p.developer.id, 14) +
    alpha('', 30);
  return withCrc(body);
}

export function companyRecord(p: {
  nsr: number;
  recordedAtMs: number;
  timeZone: string;
  responsibleCpf: string;
  employer: AfdEmployer;
}): string {
  const body =
    num(p.nsr, 9) +
    '2' +
    formatAfdDateTime(p.recordedAtMs, p.timeZone) +
    num(p.responsibleCpf, 14) +
    p.employer.idType +
    alpha(p.employer.id, 14) +
    num(p.employer.cno, 14) +
    alpha(p.employer.legalName, 150) +
    alpha(p.employer.address, 100);
  return withCrc(body);
}

export function employeeRecord(p: {
  nsr: number;
  recordedAtMs: number;
  timeZone: string;
  operation: 'I' | 'A' | 'E';
  cpf: string;
  name: string;
  responsibleCpf: string;
}): string {
  const body =
    num(p.nsr, 9) +
    '5' +
    formatAfdDateTime(p.recordedAtMs, p.timeZone) +
    p.operation +
    num(p.cpf, 12) +
    alpha(p.name, 52) +
    alpha('', 4) +
    num(p.responsibleCpf, 11);
  return withCrc(body);
}

/** Campos 1 a 7 do registro tipo 7 (posições 001-073). */
export function punchRecordBody(p: {
  nsr: number;
  markedAtMs: number;
  recordedAtMs: number;
  timeZone: string;
  cpf: string;
  collector: CollectorId;
  online: boolean;
}): string {
  return (
    num(p.nsr, 9) +
    '7' +
    formatAfdDateTime(p.markedAtMs, p.timeZone) +
    num(p.cpf, 12) +
    formatAfdDateTime(p.recordedAtMs, p.timeZone) +
    p.collector +
    (p.online ? '0' : '1')
  );
}

/**
 * Hash SHA-256 do registro tipo 7: calculado sobre os campos 1–7 do próprio registro
 * concatenados ao hash do registro tipo 7 anterior (quando existir) — encadeamento que
 * torna qualquer adulteração detectável.
 * VALIDAR: caixa (maiúsculas/minúsculas) do hexadecimal esperada pelo validador oficial.
 */
export function punchHash(body: string, previousHash: string | null): string {
  return createHash('sha256')
    .update(body + (previousHash ?? ''), 'latin1')
    .digest('hex');
}

export function trailerRecord(counts: { t2: number; t3: number; t4: number; t5: number; t6: number; t7: number }): string {
  return '999999999' + num(counts.t2, 9) + num(counts.t3, 9) + num(counts.t4, 9) + num(counts.t5, 9) + num(counts.t6, 9) + num(counts.t7, 9) + '9';
}

/**
 * Linha final de assinatura. Para REP-P a assinatura CAdES vai em arquivo .p7s separado,
 * gerado com certificado ICP-Brasil do desenvolvedor (ver docs/PORTARIA_671.md).
 * VALIDAR: texto literal exigido.
 */
export const SIGNATURE_LINE = alpha('ASSINATURA_DIGITAL_EM_ARQUIVO_P7S', 100);

export function afdFileName(developer: AfdDeveloper, employer: AfdEmployer): string {
  return `AFD${num(developer.inpiNumber, 17)}${num(employer.id, 14)}REP_P.txt`;
}

// ---------- montagem do arquivo ----------

export type AfdEntry =
  | { kind: 'company'; nsr: number; recordedAtMs: number; responsibleCpf: string }
  | { kind: 'employee'; nsr: number; recordedAtMs: number; operation: 'I' | 'A' | 'E'; cpf: string; name: string; responsibleCpf: string }
  | { kind: 'punch'; nsr: number; markedAtMs: number; recordedAtMs: number; cpf: string; collector: CollectorId; online: boolean; hash: string };

export function buildAfd(p: {
  employer: AfdEmployer;
  developer: AfdDeveloper;
  timeZone: string;
  startDate: string;
  endDate: string;
  generatedAtMs: number;
  entries: AfdEntry[];
}): { fileName: string; content: Buffer; counts: Record<string, number> } {
  const lines: string[] = [
    headerRecord({
      employer: p.employer,
      developer: p.developer,
      startDate: p.startDate,
      endDate: p.endDate,
      generatedAtMs: p.generatedAtMs,
      timeZone: p.timeZone,
    }),
  ];
  const counts = { t2: 0, t3: 0, t4: 0, t5: 0, t6: 0, t7: 0 };
  const sorted = [...p.entries].sort((a, b) => a.nsr - b.nsr);
  for (const e of sorted) {
    if (e.kind === 'company') {
      lines.push(companyRecord({ ...e, timeZone: p.timeZone, employer: p.employer }));
      counts.t2++;
    } else if (e.kind === 'employee') {
      lines.push(employeeRecord({ ...e, timeZone: p.timeZone }));
      counts.t5++;
    } else {
      lines.push(punchRecordBody({ ...e, timeZone: p.timeZone }) + e.hash);
      counts.t7++;
    }
  }
  lines.push(trailerRecord(counts));
  lines.push(SIGNATURE_LINE);
  const content = Buffer.from(lines.join('\r\n') + '\r\n', 'latin1');
  return { fileName: afdFileName(p.developer, p.employer), content, counts };
}

/** Filtra entradas pelo período (data local da gravação/marcação). */
export function inPeriod(e: AfdEntry, start: string, end: string, timeZone: string): boolean {
  const d = localDate(e.kind === 'punch' ? e.markedAtMs : e.recordedAtMs, timeZone);
  return d >= start && d <= end;
}
