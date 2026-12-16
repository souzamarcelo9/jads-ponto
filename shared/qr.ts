/**
 * Formatos de QR Code do JADS Ponto.
 *
 * 1) QR do LOCAL (o colaborador lê com o próprio celular):
 *    JP1.<tenantId>.<locationId>.<janela>.<assinatura>
 *    - janela = 0  → QR estático impresso (afixado na parede).
 *    - janela > 0  → QR dinâmico exibido no quiosque, muda a cada 30 s
 *                    (janela = floor(epochSeg / 30)). Impede foto/print reutilizado
 *                    e amarra a marcação offline a um horário real.
 *    - assinatura = HMAC-SHA256(segredoDoLocal, "JP1.<tenant>.<local>.<janela>") em base64url, 22 chars.
 *
 * 2) CRACHÁ do COLABORADOR (o quiosque lê):
 *    JB1.<tenantId>.<employeeId>.<aleatório>
 *    - O servidor guarda apenas SHA-256 do token (badgeTokenHash). Revogável a qualquer momento.
 *
 * A função HMAC é injetada para manter este módulo sem dependências
 * (Node usa `crypto`, o app usa `@noble/hashes`).
 */

export const QR_WINDOW_SECONDS = 30;

export type HmacFn = (key: string, message: string) => Uint8Array;

export interface LocationQr {
  tenantId: string;
  locationId: string;
  window: number;
  signature: string;
}

export interface BadgeQr {
  tenantId: string;
  employeeId: string;
  token: string;
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function base64url(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += chars[(n >> 18) & 63] + chars[(n >> 12) & 63] + chars[(n >> 6) & 63] + chars[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += chars[(n >> 18) & 63] + chars[(n >> 12) & 63];
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += chars[(n >> 18) & 63] + chars[(n >> 12) & 63] + chars[(n >> 6) & 63];
  }
  return out;
}

export function currentWindow(epochMs: number): number {
  return Math.floor(epochMs / 1000 / QR_WINDOW_SECONDS);
}

export function signLocationQr(
  hmac: HmacFn,
  secret: string,
  tenantId: string,
  locationId: string,
  window: number,
): string {
  const base = `JP1.${tenantId}.${locationId}.${window}`;
  const sig = base64url(hmac(secret, base)).slice(0, 22);
  return `${base}.${sig}`;
}

export function parseLocationQr(raw: string): LocationQr | null {
  const parts = (raw ?? '').trim().split('.');
  if (parts.length !== 5 || parts[0] !== 'JP1') return null;
  const [, tenantId, locationId, w, signature] = parts;
  const window = Number(w);
  if (!ID_RE.test(tenantId) || !ID_RE.test(locationId) || !Number.isInteger(window) || window < 0) return null;
  if (!/^[A-Za-z0-9_-]{22}$/.test(signature)) return null;
  return { tenantId, locationId, window, signature };
}

/** Comparação em tempo constante para evitar ataques de temporização. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type QrCheck =
  | { ok: true; kind: 'static' | 'dynamic'; locationId: string; timeDeltaWindows: number }
  | { ok: false; reason: 'FORMAT' | 'TENANT' | 'SIGNATURE' };

/**
 * Valida um QR de local. Para QR dinâmico, retorna quantas janelas de 30 s separam
 * o QR do horário declarado da marcação — o servidor sinaliza QR_TIME_MISMATCH se > 2.
 */
export function verifyLocationQr(
  hmac: HmacFn,
  raw: string,
  expectedTenantId: string,
  secretFor: (locationId: string) => string | null,
  markedAtMs: number,
): QrCheck {
  const qr = parseLocationQr(raw);
  if (!qr) return { ok: false, reason: 'FORMAT' };
  if (qr.tenantId !== expectedTenantId) return { ok: false, reason: 'TENANT' };
  const secret = secretFor(qr.locationId);
  if (!secret) return { ok: false, reason: 'SIGNATURE' };
  const expected = signLocationQr(hmac, secret, qr.tenantId, qr.locationId, qr.window).split('.')[4];
  if (!safeEqual(expected, qr.signature)) return { ok: false, reason: 'SIGNATURE' };
  if (qr.window === 0) return { ok: true, kind: 'static', locationId: qr.locationId, timeDeltaWindows: 0 };
  return {
    ok: true,
    kind: 'dynamic',
    locationId: qr.locationId,
    timeDeltaWindows: Math.abs(currentWindow(markedAtMs) - qr.window),
  };
}

export function buildBadgeToken(tenantId: string, employeeId: string, random: string): string {
  return `JB1.${tenantId}.${employeeId}.${random}`;
}

export function parseBadgeQr(raw: string): BadgeQr | null {
  const parts = (raw ?? '').trim().split('.');
  if (parts.length !== 4 || parts[0] !== 'JB1') return null;
  const [, tenantId, employeeId, random] = parts;
  if (!ID_RE.test(tenantId) || !ID_RE.test(employeeId) || !/^[A-Za-z0-9_-]{16,64}$/.test(random)) return null;
  return { tenantId, employeeId, token: raw.trim() };
}
