"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type Progresso = { pct: number; etapa: string; inicio: number; fim?: number; erro?: string };

/** Barra 0-100 enquanto o Claude cria a página do negócio. Some sozinha quando termina. */
export function ProgressoIA({ negocioId, inicial }: { negocioId: string; inicial: Progresso | null }) {
  const [p, setP] = useState<Progresso | null>(inicial);
  const [agora, setAgora] = useState(() => Date.now());
  const router = useRouter();

  useEffect(() => setP(inicial), [inicial]);

  useEffect(() => {
    if (!p || p.fim) return;
    const t = setInterval(async () => {
      setAgora(Date.now());
      const r = await fetch(`/api/progresso/${negocioId}`, { cache: "no-store" }).catch(() => null);
      const novo = (await r?.json().catch(() => null)) as Progresso | null;
      if (!novo) return;
      setP(novo);
      if (novo.fim) router.refresh(); // mostra a prévia nova (ou o erro na linha do tempo)
    }, 1500);
    return () => clearInterval(t);
  }, [p, negocioId, router]);

  if (!p) return null;
  const seg = Math.round(((p.fim ?? agora) - p.inicio) / 1000);
  const cor = p.erro ? "bg-erro" : p.fim ? "bg-ok" : "bg-acao";
  return (
    <div role="status" aria-live="polite" className="caixa mb-4 p-4">
      <div className="mb-2 flex items-center justify-between gap-3 text-[14px]">
        <span className="font-semibold">{p.erro ? "A criação parou" : p.fim ? "Prévia pronta" : "Criando a página com o Claude"}</span>
        <span className="num text-tinta-2">{p.pct}% · {Math.floor(seg / 60)}:{String(seg % 60).padStart(2, "0")}</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-linha" aria-hidden="true">
        <div className={`h-full rounded-full ${cor} transition-[width] duration-700 ease-out`} style={{ width: `${p.pct}%` }} />
      </div>
      <p className={`mt-2 text-[13px] ${p.erro ? "text-erro" : "text-tinta-3"}`}>{p.erro ?? p.etapa}</p>
    </div>
  );
}
