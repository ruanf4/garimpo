"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition, type ReactNode } from "react";

import { moverCartao } from "@/acoes/operacao";
import { Avatar } from "@/components/ui";
import { ETAPAS } from "@/lib/etapas";

export type Cartao = { id: string; nome: string; cidade: string | null; etapa: string; ultimo: string | null; quando: string; valor: string | null; alerta: string | null };

/** Esteira: arrasta o cartão entre colunas (no celular, troca pela lista de etapas). */
export function Quadro({ cartoes, extras = {} }: { cartoes: Cartao[]; extras?: Partial<Record<string, ReactNode>> }) {
  const [, iniciar] = useTransition();
  const [lista, mover] = useOptimistic(cartoes, (atual, { id, etapa }: { id: string; etapa: string }) => atual.map((c) => (c.id === id ? { ...c, etapa } : c)));
  const [sobre, setSobre] = useState<string | null>(null);
  const COR: Record<string, string> = { ENCONTRADO: "var(--tinta-3)", PREVIA_PRONTA: "var(--info)", CONTATADO: "var(--alerta)", RESPONDEU: "var(--acao)", FECHADO: "var(--ok)", DESCARTADO: "var(--erro)" };

  const soltar = (id: string, etapa: string) => {
    if (lista.find((c) => c.id === id)?.etapa === etapa) return;
    iniciar(async () => {
      mover({ id, etapa });
      await moverCartao(id, etapa);
    });
  };

  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:-mx-8 sm:px-8">
      <div className="escalonado grid min-w-[1440px] grid-cols-6 gap-5">
        {ETAPAS.map((e) => {
          const daqui = lista.filter((c) => c.etapa === e.id);
          return (
            <section
              key={e.id}
              aria-label={e.nome}
              onDragOver={(ev) => {
                ev.preventDefault();
                setSobre(e.id);
              }}
              onDragLeave={() => setSobre((s) => (s === e.id ? null : s))}
              onDrop={(ev) => {
                ev.preventDefault();
                setSobre(null);
                soltar(ev.dataTransfer.getData("text/plain"), e.id);
              }}
              className={`hachura hachura-cheia flex min-h-[64vh] flex-col rounded-[18px] border p-3.5 transition-colors ${sobre === e.id ? "border-acao bg-acao-suave" : "border-transparent bg-rebaixo/60"}`}
            >
              <header className="flex items-center justify-between px-1.5 pb-4 pt-1">
                <h2 className="flex items-center gap-2 text-[14px]">
                  <span className="h-2 w-2 rounded-full" style={{ background: COR[e.id] }} />
                  {e.nome}
                </h2>
                <span className="num rounded-full bg-superficie px-2 text-[12px] leading-5 text-tinta-2">{daqui.length}</span>
              </header>
              {extras[e.id] && <div className="mb-4">{extras[e.id]}</div>}
              <ol className="flex flex-col gap-3">
                {daqui.map((c) => (
                  <li
                    key={c.id}
                    draggable
                    onDragStart={(ev) => ev.dataTransfer.setData("text/plain", c.id)}
                    className="group cursor-grab rounded-[14px] border border-linha bg-superficie p-4 shadow-[var(--sombra)] transition-shadow hover:shadow-[var(--sombra-alta)] active:cursor-grabbing"
                  >
                    <div className="flex items-start gap-3">
                      <Avatar nome={c.nome} tamanho={32} />
                      <div className="min-w-0 flex-1">
                        <Link href={`/negocios/${c.id}`} title={c.nome} className="line-clamp-2 break-words text-[14px] font-semibold leading-[1.35] hover:underline">
                          {c.nome}
                        </Link>
                        {c.cidade && <p className="mt-1 text-[12px] text-tinta-3">{c.cidade}</p>}
                      </div>
                    </div>
                    {c.valor && <p className="num mt-3 text-[13px] text-ok">{c.valor}</p>}
                    {c.alerta && <p className="mt-3 text-[12px] text-alerta">{c.alerta}</p>}
                    {c.ultimo && <p className="mt-3 line-clamp-2 text-[12.5px] leading-[1.5] text-tinta-2">{c.ultimo}</p>}
                    <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-linha pt-3">
                      <span className="whitespace-nowrap text-[11px] text-tinta-3">{c.quando}</span>
                      <select
                        aria-label="Mover para"
                        value={c.etapa}
                        onChange={(ev) => soltar(c.id, ev.target.value)}
                        className="max-w-[110px] rounded border border-linha bg-superficie px-1 py-0.5 text-[11px] text-tinta-2 lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100"
                      >
                        {ETAPAS.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.nome}
                          </option>
                        ))}
                      </select>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          );
        })}
      </div>
    </div>
  );
}
