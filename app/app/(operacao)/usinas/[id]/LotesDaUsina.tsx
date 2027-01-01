"use client";

/**
 * LotesDaUsina — lotes novos da usina: abrir (traço + data), fechar e reabrir
 * (T-250 fatia 3, DECISÃO-73/76). A página decide `podeAbrir`/`podeReabrir` com
 * `podeAbrirLote`/`podeReabrirLote`; as actions repetem a mesma checagem.
 */

import { useState } from "react";
import { CadastrosPendentes, QuemResolveCadastro } from "@/components/cadastro/CadastrosPendentes";
import type { CadastroPendente } from "@/lib/domain/cadastro_pendente";
import { ReabrirIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import { abrirLoteAction, fecharLoteAction, reabrirLoteAction } from "@/lib/lote/ciclo/actions";
import type { LoteCicloRow } from "@/lib/lote/ciclo/schema";
import { formatDate, hojeLocal } from "@/lib/domain/format";
import { inputCls } from "@/components/ui/inputCls";

export interface LotesDaUsinaProps {
  obraId: string;
  /** Cadastros que faltam para abrir lote; `null` = a leitura falhou. */
  cadastros: CadastroPendente[] | null;
  usinaId: string;
  usinaCodigo: string | null;
  lotes: LoteCicloRow[];
  dosagens: Array<{ id: string; nome: string }>;
  /** AAAA-MM-DD, data de Brasília (calculada no servidor). */
  hoje: string;
  podeAbrir: boolean;
  podeReabrir: boolean;
}

const FALHA = "Falha ao concluir. Tente de novo.";

export function LotesDaUsina({ obraId, cadastros, usinaId, usinaCodigo, lotes, dosagens, hoje, podeAbrir, podeReabrir }: LotesDaUsinaProps) {
  const router = useRouter();
  const [dosagemId, setDosagemId] = useState("");
  const [data, setData] = useState(hoje);
  const [pendente, setPendente] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [reabrindo, setReabrindo] = useState<string | null>(null);
  const [justificativa, setJustificativa] = useState("");

  async function executar(fn: () => Promise<{ ok: boolean; error?: string }>, aoConcluir?: () => void) {
    setPendente(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await fn();
      if (r.ok) {
        aoConcluir?.();
        router.refresh();
      } else {
        setErro(r.error ?? FALHA);
      }
    } catch {
      setErro(FALHA);
    } finally {
      setPendente(false);
    }
  }

  const abrir = () =>
    executar(
      async () => {
        const r = await abrirLoteAction({ usina_id: usinaId, dosagem_id: dosagemId, data });
        if (r.ok) setAviso(`Lote ${r.codigo} aberto.`);
        return r;
      },
      () => setDosagemId("")
    );

  const fechar = (loteId: string) => executar(() => fecharLoteAction(usinaId, loteId));

  const reabrir = (loteId: string) =>
    executar(
      () => reabrirLoteAction(usinaId, loteId, justificativa),
      () => {
        setReabrindo(null);
        setJustificativa("");
      }
    );

  return (
    <section className="bg-paper border border-subtle rounded-lg p-4 space-y-3" data-testid="usina-lotes">
      <h2 className="font-sans font-semibold text-forest-ink text-sm">Lotes</h2>

      {podeAbrir && !usinaCodigo && (
        <div>
          <p className="text-app-body text-status-warn-text">Defina o código da usina para abrir lotes.</p>
          <QuemResolveCadastro pendencias={cadastros} obraId={obraId} tipo="usina_sem_codigo" />
        </div>
      )}

      {podeAbrir && <CadastrosPendentes pendencias={cadastros} obraId={obraId} tipos={["sem_mistura"]} />}

      {podeAbrir && usinaCodigo && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-app-label text-lichen">
            Traço
            <select
              aria-label="Traço"
              value={dosagemId}
              onChange={(e) => setDosagemId(e.target.value)}
              className={`${inputCls(false)} mt-1 min-w-[16rem]`}
            >
              <option value="">Escolha o traço</option>
              {dosagens.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="text-app-label text-lichen">
            Data
            <input
              aria-label="Data"
              type="date"
              value={data}
              onChange={(e) => setData(e.target.value)}
              className={`${inputCls(false)} mt-1`}
            />
          </label>
          <button
            type="button"
            className="btn btn-sm btn-fill disabled:opacity-60 min-h-[44px]"
            disabled={pendente || !dosagemId}
            onClick={() => void abrir()}
          >
            Abrir lote
          </button>
        </div>
      )}

      {aviso && (
        <p role="status" className="text-app-label text-forest-ink">
          {aviso}
        </p>
      )}
      {erro && (
        <p role="alert" className="text-app-label text-status-block-text">
          {erro}
        </p>
      )}

      {lotes.length === 0 ? (
        <p className="text-app-label text-lichen">Nenhum lote nesta usina ainda.</p>
      ) : (
        <ul className="divide-y divide-subtle">
          {lotes.map((l) => (
            <li key={l.id} data-testid={`lote-ciclo-${l.id}`} className="py-2 space-y-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-mono font-semibold text-forest-ink">{l.codigo}</span>
                <span
                  className={
                    l.fechado
                      ? "rounded-full border border-subtle px-2 text-app-label text-lichen"
                      : "rounded-full border border-status-ok-dot px-2 text-app-label text-forest-ink"
                  }
                >
                  {l.fechado ? "Fechado" : "Aberto"}
                </span>
                <span className="text-app-body text-forest-ink">{l.traco}</span>
                <span className="text-app-label text-lichen">
                  Aberto em {l.abertoEm ? formatDate(hojeLocal(new Date(l.abertoEm))) : "—"}
                  {l.abertoPor ? ` por ${l.abertoPor}` : ""}
                </span>
                <span className="text-app-label text-lichen">{l.saidas} saídas</span>
                <span className="ml-auto flex gap-2">
                  {podeAbrir && !l.fechado && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline min-h-[44px] disabled:opacity-60"
                      disabled={pendente}
                      onClick={() => void fechar(l.id)}
                    >
                      Fechar
                    </button>
                  )}
                  {podeReabrir && l.fechado && reabrindo !== l.id && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline min-h-[44px] inline-flex items-center gap-2 whitespace-nowrap"
                      onClick={() => {
                        setReabrindo(l.id);
                        setJustificativa("");
                        setErro(null);
                      }}
                    >
                      <ReabrirIcon width={20} height={20} />
                      Reabrir
                    </button>
                  )}
                </span>
              </div>
              {l.justificativaReabertura && (
                <p className="text-app-label text-lichen">Reaberto: {l.justificativaReabertura}</p>
              )}
              {reabrindo === l.id && (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="text-app-label text-lichen flex-1 min-w-[16rem]">
                    Justificativa da reabertura
                    <textarea
                      aria-label="Justificativa da reabertura"
                      value={justificativa}
                      maxLength={500}
                      onChange={(e) => setJustificativa(e.target.value)}
                      className={`${inputCls(false)} mt-1`}
                      rows={2}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm btn-fill min-h-[44px] disabled:opacity-60"
                    disabled={pendente || justificativa.trim() === ""}
                    onClick={() => void reabrir(l.id)}
                  >
                    Confirmar reabertura
                  </button>
                  <button type="button" className="btn btn-sm btn-outline min-h-[44px]" onClick={() => setReabrindo(null)}>
                    Cancelar
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
