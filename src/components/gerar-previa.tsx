"use client";

import { useState } from "react";

import { Enviar } from "@/components/cliente";

/** Escolhe o modelo e preenche as variáveis próprias dele (as do negócio já vêm sozinhas). */
export function CamposPrevia({ modelos, sugerido }: { modelos: { id: string; nome: string; extras: string[] }[]; sugerido?: string | null }) {
  const [id, setId] = useState("ia");
  const m = modelos.find((x) => x.id === id);
  if (!modelos.length) return <p className="text-[14px] text-tinta-3">Nenhum modelo ainda. Importe um em Prévias e modelos.</p>;
  return (
    <div className="flex flex-col gap-3">
      <select name="modeloId" value={id} onChange={(e) => setId(e.target.value)} className="campo">
        <option value="ia">Criar com o Claude no layout do Figma (2 a 6 min)</option>
        <option value="auto">Automático: melhor para o nicho{sugerido ? ` (${sugerido})` : ""}</option>
        {modelos.map((x) => (
          <option key={x.id} value={x.id}>
            {x.nome}
          </option>
        ))}
      </select>
      {m?.extras.map((v) => (
        <label key={v} className="block">
          <span className="mb-1 block text-[13px] text-tinta-2">
            <code className="kbd">{`{{${v}}}`}</code>
          </span>
          <input name={`v_${v}`} className="campo" />
        </label>
      ))}
      <div>
        <Enviar className="btn btn-acao btn-sm">Gerar prévia</Enviar>
      </div>
    </div>
  );
}
