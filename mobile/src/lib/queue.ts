/**
 * Fila offline de marcações.
 * Toda marcação entra primeiro na fila (cifrada no aparelho) e é enviada assim que houver rede.
 * O ID de cada marcação é gerado no aparelho, então reenviar nunca duplica (idempotência).
 */
import NetInfo from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';
import type { PunchFlag, PunchInput } from '../../../shared/types';
import { call, isNetworkError } from './firebase';
import { setServerTime } from './clock';
import { loadEncrypted, saveEncrypted } from './secureStore';

export interface QueuedPunch {
  input: PunchInput;
  createdAtMs: number;
  attempts: number;
  lastError?: string;
}

export interface Receipt {
  id: string;
  employeeId: string;
  employeeName?: string;
  method: PunchInput['method'];
  markedAtMs: number;
  localDate?: string;
  localTime?: string;
  flags: PunchFlag[];
  status: 'accepted' | 'duplicate' | 'rejected';
  message?: string;
  syncedAtMs: number;
}

interface PunchResult {
  id: string;
  status: 'accepted' | 'duplicate' | 'rejected';
  message?: string;
  flags?: PunchFlag[];
  localDate?: string;
  localTime?: string;
}

const QUEUE_KEY = 'jads_queue_v1';
const RECEIPTS_KEY = 'jads_receipts_v1';
const MAX_RECEIPTS = 200;

let queue: QueuedPunch[] = [];
let receipts: Receipt[] = [];
let loaded = false;
let flushing: Promise<FlushSummary> | null = null;
const listeners = new Set<() => void>();
const names = new Map<string, string>();

function emit() {
  for (const l of listeners) l();
}

async function ensureLoaded() {
  if (loaded) return;
  queue = (await loadEncrypted<QueuedPunch[]>(QUEUE_KEY)) ?? [];
  receipts = (await loadEncrypted<Receipt[]>(RECEIPTS_KEY)) ?? [];
  loaded = true;
}

async function persist() {
  await Promise.all([saveEncrypted(QUEUE_KEY, queue), saveEncrypted(RECEIPTS_KEY, receipts.slice(0, MAX_RECEIPTS))]);
  emit();
}

export async function enqueue(input: PunchInput, employeeName?: string): Promise<void> {
  await ensureLoaded();
  if (employeeName) names.set(input.id, employeeName);
  queue.push({ input, createdAtMs: Date.now(), attempts: 0 });
  await persist();
}

export interface FlushSummary {
  sent: number;
  results: PunchResult[];
  offline: boolean;
}

/** Envia a fila em lotes de 50. Seguro chamar várias vezes (há trava). */
export function flush(): Promise<FlushSummary> {
  // Se já há um envio em andamento, encadeia outro: a marcação recém-criada
  // pode ter entrado na fila depois que o lote atual foi montado.
  if (flushing) return flushing.then(() => flush());
  flushing = doFlush().finally(() => {
    flushing = null;
  });
  return flushing;
}

async function doFlush(): Promise<FlushSummary> {
  await ensureLoaded();
  const summary: FlushSummary = { sent: 0, results: [], offline: false };
  if (!queue.length) return summary;
  const net = await NetInfo.fetch();
  if (net.isConnected === false || net.isInternetReachable === false) {
    summary.offline = true;
    return summary;
  }

  while (queue.length) {
    const batch = queue.slice(0, 50);
    const payload = batch.map((q) => ({
      ...q.input,
      // Considerada offline se não foi enviada na hora (falha anterior ou > 60 s na fila).
      queuedOffline: q.input.queuedOffline || q.attempts > 0 || Date.now() - q.createdAtMs > 60_000,
    }));
    try {
      const res = await call<{ punches: PunchInput[] }, { results: PunchResult[]; serverTimeMs: number }>(
        'syncPunches',
        { punches: payload },
        30_000,
      );
      setServerTime(res.serverTimeMs);
      const byId = new Map(res.results.map((r) => [r.id, r]));
      const now = Date.now();
      for (const q of batch) {
        const r = byId.get(q.input.id);
        if (!r) continue;
        receipts.unshift({
          id: q.input.id,
          employeeId: q.input.employeeId,
          employeeName: names.get(q.input.id),
          method: q.input.method,
          markedAtMs: q.input.markedAtMs,
          localDate: r.localDate,
          localTime: r.localTime,
          flags: r.flags ?? [],
          status: r.status,
          message: r.message,
          syncedAtMs: now,
        });
      }
      const before = queue.length;
      queue = queue.filter((q) => !byId.has(q.input.id));
      summary.sent += batch.length;
      summary.results.push(...res.results);
      await persist();
      if (queue.length === before) break; // servidor não respondeu sobre o lote: tenta depois
    } catch (err) {
      for (const q of batch) {
        q.attempts += 1;
        q.lastError = String((err as Error)?.message ?? err);
      }
      await persist();
      summary.offline = isNetworkError(err);
      break;
    }
  }
  return summary;
}

export async function getQueue(): Promise<QueuedPunch[]> {
  await ensureLoaded();
  return [...queue];
}

export async function getReceipts(employeeId?: string): Promise<Receipt[]> {
  await ensureLoaded();
  return employeeId ? receipts.filter((r) => r.employeeId === employeeId) : [...receipts];
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Hook: quantidade de marcações aguardando sincronização. */
export function usePendingCount(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const refresh = () => getQueue().then((q) => alive && setCount(q.length));
    refresh();
    const unsub = subscribe(refresh);
    return () => {
      alive = false;
      unsub();
    };
  }, []);
  return count;
}

/** Sincroniza automaticamente quando a conexão volta e tenta de novo a cada minuto. */
export function startAutoSync(): () => void {
  const unsub = NetInfo.addEventListener((state) => {
    if (state.isConnected && state.isInternetReachable !== false) void flush();
  });
  const timer = setInterval(() => {
    if (queue.length) void flush();
  }, 60_000);
  return () => {
    unsub();
    clearInterval(timer);
  };
}

export async function clearLocalData(): Promise<void> {
  await ensureLoaded();
  receipts = [];
  await persist();
}
