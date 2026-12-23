/**
 * Pacote offline do quiosque (PontoREP): baixado do servidor e guardado cifrado no tablet.
 * Permite identificar colaboradores por crachá QR ou rosto mesmo sem internet.
 */
import { useCallback, useEffect, useState } from 'react';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { utf8Encode } from './utf8';
import type { HmacFn } from '../../../shared/qr';
import type { PunchMethod, TenantBrand, TenantSettings, WorkLocation } from '../../../shared/types';
import { call } from './firebase';
import { loadEncrypted, saveEncrypted } from './secureStore';

export interface KioskEmployee {
  id: string;
  name: string;
  badgeTokenHash: string | null;
  allowedMethods: PunchMethod[];
  faceEnrolled: boolean;
}

export interface KioskPack {
  tenant: { id: string; name: string; legalName: string; brand: TenantBrand; settings: TenantSettings };
  device: { id: string; name: string; locationId: string };
  location: WorkLocation | null;
  qrSecret: string;
  employees: KioskEmployee[];
  faceTemplates: { employeeId: string; embedding: number[]; modelVersion: string }[];
  issuedAtMs: number;
}

const PACK_KEY = 'jads_kiosk_pack_v1';
const REFRESH_MS = 30 * 60_000;

export const nobleHmac: HmacFn = (key, message) => hmac(sha256, utf8Encode(key), utf8Encode(message));
export const sha256Hex = (s: string) => bytesToHex(sha256(utf8Encode(s)));

export async function refreshPack(): Promise<KioskPack> {
  const pack = await call<Record<string, never>, KioskPack>('kioskBootstrap', {}, 60_000);
  await saveEncrypted(PACK_KEY, pack);
  return pack;
}

export function useKioskPack(autoRefresh = true) {
  const [pack, setPack] = useState<KioskPack | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setPack(await refreshPack());
      setError(null);
    } catch (err) {
      setError(String((err as Error).message ?? err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    loadEncrypted<KioskPack>(PACK_KEY).then((cached) => {
      if (!alive) return;
      if (cached) {
        setPack(cached);
        setLoading(false);
      }
      if (autoRefresh || !cached) void refresh();
    });
    const id = autoRefresh ? setInterval(() => void refresh(), REFRESH_MS) : undefined;
    return () => {
      alive = false;
      if (id) clearInterval(id);
    };
  }, [refresh, autoRefresh]);

  return { pack, error, loading, refresh };
}

/** Evita marcações repetidas do mesmo colaborador em sequência (ex.: crachá lido duas vezes). */
const lastPunch = new Map<string, number>();
export function recentlyPunched(employeeId: string, windowMs = 60_000): number | null {
  const t = lastPunch.get(employeeId);
  return t && Date.now() - t < windowMs ? t : null;
}
export function markPunched(employeeId: string) {
  lastPunch.set(employeeId, Date.now());
}
