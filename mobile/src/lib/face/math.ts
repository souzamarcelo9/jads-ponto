/** Operações vetoriais para comparar modelos faciais (embeddings). */

export function l2normalize(v: ArrayLike<number>): number[] {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  const n = Math.sqrt(sum) || 1;
  return Array.from(v, (x) => x / n);
}

/** Similaridade do cosseno entre vetores já normalizados (1 = idêntico). */
export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return -1;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

export interface Candidate {
  employeeId: string;
  embedding: number[];
}

/**
 * Identificação 1:N (quiosque): retorna o colaborador mais parecido.
 * Exige margem sobre o 2º colocado para evitar confusão entre pessoas parecidas.
 */
export function bestMatch(
  probe: number[],
  candidates: Candidate[],
  threshold: number,
  margin = 0.05,
): { employeeId: string; score: number } | null {
  let best: { employeeId: string; score: number } | null = null;
  let second = -1;
  for (const c of candidates) {
    const s = cosine(probe, c.embedding);
    if (!best || s > best.score) {
      if (best) second = Math.max(second, best.score);
      best = { employeeId: c.employeeId, score: s };
    } else {
      second = Math.max(second, s);
    }
  }
  if (!best || best.score < threshold) return null;
  if (candidates.length > 1 && best.score - second < margin) return null;
  return best;
}

/** Média de várias capturas (cadastro mais robusto). */
export function averageEmbedding(list: number[][]): number[] {
  if (!list.length) return [];
  const out = new Array(list[0].length).fill(0);
  for (const v of list) for (let i = 0; i < v.length; i++) out[i] += v[i];
  return l2normalize(out);
}
