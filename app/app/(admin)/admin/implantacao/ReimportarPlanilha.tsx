"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatKm } from "@/lib/trecho/format";
import { formatDate, formatDecimalVariavel, formatObrasRenomeadas, isIsoDate } from "@/lib/domain/format";
import type { AlteracaoPrevia } from "@/lib/malha/reimport";

/**
 * Reimportação da planilha de metadados da malha (T-169 f4). Spec
 * §T-169-Malha §7: o servidor devolve o diff (prévia) e só grava quando o
 * usuário confirma — reenviando o MESMO arquivo com o hash da prévia.
 */

interface Previa {
  alteracoes: AlteracaoPrevia[];
  erros: { linha: number; mensagem: string }[];
  semMudanca: number;
  hash: string;
}

type Estado =
  | { fase: "inicial" }
  | { fase: "analisando" }
  | { fase: "previa"; arquivo: File; previa: Previa }
  | { fase: "gravando" }
  | { fase: "concluido"; gravados: number; obrasRenomeadas: number; aviso?: string }
  | { fase: "erro"; mensagem: string };

const MAX_LINHAS = 200;

export function ReimportarPlanilha({ projetoId }: { projetoId: string }) {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>({ fase: "inicial" });

  async function enviar(arquivo: File, hash?: string) {
    const form = new FormData();
    form.set("arquivo", arquivo);
    if (hash) {
      form.set("confirmar", "1");
      form.set("hash", hash);
    }
    try {
      const resposta = await fetch(`/api/malha/${projetoId}/reimport`, { method: "POST", body: form });
      const corpo = await resposta.json().catch(() => ({}));
      if (!resposta.ok) {
        setEstado({ fase: "erro", mensagem: corpo.error ?? `Falha (HTTP ${resposta.status}).` });
        return;
      }
      if (corpo.fase === "previa") setEstado({ fase: "previa", arquivo, previa: corpo as Previa });
      else {
        setEstado({ fase: "concluido", gravados: corpo.gravados, obrasRenomeadas: corpo.obrasRenomeadas ?? 0, aviso: corpo.aviso });
        router.refresh();
      }
    } catch {
      setEstado({ fase: "erro", mensagem: "Sem conexão com o servidor." });
    }
  }

  const podeEscolher = estado.fase === "inicial" || estado.fase === "concluido" || estado.fase === "erro";

  return (
    <div className="mt-4">
      {podeEscolher && (
        <label className="block">
          <span className="text-app-label font-medium text-lichen">Planilha editada (.xlsx)</span>
          <input
            type="file"
            accept=".xlsx"
            className="mt-1 block text-app-body"
            onChange={(e) => {
              const arquivo = e.target.files?.[0];
              if (arquivo) {
                setEstado({ fase: "analisando" });
                void enviar(arquivo);
              }
              e.target.value = "";
            }}
          />
        </label>
      )}

      {estado.fase === "analisando" && (
        <p className="mt-3 text-app-body text-lichen" role="status">Comparando a planilha com a malha…</p>
      )}
      {estado.fase === "gravando" && (
        <p className="mt-3 text-app-body text-lichen" role="status">Gravando alterações…</p>
      )}
      {estado.fase === "concluido" && (
        <p className="mt-3 text-app-body text-status-ok-text" role="status">
          {estado.gravados} marco(s) atualizado(s).
          {estado.obrasRenomeadas > 0 && <> {formatObrasRenomeadas(estado.obrasRenomeadas)}</>}
        </p>
      )}
      {estado.fase === "concluido" && estado.aviso && (
        <p className="mt-1 text-app-label text-status-block-text" role="alert">
          {estado.aviso}
        </p>
      )}
      {estado.fase === "erro" && (
        <p className="mt-3 text-app-body text-status-block-text" role="alert">{estado.mensagem}</p>
      )}

      {estado.fase === "previa" && (
        <PreviaDiff
          previa={estado.previa}
          onConfirmar={() => {
            const { arquivo, previa } = estado;
            setEstado({ fase: "gravando" });
            void enviar(arquivo, previa.hash);
          }}
          onCancelar={() => setEstado({ fase: "inicial" })}
        />
      )}
    </div>
  );
}

function PreviaDiff({
  previa,
  onConfirmar,
  onCancelar,
}: {
  previa: Previa;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const mudancas = previa.alteracoes.flatMap((a) =>
    a.mudancas.map((m) => ({ ...m, linha: a.linha, marco: `${a.rodovia} ${formatKm(a.km)}` }))
  );

  return (
    <div className="mt-3 space-y-3" data-testid="reimport-previa">
      <p className="text-app-body text-forest-ink">
        <strong>{previa.alteracoes.length}</strong> marco(s) com alteração ·{" "}
        {previa.semMudanca} sem mudança
        {previa.erros.length > 0 && (
          <>
            {" "}· <span className="text-status-block-text">{previa.erros.length} linha(s) com erro (ficam fora)</span>
          </>
        )}
      </p>

      {previa.erros.length > 0 && (
        <ul className="text-app-label text-status-block-text list-disc pl-5" data-testid="reimport-erros">
          {previa.erros.slice(0, 20).map((e) => (
            <li key={e.linha}>
              Linha {e.linha}: {e.mensagem}
            </li>
          ))}
          {previa.erros.length > 20 && <li>e mais {previa.erros.length - 20}.</li>}
        </ul>
      )}

      {mudancas.length > 0 && (
        <div className="overflow-auto max-h-80 rounded-card border border-[rgba(0,31,31,0.08)]">
          <table className="w-full border-collapse" data-testid="reimport-mudancas">
            <thead>
              <tr className="bg-forest-ink text-parchment text-left">
                <th className="px-3 py-2 text-app-eyebrow font-mono uppercase">Linha</th>
                <th className="px-3 py-2 text-app-eyebrow font-mono uppercase">Marco</th>
                <th className="px-3 py-2 text-app-eyebrow font-mono uppercase">Campo</th>
                <th className="px-3 py-2 text-app-eyebrow font-mono uppercase">Antes</th>
                <th className="px-3 py-2 text-app-eyebrow font-mono uppercase">Depois</th>
              </tr>
            </thead>
            <tbody>
              {mudancas.slice(0, MAX_LINHAS).map((m) => (
                <tr key={`${m.linha}-${m.campo}`} className="data-border">
                  <td className="px-3 py-1.5 text-app-cell font-mono tnum">{m.linha}</td>
                  <td className="px-3 py-1.5 text-app-cell font-mono">{m.marco}</td>
                  <td className="px-3 py-1.5 text-app-cell">{m.campo}</td>
                  <td className="px-3 py-1.5 text-app-cell text-mist">{exibir(m.antes)}</td>
                  <td className="px-3 py-1.5 text-app-cell">{exibir(m.depois)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {mudancas.length > MAX_LINHAS && (
            <p className="px-3 py-2 text-app-label text-mist">e mais {mudancas.length - MAX_LINHAS} mudança(s).</p>
          )}
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-fill btn-sm"
          disabled={previa.alteracoes.length === 0}
          onClick={onConfirmar}
        >
          Aplicar alterações em {previa.alteracoes.length} marco(s)
        </button>
        <button type="button" className="btn btn-sm" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

function exibir(v: string | number | boolean | null): string {
  if (v === null) return "(vazio)";
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  // Só na tela: o valor guardado, comparado e exportado segue em ISO / ponto decimal.
  if (typeof v === "number") {
    return Number(v.toFixed(3)) === v ? formatDecimalVariavel(v) : String(v).replace(".", ",");
  }
  return isIsoDate(v) ? (formatDate(v) ?? v) : v;
}
