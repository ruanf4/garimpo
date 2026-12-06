import "server-only";

import { db } from "@/lib/db";
import { registrarEvento, type Autor } from "@/lib/negocios";

/**
 * "Gerar prévias" da Esteira: cria com o Claude a prévia de cada negócio em Encontrado que ainda não tem,
 * um por vez (cada um leva 2 a 6 minutos e usa o Claude da máquina).
 * shortcut: estado em memória do processo do Next; se o servidor reiniciar, o lote para no meio (é só clicar de novo).
 */

type Lote = { total: number; feitos: number; erros: number; atual: string | null; inicio: number };
const g = globalThis as unknown as { __lotePrevias?: Lote | null };

export const estadoDoLote = () => g.__lotePrevias ?? null;

/** Quem ainda precisa de prévia: Encontrado, sem prévia viva. Com WhatsApp primeiro. */
export async function semPrevia() {
  const lista = await db.negocio.findMany({
    where: { etapa: "ENCONTRADO", previas: { none: { status: { not: "DESCARTADA" }, expiraEm: { gt: new Date() } } } },
    orderBy: { criadoEm: "asc" },
    select: { id: true, nome: true, whatsapp: true },
  });
  return [...lista.filter((n) => n.whatsapp), ...lista.filter((n) => !n.whatsapp)];
}

export async function gerarPreviasEmLote(autor: Autor): Promise<number> {
  if (estadoDoLote()) return 0;
  const fila = await semPrevia();
  if (!fila.length) return 0;
  const lote: Lote = { total: fila.length, feitos: 0, erros: 0, atual: null, inicio: Date.now() };
  g.__lotePrevias = lote;
  void (async () => {
    const { criarPreviaComIA } = await import("@/lib/criador"); // import dinâmico: criador → previas → …
    for (const n of fila) {
      lote.atual = n.nome;
      try {
        await criarPreviaComIA(n.id, autor);
      } catch (e) {
        lote.erros++;
        await registrarEvento({ negocioId: n.id, ...autor, tipo: "NOTA", texto: `Gerar prévias: não consegui criar a página (${e instanceof Error ? e.message : String(e)}).` }).catch(() => null);
      }
      lote.feitos++;
    }
    g.__lotePrevias = null;
  })();
  return fila.length;
}
