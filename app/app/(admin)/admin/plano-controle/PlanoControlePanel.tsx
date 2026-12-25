"use client";

import { useState } from "react";
import { ExcluirIcon, SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import { feLabel } from "@/lib/domain/ficha_catalogo";
import {
  removerPlanoControleAction,
  salvarPlanoControleAction,
  type PlanoControleActionState,
} from "@/lib/plano_controle/actions";
import {
  FREQUENCIA_UNIDADES,
  FREQUENCIA_UNIDADE_LABEL,
  type FrequenciaUnidade,
  type PlanoControleRow,
} from "@/lib/plano_controle/schema";

interface ObraOpcao {
  id: string;
  nome: string;
}

function regraResumo(row: PlanoControleRow): string {
  if (row.quantidade_fixa != null) return `${row.quantidade_fixa} exemplares`;
  if (row.frequencia_valor != null && row.frequencia_unidade != null) {
    return `1 a cada ${row.frequencia_valor} ${FREQUENCIA_UNIDADE_LABEL[row.frequencia_unidade]}`;
  }
  return "—";
}

/**
 * T-73 — PCT: lista regras existentes (default do tenant + overrides de
 * obra) e um form para criar/editar. `obra_id = ""` no form mapeia para
 * `null` (default do tenant) — select nativo não representa null.
 */
export function PlanoControlePanel({
  rows,
  obras,
  feCodes,
}: {
  rows: PlanoControleRow[];
  obras: ObraOpcao[];
  feCodes: readonly string[];
}) {
  const router = useRouter();
  const [feCode, setFeCode] = useState(feCodes[0] ?? "");
  const [obraId, setObraId] = useState<string>("");
  const [modo, setModo] = useState<"quantidade" | "frequencia">("quantidade");
  const [quantidade, setQuantidade] = useState("");
  const [freqValor, setFreqValor] = useState("");
  const [freqUnidade, setFreqUnidade] = useState<FrequenciaUnidade>("m2");
  const [contratoRef, setContratoRef] = useState("");
  const [state, setState] = useState<PlanoControleActionState | null>(null);
  const [pending, setPending] = useState(false);

  const nomeObra = (id: string | null) =>
    id === null ? "Default do cliente" : obras.find((o) => o.id === id)?.nome ?? id;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await salvarPlanoControleAction({
          obra_id: obraId === "" ? null : obraId,
          fe_code: feCode,
          quantidade_fixa: modo === "quantidade" && quantidade ? Number(quantidade) : null,
          frequencia_valor: modo === "frequencia" && freqValor ? Number(freqValor) : null,
          frequencia_unidade: modo === "frequencia" ? freqUnidade : null,
          contrato_ref: contratoRef,
        });
        setState(result);
        if (result.ok) {
          setQuantidade("");
          setFreqValor("");
          setContratoRef("");
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  function onRemover(id: string) {
    void (async () => {
      const result = await removerPlanoControleAction(id);
      setState(result);
      if (result.ok) router.refresh();
    })();
  }

  return (
    <div className="grid gap-5 md:grid-cols-2 items-start">
      <form onSubmit={onSubmit} className="rounded-card bg-paper p-5 elev-lattice space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="pill-category">PCT</span>
          <span className="font-display text-app-card text-forest-ink">Nova regra</span>
        </div>

        <div className="flex items-end gap-2">
          <label className="flex-1">
            <span className="text-app-label text-lichen">FE</span>
            <select
              value={feCode}
              onChange={(e) => setFeCode(e.target.value)}
              className="mt-1 w-full px-2.5 py-1.5 rounded-input border border-data text-app-cell"
            >
              {feCodes.map((fe) => (
                <option key={fe} value={fe}>
                  {feLabel(fe)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex-1">
            <span className="text-app-label text-lichen">Escopo</span>
            <select
              value={obraId}
              onChange={(e) => setObraId(e.target.value)}
              className="mt-1 w-full px-2.5 py-1.5 rounded-input border border-data text-app-cell"
            >
              <option value="">Default do cliente</option>
              {obras.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nome}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex items-center gap-4">
          <label className="flex items-center gap-1.5 text-app-body text-forest-ink">
            <input
              type="radio"
              checked={modo === "quantidade"}
              onChange={() => setModo("quantidade")}
            />
            Quantidade fixa
          </label>
          <label className="flex items-center gap-1.5 text-app-body text-forest-ink">
            <input
              type="radio"
              checked={modo === "frequencia"}
              onChange={() => setModo("frequencia")}
            />
            Frequência
          </label>
        </div>

        {modo === "quantidade" ? (
          <label className="block">
            <span className="text-app-label font-medium text-lichen">Exemplares</span>
            <input
              type="number"
              min={1}
              value={quantidade}
              onChange={(e) => setQuantidade(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
            />
          </label>
        ) : (
          <div className="flex items-end gap-2">
            <label className="flex-1">
              <span className="text-app-label font-medium text-lichen">1 a cada</span>
              <input
                type="number"
                min={0.01}
                step="0.01"
                value={freqValor}
                onChange={(e) => setFreqValor(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
              />
            </label>
            <label>
              <span className="text-app-label text-lichen">Unidade</span>
              <select
                value={freqUnidade}
                onChange={(e) => setFreqUnidade(e.target.value as FrequenciaUnidade)}
                className="mt-1 px-2.5 py-1.5 rounded-input border border-data text-app-cell"
              >
                {FREQUENCIA_UNIDADES.map((u) => (
                  <option key={u} value={u}>
                    {FREQUENCIA_UNIDADE_LABEL[u]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <label className="block">
          <span className="text-app-label font-medium text-lichen">Referência contratual</span>
          <input
            value={contratoRef}
            onChange={(e) => setContratoRef(e.target.value)}
            placeholder="ex.: item 8.2.2.2 do contrato"
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
          />
        </label>

        {state && !state.ok && (
          <p className="text-app-label text-status-block-text">{state.error}</p>
        )}

        <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : "Salvar regra"}
        </button>
      </form>

      <div className="rounded-card bg-paper p-5 elev-lattice">
        <div className="flex items-center gap-2.5 mb-4">
          <span className="pill-category">Regras</span>
          <span className="font-display text-app-card text-forest-ink">Cadastradas</span>
        </div>

        {rows.length === 0 && (
          <p className="text-app-body text-lichen">
            Nenhuma regra ainda. Cadastre a primeira ao lado.
          </p>
        )}

        <div className="flex flex-col gap-2">
          {rows.map((row) => (
            <div
              key={row.id}
              className="flex items-center gap-3 rounded-sm data-border px-3 py-2"
            >
              <span className="font-mono text-app-eyebrow uppercase text-lichen">
                {row.fe_code}
              </span>
              <span className="flex-1 text-app-body text-forest-ink">
                {feLabel(row.fe_code, false)} · {nomeObra(row.obra_id)} — {regraResumo(row)}
                {row.contrato_ref ? ` (${row.contrato_ref})` : ""}
              </span>
              <button
                type="button"
                onClick={() => onRemover(row.id)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap text-app-label text-status-block-text"
              >
                <ExcluirIcon width={16} height={16} />
                Remover
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
