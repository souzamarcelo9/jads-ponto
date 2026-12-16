import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { HmacFn } from '../../../../shared/qr';
import { base64url } from '../../../../shared/qr';

export const sha256Hex = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

export const hmacSha256: HmacFn = (key, message) => new Uint8Array(createHmac('sha256', key).update(message).digest());

export const randomToken = (bytes = 18) => base64url(new Uint8Array(randomBytes(bytes)));

/** Código de ativação legível (sem 0/O/1/I), ex.: "K7QW-M2XP". */
export function activationCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) out += alphabet[bytes[i] % alphabet.length];
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

export function hexEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
