import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type { JadsClaims, Role, Tenant } from '../../../../shared/types';
import { tenantRef } from './app';

export interface Caller {
  uid: string;
  tenantId: string;
  role: Role;
  employeeId: string | null;
  deviceId: string | null;
}

export function fail(code: ConstructorParameters<typeof HttpsError>[0], message: string): never {
  throw new HttpsError(code, message);
}

export function requireCaller(req: CallableRequest<unknown>, roles?: Role[]): Caller {
  if (!req.auth) fail('unauthenticated', 'Faça login para continuar.');
  const claims = req.auth.token as JadsClaims;
  if (!claims.tenantId || !claims.role) fail('permission-denied', 'Usuário sem empresa vinculada.');
  if (roles && !roles.includes(claims.role)) fail('permission-denied', 'Você não tem permissão para esta ação.');
  return {
    uid: req.auth.uid,
    tenantId: claims.tenantId,
    role: claims.role,
    employeeId: claims.employeeId ?? null,
    deviceId: claims.deviceId ?? null,
  };
}

export function requireSuperAdmin(req: CallableRequest<unknown>): string {
  if (!req.auth || (req.auth.token as JadsClaims).superAdmin !== true) {
    fail('permission-denied', 'Somente o administrador da plataforma pode executar esta ação.');
  }
  return req.auth.uid;
}

/** Carrega a empresa e bloqueia empresas suspensas/canceladas. */
export async function loadActiveTenant(tenantId: string): Promise<Tenant> {
  const snap = await tenantRef(tenantId).get();
  if (!snap.exists) fail('not-found', 'Empresa não encontrada.');
  const tenant = { id: snap.id, ...snap.data() } as Tenant;
  if (tenant.status !== 'active' && tenant.status !== 'trial') {
    fail('failed-precondition', 'A assinatura desta empresa está suspensa. Contate o RH.');
  }
  return tenant;
}

export function str(v: unknown, field: string, opts: { min?: number; max?: number; optional?: boolean } = {}): string {
  if (v === undefined || v === null || v === '') {
    if (opts.optional) return '';
    fail('invalid-argument', `Campo obrigatório: ${field}`);
  }
  if (typeof v !== 'string') fail('invalid-argument', `Campo inválido: ${field}`);
  const s = v.trim();
  if (opts.min && s.length < opts.min) fail('invalid-argument', `${field} deve ter ao menos ${opts.min} caracteres`);
  if (opts.max && s.length > opts.max) fail('invalid-argument', `${field} deve ter no máximo ${opts.max} caracteres`);
  return s;
}

export const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const isTime = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
