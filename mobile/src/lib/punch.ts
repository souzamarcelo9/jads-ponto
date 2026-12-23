import * as Location from 'expo-location';
import * as Device from 'expo-device';
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import type { PunchFlag, PunchInput, PunchMethod } from '../../../shared/types';
import { APP_VERSION } from './config';
import { trustedNow } from './clock';
import { enqueue, flush } from './queue';
import { getDeviceId } from './secureStore';

export type PunchLocation = NonNullable<PunchInput['location']>;

/** Localização no momento da marcação (nunca em segundo plano). */
export async function getPunchLocation(timeoutMs = 12_000): Promise<PunchLocation | null> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') return null;
  const toLoc = (p: Location.LocationObject): PunchLocation => ({
    lat: p.coords.latitude,
    lng: p.coords.longitude,
    accuracy: p.coords.accuracy ?? null,
    mocked: !!p.mocked,
  });
  try {
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    if (pos) return toLoc(pos);
  } catch {
    // segue para a última posição conhecida
  }
  const last = await Location.getLastKnownPositionAsync({ maxAge: 3 * 60_000, requiredAccuracy: 200 });
  return last ? toLoc(last) : null;
}

export async function deviceInfo(): Promise<PunchInput['device']> {
  return {
    id: await getDeviceId(),
    model: Device.modelName ?? null,
    os: `${Platform.OS} ${Device.osVersion ?? ''}`.trim(),
    appVersion: APP_VERSION,
  };
}

export interface RegisterOptions {
  employeeId: string;
  employeeName?: string;
  method: PunchMethod;
  location?: PunchLocation | null;
  qrToken?: string;
  badgeToken?: string;
  face?: PunchInput['face'];
}

export interface RegisterResult {
  id: string;
  markedAtMs: number;
  status: 'accepted' | 'duplicate' | 'rejected' | 'queued';
  message?: string;
  flags: PunchFlag[];
  localTime?: string;
}

/**
 * Registra uma marcação: grava na fila local (funciona offline) e tenta enviar na hora.
 * O horário é capturado ANTES de qualquer espera (GPS, rede).
 */
export async function registerPunch(opts: RegisterOptions): Promise<RegisterResult> {
  const { ms, verified } = trustedNow();
  const input: PunchInput = {
    id: randomUUID(),
    employeeId: opts.employeeId,
    method: opts.method,
    markedAtMs: ms,
    clockVerified: verified,
    queuedOffline: false,
    location: opts.location ?? null,
    qrToken: opts.qrToken ?? null,
    badgeToken: opts.badgeToken ?? null,
    face: opts.face ?? null,
    device: await deviceInfo(),
  };
  await enqueue(input, opts.employeeName);
  const summary = await flush();
  const r = summary.results.find((x) => x.id === input.id);
  if (!r) return { id: input.id, markedAtMs: ms, status: 'queued', flags: [] };
  return { id: input.id, markedAtMs: ms, status: r.status, message: r.message, flags: r.flags ?? [], localTime: r.localTime };
}
