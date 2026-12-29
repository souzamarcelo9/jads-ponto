import { describe, expect, it } from 'vitest';
import { alpha, buildAfd, crc16Kermit, employeeRecord, headerRecord, companyRecord, num, punchHash, punchRecordBody, trailerRecord } from '../src/core/afd';
import { evaluatePunch, type EvaluateContext } from '../src/core/punchRules';
import { hmacSha256, sha256Hex } from '../src/core/crypto';
import { formatAfdDateTime, localDate, localTime, localToEpoch } from '../../../shared/time';
import { currentWindow, signLocationQr, verifyLocationQr, buildBadgeToken, parseBadgeQr } from '../../../shared/qr';
import { isValidCpf, isValidCnpj, toE164BR, employeeLoginEmail } from '../../../shared/cpf';
import { matchGeofence } from '../../../shared/geo';
import { computeTimesheet } from '../../../shared/timesheet';
import { DEFAULT_SETTINGS, type Employee, type PunchInput, type Schedule } from '../../../shared/types';

const TZ = 'America/Sao_Paulo';

describe('AFD (Portaria 671, Anexo V)', () => {
  it('CRC-16 KERMIT confere com o vetor de referência "123456789" → 2189', () => {
    expect(crc16Kermit('123456789')).toBe('2189');
  });

  it('formata data/hora no padrão DH com segundos zerados e fuso', () => {
    const ts = Date.UTC(2026, 11, 6, 11, 1, 42); // 08:01:42 em Brasília
    expect(formatAfdDateTime(ts, TZ)).toBe('2026-12-06T08:01:00-0300');
    expect(formatAfdDateTime(ts, 'America/Manaus')).toBe('2026-12-06T07:01:00-0400');
  });

  it('gera registros com os tamanhos do leiaute', () => {
    const employer = { idType: '1' as const, id: '11222333000181', legalName: 'EMPRESA TESTE LTDA', address: 'Rua A, 1' };
    const developer = { idType: '1' as const, id: '11222333000181', inpiNumber: '51202600000001' };
    const t = Date.UTC(2026, 11, 6, 11, 0);
    expect(headerRecord({ employer, developer, startDate: '2026-12-01', endDate: '2026-12-06', generatedAtMs: t, timeZone: TZ })).toHaveLength(302);
    expect(companyRecord({ nsr: 1, recordedAtMs: t, timeZone: TZ, responsibleCpf: '52998224725', employer })).toHaveLength(331);
    expect(employeeRecord({ nsr: 2, recordedAtMs: t, timeZone: TZ, operation: 'I', cpf: '52998224725', name: 'Maria', responsibleCpf: '52998224725' })).toHaveLength(118);
    const body = punchRecordBody({ nsr: 3, markedAtMs: t, recordedAtMs: t + 1000, timeZone: TZ, cpf: '52998224725', collector: '01', online: true });
    expect(body).toHaveLength(73);
    expect(body + punchHash(body, null)).toHaveLength(137);
    expect(trailerRecord({ t2: 1, t3: 0, t4: 0, t5: 1, t6: 0, t7: 1 })).toHaveLength(64);
  });

  it('encadeia o hash: alterar um registro muda todos os seguintes', () => {
    const b1 = punchRecordBody({ nsr: 1, markedAtMs: 0, recordedAtMs: 0, timeZone: TZ, cpf: '1', collector: '01', online: true });
    const b2 = punchRecordBody({ nsr: 2, markedAtMs: 60000, recordedAtMs: 60000, timeZone: TZ, cpf: '1', collector: '01', online: true });
    const h1 = punchHash(b1, null);
    const h2 = punchHash(b2, h1);
    const tampered = punchHash(b1.replace('01', '02'), null);
    expect(punchHash(b2, tampered)).not.toBe(h2);
  });

  it('monta o arquivo ordenado por NSR com trailer e CRLF', () => {
    const t = Date.UTC(2026, 11, 6, 11, 0);
    const { content, counts, fileName } = buildAfd({
      employer: { idType: '1', id: '11222333000181', legalName: 'X', address: 'Y' },
      developer: { idType: '1', id: '11222333000181', inpiNumber: '1' },
      timeZone: TZ,
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      generatedAtMs: t,
      entries: [
        { kind: 'punch', nsr: 2, markedAtMs: t, recordedAtMs: t, cpf: '52998224725', collector: '01', online: true, hash: 'a'.repeat(64) },
        { kind: 'company', nsr: 1, recordedAtMs: t, responsibleCpf: '52998224725' },
      ],
    });
    const lines = content.toString('latin1').split('\r\n');
    expect(lines[1].slice(0, 10)).toBe('0000000012');
    expect(lines[2].slice(0, 10)).toBe('0000000027');
    expect(lines[3].startsWith('999999999')).toBe(true);
    expect(counts).toMatchObject({ t2: 1, t7: 1 });
    expect(fileName).toMatch(/^AFD\d{17}\d{14}REP_P\.txt$/);
  });

  it('campos numéricos e alfanuméricos', () => {
    expect(num(42, 5)).toBe('00042');
    expect(num(null, 3)).toBe('   ');
    expect(alpha('ABC', 5)).toBe('ABC  ');
    expect(alpha('ABCDEFG', 3)).toBe('ABC');
  });
});

describe('Datas no fuso da empresa', () => {
  it('converte local ↔ UTC', () => {
    const ts = localToEpoch('2026-12-06', '08:00', TZ);
    expect(new Date(ts).toISOString()).toBe('2026-12-06T11:00:00.000Z');
    expect(localDate(ts, TZ)).toBe('2026-12-06');
    expect(localTime(ts, TZ)).toBe('08:00');
  });
});

describe('Documentos', () => {
  it('valida CPF/CNPJ e telefone', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(toE164BR('(11) 99999-8888')).toBe('+5511999998888');
    expect(employeeLoginEmail('Acme', '529.982.247-25')).toBe('52998224725.acme@login.jadsponto.app');
  });
});

describe('QR Codes', () => {
  const secret = 's3cr3t';
  it('valida QR estático e dinâmico, recusa adulterado', () => {
    const now = Date.now();
    const staticQr = signLocationQr(hmacSha256, secret, 'T1', 'L1', 0);
    const dyn = signLocationQr(hmacSha256, secret, 'T1', 'L1', currentWindow(now));
    const secretFor = (id: string) => (id === 'L1' ? secret : null);
    expect(verifyLocationQr(hmacSha256, staticQr, 'T1', secretFor, now)).toMatchObject({ ok: true, kind: 'static' });
    expect(verifyLocationQr(hmacSha256, dyn, 'T1', secretFor, now)).toMatchObject({ ok: true, kind: 'dynamic', timeDeltaWindows: 0 });
    expect(verifyLocationQr(hmacSha256, dyn, 'T1', secretFor, now + 10 * 60000)).toMatchObject({ ok: true, timeDeltaWindows: 20 });
    expect(verifyLocationQr(hmacSha256, staticQr.replace('L1', 'L2'), 'T1', secretFor, now)).toMatchObject({ ok: false });
    expect(verifyLocationQr(hmacSha256, staticQr, 'OUTRA', secretFor, now)).toMatchObject({ ok: false, reason: 'TENANT' });
  });
  it('crachá', () => {
    const token = buildBadgeToken('T1', 'E1', 'abcdefghijklmnopqrstuvwx');
    expect(parseBadgeQr(token)).toMatchObject({ tenantId: 'T1', employeeId: 'E1' });
    expect(parseBadgeQr('lixo')).toBeNull();
  });
});

describe('Cerca virtual', () => {
  it('detecta dentro/fora considerando a precisão do GPS', () => {
    const locs = [{ id: 'sede', lat: -23.5505, lng: -46.6333, radiusM: 100 }];
    expect(matchGeofence({ lat: -23.5505, lng: -46.6333, accuracy: 10 }, locs).inside).toBe(true);
    expect(matchGeofence({ lat: -23.552, lng: -46.6333, accuracy: 10 }, locs).inside).toBe(false); // ~167 m
    expect(matchGeofence({ lat: -23.5515, lng: -46.6333, accuracy: 30 }, locs).inside).toBe(true); // ~111 m - 30 m
  });
});

describe('Regras de aceitação de marcação', () => {
  const employee: Employee = {
    id: 'E1', uid: 'u1', name: 'Maria', cpf: '52998224725', role: 'employee', scheduleId: null,
    locationIds: [], active: true, faceEnrolled: false, badgeTokenHash: sha256Hex('JB1.T1.E1.abcdefghijklmnopqrstuvwx'),
  };
  const now = Date.UTC(2026, 11, 6, 11, 0);
  const ctx = (over: Partial<EvaluateContext> = {}): EvaluateContext => ({
    nowMs: now,
    tenantId: 'T1',
    settings: DEFAULT_SETTINGS,
    caller: { role: 'employee', employeeId: 'E1', deviceLocationId: null },
    employee,
    locations: [{ id: 'sede', name: 'Sede', lat: -23.5505, lng: -46.6333, radiusM: 100, active: true }],
    locationSecret: () => 'sec',
    hmac: hmacSha256,
    sha256Hex,
    lastPunchMs: null,
    ...over,
  });
  const base: PunchInput = {
    id: 'punch-0001', employeeId: 'E1', method: 'app_gps', markedAtMs: now - 5000, clockVerified: true,
    queuedOffline: false, location: { lat: -23.5505, lng: -46.6333, accuracy: 8 }, device: { id: 'dev1' },
  };

  it('aceita marcação válida online sem flags', () => {
    expect(evaluatePunch(base, ctx())).toMatchObject({ ok: true, online: true, flags: [], locationId: 'sede' });
  });
  it('sinaliza fora da cerca, GPS falso e sincronização tardia — sem rejeitar', () => {
    const r = evaluatePunch(
      { ...base, queuedOffline: true, clockVerified: false, markedAtMs: now - 4 * 86400000, location: { lat: -23.6, lng: -46.7, accuracy: 5, mocked: true } },
      ctx(),
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.flags).toEqual(expect.arrayContaining(['OUTSIDE_GEOFENCE', 'MOCK_LOCATION', 'LATE_SYNC', 'CLOCK_UNVERIFIED']));
  });
  it('rejeita ponto de outra pessoa, futuro e muito antigo', () => {
    expect(evaluatePunch({ ...base, employeeId: 'E2' }, ctx())).toMatchObject({ ok: false, reason: 'NOT_YOUR_PUNCH' });
    expect(evaluatePunch({ ...base, markedAtMs: now + 3600000 }, ctx())).toMatchObject({ ok: false, reason: 'FUTURE_TIMESTAMP' });
    expect(evaluatePunch({ ...base, markedAtMs: now - 40 * 86400000 }, ctx())).toMatchObject({ ok: false, reason: 'TOO_OLD' });
  });
  it('QR do local: válido prova presença; adulterado é rejeitado', () => {
    const qr = signLocationQr(hmacSha256, 'sec', 'T1', 'sede', currentWindow(now));
    const far = { lat: -23.6, lng: -46.7, accuracy: 5 };
    const ok = evaluatePunch({ ...base, method: 'app_qr', qrToken: qr, location: far }, ctx());
    expect(ok).toMatchObject({ ok: true, locationId: 'sede' });
    if (ok.ok) expect(ok.flags).not.toContain('OUTSIDE_GEOFENCE');
    expect(evaluatePunch({ ...base, method: 'app_qr', qrToken: qr.slice(0, -1) + 'x' }, ctx())).toMatchObject({ ok: false, reason: 'QR_INVALID' });
  });
  it('quiosque: crachá precisa bater com o hash; WhatsApp só pelo webhook', () => {
    const kiosk = ctx({ caller: { role: 'kiosk', employeeId: null, deviceLocationId: 'sede' } });
    const k = { ...base, method: 'kiosk_qr' as const, location: null };
    expect(evaluatePunch({ ...k, badgeToken: 'JB1.T1.E1.abcdefghijklmnopqrstuvwx' }, kiosk)).toMatchObject({ ok: true, locationId: 'sede' });
    expect(evaluatePunch({ ...k, badgeToken: 'JB1.T1.E1.revogadorevogadorevogado' }, kiosk)).toMatchObject({ ok: false, reason: 'BADGE_INVALID' });
    expect(evaluatePunch({ ...base, method: 'app_gps' }, kiosk)).toMatchObject({ ok: false, reason: 'METHOD_NOT_ALLOWED' });
    const wa = { ...base, method: 'whatsapp' as const };
    const withWa = { ...DEFAULT_SETTINGS, features: { ...DEFAULT_SETTINGS.features, whatsapp: true } };
    expect(evaluatePunch(wa, ctx({ settings: withWa }))).toMatchObject({ ok: false, reason: 'METHOD_NOT_ALLOWED' });
    expect(evaluatePunch(wa, ctx({ settings: withWa, caller: { role: 'employee', employeeId: 'E1', deviceLocationId: null, channel: 'whatsapp' } }))).toMatchObject({ ok: true });
  });
});

describe('Relatório de Ocorrências', () => {
  const schedule: Schedule = {
    id: 's', name: 'Comercial', kind: 'weekly', toleranceMinutes: 10,
    weekly: { '1': [{ start: '08:00', end: '12:00' }, { start: '13:00', end: '17:00' }], '2': [{ start: '08:00', end: '12:00' }, { start: '13:00', end: '17:00' }] },
  };
  // 2026-12-07 = segunda, 2026-12-08 = terça
  const p = (id: string, date: string, time: string) => ({ id, localDate: date, localTime: time });

  it('dia normal não gera ocorrência e saldo zero', () => {
    const r = computeTimesheet({
      employeeId: 'E1', dates: ['2026-12-07'], schedule, adjustments: [], leaves: [], holidays: new Set(), today: '2026-12-10',
      punches: [p('a', '2026-12-07', '08:03'), p('b', '2026-12-07', '12:00'), p('c', '2026-12-07', '13:00'), p('d', '2026-12-07', '17:02')],
    });
    expect(r.days[0].occurrences).toEqual([]);
    expect(r.days[0].workedMinutes).toBe(479);
    expect(r.totals.balanceMinutes).toBe(0);
  });

  it('detecta marcação ímpar, falta, atraso e batida durante férias', () => {
    const r = computeTimesheet({
      employeeId: 'E1', dates: ['2026-12-07', '2026-12-08'], schedule, adjustments: [], holidays: new Set(), today: '2026-12-10',
      leaves: [],
      punches: [p('a', '2026-12-07', '08:40'), p('b', '2026-12-07', '12:00'), p('c', '2026-12-07', '13:00')],
    });
    const types = r.days.flatMap((d) => d.occurrences.map((o) => o.type));
    expect(types).toEqual(expect.arrayContaining(['ODD_PUNCHES', 'LATE_ARRIVAL', 'ABSENCE']));

    const ferias = computeTimesheet({
      employeeId: 'E1', dates: ['2026-12-08'], schedule, adjustments: [], holidays: new Set(), today: '2026-12-10',
      leaves: [{ id: 'l', employeeId: 'E1', type: 'ferias', startDate: '2026-12-01', endDate: '2026-12-20', status: 'approved' }],
      punches: [p('x', '2026-12-08', '08:00'), p('y', '2026-12-08', '12:00')],
    });
    expect(ferias.days[0].occurrences.map((o) => o.type)).toEqual(['PUNCH_DURING_LEAVE']);
  });

  it('ajuste aprovado corrige a marcação ímpar sem alterar a original', () => {
    const r = computeTimesheet({
      employeeId: 'E1', dates: ['2026-12-07'], schedule, leaves: [], holidays: new Set(), today: '2026-12-10',
      punches: [p('a', '2026-12-07', '08:00'), p('b', '2026-12-07', '12:00'), p('c', '2026-12-07', '13:00')],
      adjustments: [{ id: 'adj1', employeeId: 'E1', kind: 'include', date: '2026-12-07', time: '17:00', reason: 'Esqueci', requestId: null, approvedBy: 'rh', approvedAtMs: 0 }],
    });
    expect(r.days[0].punches.map((x) => x.time)).toEqual(['08:00', '12:00', '13:00', '17:00']);
    expect(r.days[0].occurrences).toEqual([]);
  });

  it('turno noturno 12x36 atravessando a meia-noite', () => {
    const night: Schedule = { id: 'n', name: '12x36 noturno', kind: 'cycle', toleranceMinutes: 10, cycle: { startDate: '2026-12-07', pattern: [[{ start: '19:00', end: '07:00' }], []] } };
    const r = computeTimesheet({
      employeeId: 'E1', dates: ['2026-12-07', '2026-12-08'], schedule: night, adjustments: [], leaves: [], holidays: new Set(), today: '2026-12-10',
      punches: [p('a', '2026-12-07', '19:00'), p('b', '2026-12-08', '07:00')],
    });
    expect(r.days[0].workedMinutes).toBe(720);
    expect(r.days[1].punches).toHaveLength(0);
    expect(r.days[1].occurrences).toEqual([]); // dia de folga da escala
  });

  it('turno noturno montado por ajustes (saída na madrugada do dia seguinte)', () => {
    const night: Schedule = { id: 'n', name: '12x36 noturno', kind: 'cycle', toleranceMinutes: 10, cycle: { startDate: '2026-12-07', pattern: [[{ start: '19:00', end: '07:00' }], []] } };
    const adj = (id: string, date: string, time: string) => ({ id, employeeId: 'E1', kind: 'include' as const, date, time, reason: 'ajuste', requestId: null, approvedBy: 'rh', approvedAtMs: 0 });
    const r = computeTimesheet({
      employeeId: 'E1', dates: ['2026-12-07', '2026-12-08'], schedule: night, punches: [], leaves: [], holidays: new Set(), today: '2026-12-10',
      adjustments: [adj('a1', '2026-12-07', '19:00'), adj('a2', '2026-12-08', '07:00')],
    });
    expect(r.days[0].workedMinutes).toBe(720);
    // Sem marcação ímpar: a saída das 07:00 fecha o turno do dia anterior.
    expect(r.days[0].occurrences.map((o) => o.type)).toEqual(['SHORT_BREAK']); // 12h sem intervalo registrado
    expect(r.days[1].punches).toHaveLength(0);
    expect(r.days[1].occurrences).toEqual([]);
  });

  it('hora extra acima de 2h, intervalo curto e interjornada', () => {
    const r = computeTimesheet({
      employeeId: 'E1', dates: ['2026-12-07', '2026-12-08'], schedule, adjustments: [], leaves: [], holidays: new Set(), today: '2026-12-10',
      punches: [
        p('a', '2026-12-07', '08:00'), p('b', '2026-12-07', '12:00'), p('c', '2026-12-07', '12:30'), p('d', '2026-12-07', '23:00'),
        p('e', '2026-12-08', '08:00'), p('f', '2026-12-08', '12:00'), p('g', '2026-12-08', '13:00'), p('h', '2026-12-08', '17:00'),
      ],
    });
    const d1 = r.days[0].occurrences.map((o) => o.type);
    expect(d1).toEqual(expect.arrayContaining(['EXCESS_OVERTIME', 'SHORT_BREAK']));
    expect(r.days[1].occurrences.map((o) => o.type)).toContain('SHORT_REST');
  });
});

describe('Portabilidade (Hermes)', () => {
  it('normalizeSlug remove acentos sem String.normalize', async () => {
    const { normalizeSlug } = await import('../../../shared/cpf');
    const original = String.prototype.normalize;
    // Simula um motor sem normalize
    (String.prototype as unknown as { normalize?: unknown }).normalize = undefined;
    try {
      expect(normalizeSlug('Núcleo Organização Contábil')).toBe('nucleo-organizacao-contabil');
      expect(normalizeSlug('555444')).toBe('555444');
      expect(normalizeSlug(555444 as unknown as string)).toBe('555444'); // número no brand.json
    } finally {
      String.prototype.normalize = original;
    }
  });
  it('UTF-8 próprio equivale ao TextEncoder/TextDecoder', async () => {
    const { utf8Encode, utf8Decode } = await import('../../../mobile/src/lib/utf8');
    const s = 'Ponto às 08:00 — São Paulo ✓ 😀';
    expect(Array.from(utf8Encode(s))).toEqual(Array.from(new TextEncoder().encode(s)));
    expect(utf8Decode(new TextEncoder().encode(s))).toBe(s);
  });
});
