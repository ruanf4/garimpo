import "server-only";

/**
 * Andamento da criação de página com o Claude, por negócio (0 a 100), para a barra da página do negócio.
 * shortcut: fica na memória do processo do Next; some se o servidor reiniciar. Com várias instâncias, mover para o banco.
 */
export type Progresso = { pct: number; etapa: string; inicio: number; fim?: number; erro?: string };

const g = globalThis as { __progresso?: Map<string, Progresso> };
const mapa = (g.__progresso ??= new Map());

export function iniciarProgresso(negocioId: string) {
  mapa.set(negocioId, { pct: 2, etapa: "Começando", inicio: Date.now() });
}

export function marcarProgresso(negocioId: string, pct: number, etapa: string) {
  const p = mapa.get(negocioId);
  if (p && !p.fim) mapa.set(negocioId, { ...p, pct: Math.max(p.pct, Math.min(99, Math.round(pct))), etapa });
}

export function concluirProgresso(negocioId: string, erro?: string) {
  const p = mapa.get(negocioId);
  if (p) mapa.set(negocioId, { ...p, pct: erro ? p.pct : 100, etapa: erro ? "Parou" : "Pronto", fim: Date.now(), erro });
}

/** Andamento atual; os concluídos somem 2 minutos depois. */
export function lerProgresso(negocioId: string): Progresso | null {
  const p = mapa.get(negocioId);
  if (p?.fim && Date.now() - p.fim > 120_000) { mapa.delete(negocioId); return null; }
  return p ?? null;
}

/** Enquanto o Claude escreve, avança pelo tempo médio (~2 min) de `de` até `ate`, sem chegar ao fim. Devolve a função que para. */
export function avancarPeloTempo(negocioId: string, de: number, ate: number, etapa: string, mediaMs = 120_000) {
  const t0 = Date.now();
  const relogio = setInterval(() => marcarProgresso(negocioId, de + (ate - de) * Math.min(0.97, (Date.now() - t0) / mediaMs), etapa), 1_000);
  return () => clearInterval(relogio);
}
