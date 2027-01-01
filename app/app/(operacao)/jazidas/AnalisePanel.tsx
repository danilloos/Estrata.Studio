"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalcPopover } from "@/components/ui/CalcPopover";
import { FormPanel } from "@/components/ui/FormPanel";
import { StatusBadge, type StatusBadgeStatus } from "@/components/ui/StatusBadge";
import { formatDate } from "@/lib/domain/format";
import {
  ACAO_RECOMENDADA_LABEL,
  CONCLUSAO_VIABILIDADE_LABEL,
  CONFIANCA_LABEL,
  REQUISITOS_USO,
  STATUS_TECNICO_LABEL,
  USO_INDICADO_LABEL,
  type AcaoRecomendada,
  type ConclusaoViabilidade,
  type Confianca,
  type ContextoAplicabilidade,
  type StatusTecnico,
  type UsoIndicado,
} from "@/lib/domain/jazida_catalogo";
import { calcularViabilidade } from "@/lib/domain/jazida_viabilidade/motor";
import type {
  ContextoJazida,
  NotaDetalhe,
  SugestaoAutomatica,
} from "@/lib/domain/jazida_viabilidade/tipos";
import type { CbrDerivado } from "@/lib/jazida/ponte";
import type { JazidaAnaliseRow, JazidaEvidenciaRow } from "@/lib/jazida_ciclo/schema";
import { criarAnaliseAction, type AnaliseActionState } from "./ciclo_actions";
import { SalvarIcon } from "@/components/icons/acao";

/**
 * AnalisePanel (T-123) — score de viabilidade + validação humana obrigatória.
 *
 * O motor T-120 (`calcularViabilidade`) é puro — roda no CLIENT, sem round-
 * trip ao servidor, porque não faz IO. O botão "Calcular sugestão" só
 * PRÉ-PREENCHE o form; nada é persistido até "Salvar análise" (que exige
 * parecer não-vazio — `ANALISE_FORM_SCHEMA` recusa string vazia).
 *
 * `cbrMedioPct`/`cbrMinimoPct` ganham fonte automática opcional via T-127:
 * a ponte ensaio↔camada (`derivarPonte`) deriva média/mínimo dos ensaios
 * FE02 vinculados a pontos/amostras e PRÉ-PREENCHE os inputs (editáveis —
 * o motor sugere, o humano valida). Flags qualitativas (matéria orgânica,
 * revisões conflitantes etc.) seguem sem fonte automática: são o humano
 * completando o que a matriz de evidências (status documental) não captura.
 */
export interface AnalisePanelProps {
  jazidaId: string;
  analiseAtiva: JazidaAnaliseRow | null;
  evidencias: JazidaEvidenciaRow[];
  contexto: ContextoAplicabilidade;
  /** T-127: CBR médio/mínimo derivado dos ensaios FE02 vinculados —
   * pré-preenchimento editável, não valor travado. */
  cbrDerivado?: CbrDerivado | null;
  /** Só o administrador do cliente grava análise (`jazida_analise_write`). */
  podeAnalisar: boolean;
}

const CONCLUSAO_TONE: Readonly<Record<ConclusaoViabilidade, StatusBadgeStatus>> = Object.freeze({
  viavel: "conforme",
  viavel_com_restricoes: "atencao",
  inviavel: "bloqueado",
  inconclusiva: "pendente",
});

export function AnalisePanel({
  jazidaId,
  analiseAtiva,
  evidencias,
  contexto,
  cbrDerivado,
  podeAnalisar,
}: AnalisePanelProps) {
  return (
    <section className="space-y-4" aria-label="Análise técnica" data-testid="analise-panel">
      <h2 className="font-display text-app-card text-forest-ink">Análise de viabilidade</h2>
      {analiseAtiva ? (
        <AnaliseAtivaCard analise={analiseAtiva} />
      ) : (
        <div className="rounded-card bg-paper elev-lattice p-6 text-center">
          <p className="text-app-body text-lichen">Nenhuma análise registrada.</p>
        </div>
      )}
      {podeAnalisar ? (
        <NovaAnaliseForm
          jazidaId={jazidaId}
          evidencias={evidencias}
          contexto={contexto}
          analiseAtiva={analiseAtiva}
          cbrDerivado={cbrDerivado}
        />
      ) : (
        <p className="text-app-body text-lichen">Só o administrador do cliente registra análise.</p>
      )}
    </section>
  );
}

function AnaliseAtivaCard({ analise }: { analise: JazidaAnaliseRow }) {
  return (
    <div className="rounded-card bg-paper elev-lattice p-4 space-y-3" data-testid="analise-ativa">
      <div className="flex items-center gap-3 flex-wrap">
        {analise.nota !== null && (
          <CalcPopover
            value={analise.nota.toLocaleString("pt-BR", { minimumFractionDigits: 1 })}
            formula="nota = min(média_ponderada, tetos) − heterogeneidade − conferência"
            vars={
              analise.nota_detalhe
                ? [
                    { label: "Média ponderada", value: analise.nota_detalhe.media_ponderada.toFixed(2) },
                    {
                      label: "Teto limitante",
                      value: analise.nota_detalhe.teto_limitante?.label ?? "nenhum",
                    },
                  ]
                : []
            }
            norm="REVISAO_INSTRUCOES_STATUS_TECNICO_JAZIDAS"
          />
        )}
        <StatusBadge
          status={CONCLUSAO_TONE[analise.conclusao_viabilidade]}
          label={CONCLUSAO_VIABILIDADE_LABEL[analise.conclusao_viabilidade]}
        />
        {analise.status_tecnico && (
          <span className="text-app-label text-lichen">
            {STATUS_TECNICO_LABEL[analise.status_tecnico]}
          </span>
        )}
        <span className="text-app-label text-lichen">Revisão {analise.revisao}</span>
      </div>
      <div className="flex items-center gap-3 flex-wrap text-app-label text-lichen">
        {analise.confianca && <span>Confiança: {CONFIANCA_LABEL[analise.confianca]}</span>}
        {analise.uso_indicado && <span>Uso indicado: {USO_INDICADO_LABEL[analise.uso_indicado]}</span>}
        {analise.acao_recomendada && (
          <span>Ação: {ACAO_RECOMENDADA_LABEL[analise.acao_recomendada]}</span>
        )}
      </div>
      {analise.parecer && <p className="text-app-body text-forest-ink">{analise.parecer}</p>}
      {analise.validado_em && (
        <p className="text-app-label text-lichen">
          Validado em {formatDate(analise.validado_em)}.
        </p>
      )}
    </div>
  );
}

function NovaAnaliseForm({
  jazidaId,
  evidencias,
  contexto,
  analiseAtiva,
  cbrDerivado,
}: {
  jazidaId: string;
  evidencias: JazidaEvidenciaRow[];
  contexto: ContextoAplicabilidade;
  analiseAtiva: JazidaAnaliseRow | null;
  cbrDerivado?: CbrDerivado | null;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  // T-127 — pré-preenchimento derivado dos ensaios FE02 vinculados; editável.
  const [cbrMedioPct, setCbrMedioPct] = useState(cbrDerivado ? String(cbrDerivado.cbrMedioPct) : "");
  const [cbrMinimoPct, setCbrMinimoPct] = useState(
    cbrDerivado ? String(cbrDerivado.cbrMinimoPct) : ""
  );
  const [resultado, setResultado] = useState<ReturnType<typeof calcularViabilidade> | null>(null);
  const [conclusao, setConclusao] = useState<ConclusaoViabilidade>("inconclusiva");
  const [statusTecnico, setStatusTecnico] = useState<StatusTecnico>("inconclusiva_para_pavimento");
  const [confianca, setConfianca] = useState<Confianca>("baixa");
  const [usoIndicado, setUsoIndicado] = useState<UsoIndicado>("sem_indicacao");
  const [acaoRecomendada, setAcaoRecomendada] = useState<AcaoRecomendada>("complementar_ensaios");
  const [insRef, setInsRef] = useState("");
  const [parecer, setParecer] = useState("");
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<AnaliseActionState | null>(null);

  function onCalcular() {
    const ctx: ContextoJazida = {
      ...contexto,
      cbrMedioPct: cbrMedioPct.trim() ? Number(cbrMedioPct) : undefined,
      cbrMinimoPct: cbrMinimoPct.trim() ? Number(cbrMinimoPct) : undefined,
    };
    const entrada = {
      contexto: ctx,
      evidencias: evidencias.map((e) => ({ itemKey: e.item_key, status: e.status })),
    };
    const r = calcularViabilidade(entrada);
    setResultado(r);
    setConclusao(r.conclusao);
    setStatusTecnico(r.statusTecnico);
    setConfianca(r.confianca);
    setUsoIndicado(r.usoIndicado);
    setAcaoRecomendada(r.acaoRecomendada);
    setInsRef(r.insRef.join(", "));
    setParecer(r.sugestaoAutomatica.parecer_sugerido);
  }

  function onSalvar() {
    if (!resultado) return;
    setPending(true);
    void (async () => {
      try {
        const result = await criarAnaliseAction(
          {
            jazida_id: jazidaId,
            nota: resultado.nota,
            conclusao_viabilidade: conclusao,
            status_tecnico: statusTecnico,
            confianca,
            uso_indicado: usoIndicado,
            acao_recomendada: acaoRecomendada,
            ins_ref: insRef,
            parecer,
          },
          resultado.notaDetalhe as NotaDetalhe,
          resultado.sugestaoAutomatica as SugestaoAutomatica
        );
        setState(result);
        if (result.ok) {
          router.refresh();
          setAberto(false);
          setResultado(null);
        }
      } finally {
        setPending(false);
      }
    })();
  }

  // T-165 f3: cadastro flutuante. Fechar pelo × precisa fazer o mesmo que o
  // Cancelar — descartar a sugestão calculada —, senão ela reaparece na
  // próxima abertura como se fosse do cadastro novo.
  function aoMudarAberto(abrir: boolean) {
    setAberto(abrir);
    if (!abrir) setResultado(null);
  }

  return (
    <FormPanel
      title={analiseAtiva ? "Nova revisão da análise" : "Nova análise de viabilidade"}
      ctaLabel={analiseAtiva ? "+ Nova revisão" : "+ Nova análise"}
      open={aberto}
      onOpenChange={aoMudarAberto}
    >
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          CBR médio (%)
          <input
            type="number"
            step="0.1"
            value={cbrMedioPct}
            onChange={(e) => setCbrMedioPct(e.target.value)}
            className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
          />
        </label>
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          CBR mínimo (%)
          <input
            type="number"
            step="0.1"
            value={cbrMinimoPct}
            onChange={(e) => setCbrMinimoPct(e.target.value)}
            className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
          />
        </label>
      </div>
      {cbrDerivado && (
        <p className="text-app-label text-lichen" data-testid="cbr-derivado-nota">
          CBR pré-preenchido a partir de {cbrDerivado.n} ensaio
          {cbrDerivado.n > 1 ? "s" : ""} FE02 vinculado
          {cbrDerivado.n > 1 ? "s" : ""} à jazida — confirme ou edite antes de calcular.
        </p>
      )}
      <button
        type="button"
        onClick={onCalcular}
        data-testid="calcular-sugestao"
        className="text-caption text-accent-700 underline"
      >
        Calcular sugestão
      </button>

      {resultado && (
        <>
          <AptidaoPorCamada cbrMedioPct={cbrMedioPct.trim() ? Number(cbrMedioPct) : null} />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1 text-app-label text-lichen">
              Nota sugerida
              <span className="text-app-body font-semibold text-forest-ink">
                {resultado.nota.toLocaleString("pt-BR", { minimumFractionDigits: 1 })}
              </span>
            </label>
            <label className="flex flex-col gap-1 text-app-label text-lichen">
              Conclusão
              <select
                value={conclusao}
                onChange={(e) => setConclusao(e.target.value as ConclusaoViabilidade)}
                className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
              >
                {Object.entries(CONCLUSAO_VIABILIDADE_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-app-label text-lichen">
              Status técnico
              <select
                value={statusTecnico}
                onChange={(e) => setStatusTecnico(e.target.value as StatusTecnico)}
                className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
              >
                {Object.entries(STATUS_TECNICO_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-app-label text-lichen">
              Confiança
              <select
                value={confianca}
                onChange={(e) => setConfianca(e.target.value as Confianca)}
                className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
              >
                {Object.entries(CONFIANCA_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-app-label text-lichen">
              Uso indicado
              <select
                value={usoIndicado}
                onChange={(e) => setUsoIndicado(e.target.value as UsoIndicado)}
                className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
              >
                {Object.entries(USO_INDICADO_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-app-label text-lichen">
              Ação recomendada
              <select
                value={acaoRecomendada}
                onChange={(e) => setAcaoRecomendada(e.target.value as AcaoRecomendada)}
                className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
              >
                {Object.entries(ACAO_RECOMENDADA_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1 text-app-label text-lichen">
            IN de referência
            <input
              type="text"
              value={insRef}
              onChange={(e) => setInsRef(e.target.value)}
              className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
            />
          </label>

          <label className="flex flex-col gap-1 text-app-label text-lichen">
            Parecer (validação humana obrigatória)
            <textarea
              value={parecer}
              onChange={(e) => setParecer(e.target.value)}
              rows={4}
              data-testid="analise-parecer"
              className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
            />
          </label>

          {state && !state.ok && (
            <p role="alert" className="text-app-label text-status-block-dot">
              {state.error}
            </p>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onSalvar}
              disabled={pending || !parecer.trim()}
              data-testid="analise-salvar"
              className="inline-flex items-center gap-1.5 whitespace-nowrap text-caption text-accent-700 underline disabled:opacity-60"
            >
              <SalvarIcon width={16} height={16} />
              {pending ? "Salvando…" : "Salvar análise"}
            </button>
            <button
              type="button"
              onClick={() => {
                setAberto(false);
                setResultado(null);
              }}
              disabled={pending}
              className="text-caption text-lichen underline disabled:opacity-60"
            >
              Cancelar
            </button>
          </div>
        </>
      )}
    </div>
    </FormPanel>
  );
}

/**
 * Aptidão por camada (subleito/reforço/sub-base) contra o CBR médio
 * informado — comparação direta com `REQUISITOS_USO.iscMinPct`. Base/
 * estabilizada dependem de LL/IP (não capturados nesta fatia, ficam
 * marcados como "requer ensaio de plasticidade").
 */
function AptidaoPorCamada({ cbrMedioPct }: { cbrMedioPct: number | null }) {
  const camadas = [
    { uso: "subleito" as const, label: "Subleito / Reforço" },
    { uso: "sub_base" as const, label: "Sub-base" },
  ];
  return (
    <div className="rounded-input border border-data p-3" data-testid="aptidao-por-camada">
      <p className="text-app-label text-lichen mb-1.5">
        Aptidão por camada (CBR)
      </p>
      <ul className="space-y-1 list-none p-0 m-0">
        {camadas.map(({ uso, label }) => {
          const min = REQUISITOS_USO[uso].iscMinPct;
          const apto = cbrMedioPct !== null && min !== undefined && cbrMedioPct >= min;
          return (
            <li key={uso} className="flex items-center justify-between text-app-label">
              <span className="text-forest-ink">{label}</span>
              <span className={apto ? "text-status-ok-dot" : "text-lichen"}>
                {cbrMedioPct === null ? "informe o CBR" : `mín. ${min}% — ${apto ? "apto" : "não apto"}`}
              </span>
            </li>
          );
        })}
        <li className="flex items-center justify-between text-app-label">
          <span className="text-forest-ink">Base / Estabilizada</span>
          <span className="text-lichen">requer LL/IP (não capturado nesta fatia)</span>
        </li>
      </ul>
    </div>
  );
}
