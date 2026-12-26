"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { NovoIcon, ExcluirIcon } from "@/components/icons/acao";
import { ligarEquipamentoFichaAction, soltarEquipamentoFichaAction } from "../actions";

/**
 * Equipamentos da ficha para o laboratório (0227): lista os ligados, deixa ligar um ativo e soltar um ligado.
 * As listas vêm prontas do servidor, das visões mínimas. O banco confere de novo (política da 0227).
 */
export interface EquipamentosLaboratorioProps {
  fichaId: string;
  ligados: readonly { id: string; codigo: string; descricao: string }[];
  disponiveis: readonly { id: string; codigo: string; descricao: string }[];
  /** false em ficha fora de rascunho/em_coleta/em_ensaio: só mostra. */
  editavel: boolean;
}

const CAMPO = "border border-subtle rounded-md px-3 py-2 min-h-11 bg-paper text-forest-ink text-app-body";

export function EquipamentosLaboratorio({ fichaId, ligados, disponiveis, editavel }: EquipamentosLaboratorioProps) {
  const router = useRouter();
  const [escolhido, setEscolhido] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, startTransition] = useTransition();
  const idsLigados = new Set(ligados.map((e) => e.id));
  const opcoes = disponiveis.filter((e) => !idsLigados.has(e.id));

  function executar(acao: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setErro(null);
    startTransition(async () => {
      const r = await acao();
      if (!r.ok) {
        setErro(r.error);
        return;
      }
      setEscolhido("");
      router.refresh();
    });
  }

  if (!editavel && ligados.length === 0) return null;

  return (
    <section className="bg-paper border border-subtle rounded-lg p-5 space-y-3" data-testid="ficha-equipamentos-lab">
      <h2 className="font-sans font-bold text-forest-ink text-lg">Equipamentos ({ligados.length})</h2>
      {ligados.length === 0 ? (
        <p className="text-app-body text-lichen">Nenhum equipamento ligado a esta ficha.</p>
      ) : (
        <ul className="divide-y divide-subtle">
          {ligados.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-2">
              <span className="text-app-body text-forest-ink">
                {e.codigo} · {e.descricao}
              </span>
              {editavel && (
                <button
                  type="button"
                  className="btn inline-flex items-center gap-2 whitespace-nowrap"
                  disabled={pendente}
                  onClick={() => executar(() => soltarEquipamentoFichaAction(fichaId, e.id))}
                  data-testid={`ficha-equipamento-soltar-${e.id}`}
                >
                  <ExcluirIcon width={20} height={20} />
                  Remover
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editavel && opcoes.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <select
            value={escolhido}
            onChange={(e) => setEscolhido(e.target.value)}
            className={CAMPO}
            aria-label="Equipamento usado"
            data-testid="ficha-equipamento-escolher"
          >
            <option value="">Escolha o equipamento</option>
            {opcoes.map((e) => (
              <option key={e.id} value={e.id}>
                {e.codigo} · {e.descricao}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-fill inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
            disabled={pendente || !escolhido}
            onClick={() => executar(() => ligarEquipamentoFichaAction(fichaId, escolhido))}
            data-testid="ficha-equipamento-ligar"
          >
            <NovoIcon width={20} height={20} />
            Ligar equipamento
          </button>
        </div>
      )}
      {erro && (
        <p role="alert" className="text-app-body text-status-block-text" data-testid="ficha-equipamento-erro">
          {erro}
        </p>
      )}
    </section>
  );
}
