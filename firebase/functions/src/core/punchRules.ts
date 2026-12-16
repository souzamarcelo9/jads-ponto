/**
 * Regras de aceitação de marcações (funções puras, cobertas por testes).
 * Filosofia: o servidor NUNCA descarta silenciosamente uma marcação plausível.
 * Ele aceita e SINALIZA (flags) o que for suspeito; o RH decide no Relatório de Ocorrências.
 * Só rejeita o que é inequivocamente inválido (QR adulterado, crachá revogado, data impossível).
 */
import { matchGeofence, isValidCoordinate } from '../../../../shared/geo';
import { verifyLocationQr, type HmacFn } from '../../../../shared/qr';
import type {
  CollectorId,
  Employee,
  PunchFlag,
  PunchInput,
  PunchMethod,
  Role,
  TenantSettings,
  WorkLocation,
} from '../../../../shared/types';

export const MAX_FUTURE_MS = 10 * 60 * 1000;
export const MAX_AGE_MS = 31 * 24 * 60 * 60 * 1000;
export const SKEW_TOLERANCE_MS = 2 * 60 * 1000;
export const ONLINE_WINDOW_MS = 5 * 60 * 1000;

export type RejectReason =
  | 'INVALID_PAYLOAD'
  | 'METHOD_NOT_ALLOWED'
  | 'NOT_YOUR_PUNCH'
  | 'EMPLOYEE_INACTIVE'
  | 'FUTURE_TIMESTAMP'
  | 'TOO_OLD'
  | 'QR_INVALID'
  | 'BADGE_INVALID'
  | 'FACE_REQUIRED';

export const REJECT_MESSAGE: Record<RejectReason, string> = {
  INVALID_PAYLOAD: 'Dados da marcação inválidos.',
  METHOD_NOT_ALLOWED: 'Este tipo de marcação não está habilitado para você.',
  NOT_YOUR_PUNCH: 'Você só pode registrar o seu próprio ponto.',
  EMPLOYEE_INACTIVE: 'Colaborador inativo.',
  FUTURE_TIMESTAMP: 'Horário da marcação está no futuro. Ajuste o relógio do aparelho.',
  TOO_OLD: 'Marcação com mais de 31 dias. Solicite um ajuste ao RH.',
  QR_INVALID: 'QR Code inválido ou de outra empresa.',
  BADGE_INVALID: 'Crachá inválido ou revogado.',
  FACE_REQUIRED: 'Reconhecimento facial obrigatório para este método.',
};

export function collectorFor(method: PunchMethod): CollectorId {
  // 01 = aplicativo mobile; 02 = navegador; 05 = outro dispositivo (WhatsApp).
  if (method === 'web') return '02';
  if (method === 'whatsapp') return '05';
  return '01';
}

const UUID_RE = /^[A-Za-z0-9_-]{8,80}$/;
const DOC_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export function isPunchInputShape(p: unknown): p is PunchInput {
  if (!p || typeof p !== 'object') return false;
  const x = p as PunchInput;
  return (
    typeof x.id === 'string' &&
    UUID_RE.test(x.id) &&
    typeof x.employeeId === 'string' &&
    DOC_ID_RE.test(x.employeeId) &&
    typeof x.method === 'string' &&
    Number.isFinite(x.markedAtMs) &&
    typeof x.clockVerified === 'boolean' &&
    typeof x.queuedOffline === 'boolean' &&
    !!x.device &&
    typeof x.device.id === 'string' &&
    x.device.id.length <= 128 &&
    (x.location == null || isValidCoordinate(x.location)) &&
    (x.face == null || (Number.isFinite(x.face.score) && typeof x.face.liveness === 'boolean'))
  );
}

export interface EvaluateContext {
  nowMs: number;
  tenantId: string;
  settings: TenantSettings;
  caller: { role: Role; employeeId: string | null; deviceLocationId: string | null; channel?: 'whatsapp' };
  employee: Employee | null;
  locations: WorkLocation[];
  locationSecret: (locationId: string) => string | null;
  hmac: HmacFn;
  sha256Hex: (s: string) => string;
  lastPunchMs: number | null;
}

export type Evaluation =
  | { ok: false; reason: RejectReason }
  | {
      ok: true;
      online: boolean;
      flags: PunchFlag[];
      locationId: string | null;
      distanceM: number | null;
      collector: CollectorId;
    };

const KIOSK_METHODS: PunchMethod[] = ['kiosk_qr', 'kiosk_face'];
const APP_METHODS: PunchMethod[] = ['app_gps', 'app_qr', 'app_face', 'web'];

function methodEnabled(method: PunchMethod, s: TenantSettings): boolean {
  switch (method) {
    case 'app_gps':
    case 'web':
      return s.features.gps;
    case 'app_qr':
      return s.features.qr;
    case 'app_face':
      return s.features.face;
    case 'kiosk_qr':
      return s.features.kiosk && s.features.qr;
    case 'kiosk_face':
      return s.features.kiosk && s.features.face;
    case 'whatsapp':
      return s.features.whatsapp;
    default:
      return false;
  }
}

export function evaluatePunch(input: PunchInput, ctx: EvaluateContext): Evaluation {
  const { nowMs, settings, caller, employee } = ctx;
  if (!isPunchInputShape(input)) return { ok: false, reason: 'INVALID_PAYLOAD' };
  if (!methodEnabled(input.method, settings)) return { ok: false, reason: 'METHOD_NOT_ALLOWED' };

  // Quem pode marcar o quê
  if (caller.role === 'kiosk') {
    if (!KIOSK_METHODS.includes(input.method)) return { ok: false, reason: 'METHOD_NOT_ALLOWED' };
  } else if (input.method === 'whatsapp') {
    // Só o webhook (canal confiável) cria marcações de WhatsApp.
    if (caller.channel !== 'whatsapp') return { ok: false, reason: 'METHOD_NOT_ALLOWED' };
    if (input.employeeId !== caller.employeeId) return { ok: false, reason: 'NOT_YOUR_PUNCH' };
  } else {
    if (!APP_METHODS.includes(input.method)) return { ok: false, reason: 'METHOD_NOT_ALLOWED' };
    if (input.employeeId !== caller.employeeId) return { ok: false, reason: 'NOT_YOUR_PUNCH' };
  }

  if (!employee || !employee.active) return { ok: false, reason: 'EMPLOYEE_INACTIVE' };
  if (employee.allowedMethods?.length && !employee.allowedMethods.includes(input.method)) {
    return { ok: false, reason: 'METHOD_NOT_ALLOWED' };
  }

  // Relógio
  if (input.markedAtMs > nowMs + MAX_FUTURE_MS) return { ok: false, reason: 'FUTURE_TIMESTAMP' };
  if (nowMs - input.markedAtMs > MAX_AGE_MS) return { ok: false, reason: 'TOO_OLD' };

  const flags = new Set<PunchFlag>();
  const age = nowMs - input.markedAtMs;
  const online = !input.queuedOffline && Math.abs(age) <= ONLINE_WINDOW_MS;

  if (input.markedAtMs > nowMs + SKEW_TOLERANCE_MS) flags.add('CLOCK_SKEW');
  if (online && Math.abs(age) > SKEW_TOLERANCE_MS) flags.add('CLOCK_SKEW');
  if (!online && !input.clockVerified) flags.add('CLOCK_UNVERIFIED');
  if (!online && age > settings.lateSyncHours * 3600 * 1000) flags.add('LATE_SYNC');
  if (ctx.lastPunchMs !== null && Math.abs(input.markedAtMs - ctx.lastPunchMs) < 60 * 1000) flags.add('DUPLICATE_NEARBY');

  let locationId: string | null = null;
  let distanceM: number | null = null;

  if (KIOSK_METHODS.includes(input.method)) {
    // O quiosque é fixo: o local é o cadastrado no dispositivo.
    locationId = caller.deviceLocationId;
  } else {
    const loc = input.location;
    if (!loc) {
      flags.add('NO_LOCATION');
    } else {
      if (loc.mocked) flags.add('MOCK_LOCATION');
      if ((loc.accuracy ?? 0) > 100) flags.add('LOW_ACCURACY');
      const allowed = employee.locationIds?.length
        ? ctx.locations.filter((l) => employee.locationIds.includes(l.id))
        : ctx.locations;
      const fence = matchGeofence(loc, allowed.filter((l) => l.active !== false));
      locationId = fence.locationId;
      distanceM = fence.distanceM;
      if (!fence.inside) flags.add('OUTSIDE_GEOFENCE');
    }
  }

  if (input.method === 'app_qr') {
    if (!input.qrToken) return { ok: false, reason: 'QR_INVALID' };
    const check = verifyLocationQr(ctx.hmac, input.qrToken, ctx.tenantId, ctx.locationSecret, input.markedAtMs);
    if (!check.ok) return { ok: false, reason: 'QR_INVALID' };
    locationId = check.locationId;
    if (check.kind === 'dynamic' && check.timeDeltaWindows > 2) flags.add('QR_TIME_MISMATCH');
    // O QR prova presença no local: a cerca de GPS deixa de ser determinante.
    flags.delete('OUTSIDE_GEOFENCE');
  }

  if (input.method === 'kiosk_qr') {
    if (!input.badgeToken || !employee.badgeTokenHash) return { ok: false, reason: 'BADGE_INVALID' };
    if (ctx.sha256Hex(input.badgeToken) !== employee.badgeTokenHash) return { ok: false, reason: 'BADGE_INVALID' };
  }

  if (input.method === 'app_face' || input.method === 'kiosk_face') {
    if (!input.face) return { ok: false, reason: 'FACE_REQUIRED' };
    if (input.face.score < settings.faceMatchThreshold || !input.face.liveness) flags.add('FACE_LOW_SCORE');
  }

  return { ok: true, online, flags: [...flags], locationId, distanceM, collector: collectorFor(input.method) };
}
