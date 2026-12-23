/**
 * Relógio confiável para marcações offline.
 *
 * Sempre que há internet, ancoramos o horário do servidor junto com dois relógios do aparelho:
 * o de parede (Date.now, que o usuário pode alterar) e o monotônico (performance.now, que não muda
 * quando o usuário mexe no relógio). Na hora da marcação comparamos os dois:
 *  - avançaram juntos → horário confiável (corrigido pelo desvio do servidor);
 *  - relógio de parede "voltou" → usuário alterou o relógio: usamos o monotônico e marcamos não verificado;
 *  - parede avançou mais (aparelho dormiu ou relógio adiantado) → usamos a parede corrigida, não verificado.
 * O servidor sinaliza CLOCK_UNVERIFIED nas marcações offline não verificadas.
 */
import { call } from './firebase';

interface Anchor {
  serverMs: number;
  wallMs: number;
  monoMs: number;
}

let anchor: Anchor | null = null;
const DRIFT_TOLERANCE_MS = 60_000;

export function setServerTime(serverMs: number, rttMs = 0): void {
  anchor = { serverMs: serverMs + rttMs / 2, wallMs: Date.now(), monoMs: performance.now() };
}

export async function syncClock(): Promise<boolean> {
  try {
    const t0 = performance.now();
    const { nowMs } = await call<Record<string, never>, { nowMs: number }>('serverTime', {}, 8000);
    setServerTime(nowMs, performance.now() - t0);
    return true;
  } catch {
    return false;
  }
}

export function trustedNow(): { ms: number; verified: boolean } {
  if (!anchor) return { ms: Date.now(), verified: false };
  const wallElapsed = Date.now() - anchor.wallMs;
  const monoElapsed = performance.now() - anchor.monoMs;
  const offset = anchor.serverMs - anchor.wallMs;
  if (Math.abs(wallElapsed - monoElapsed) <= DRIFT_TOLERANCE_MS) {
    return { ms: Date.now() + offset, verified: true };
  }
  if (wallElapsed < monoElapsed) {
    return { ms: anchor.serverMs + monoElapsed, verified: false };
  }
  return { ms: Date.now() + offset, verified: false };
}

export const hasAnchor = () => anchor !== null;
