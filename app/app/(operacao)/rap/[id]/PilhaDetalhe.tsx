import { SetaIcon } from "@/components/icons/sinais";
import type { ElementType } from "react";
import Link from "next/link";
import clsx from "clsx";
import { BackLink } from "@/components/ui/BackLink";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CalcPopover } from "@/components/ui/CalcPopover";
import { TipBasic } from "@/components/ui/TipBasic";
import { FotosCampoPanel, type AnexoUploadState } from "@/components/campo/FotosCampoPanel";
import { AvisoCancelado } from "@/components/cancelamento/AvisoCancelado";
import { CancelarRegistro } from "@/components/cancelamento/CancelarRegistro";
import { NovoLevantamentoPanel } from "./NovoLevantamentoPanel";
import { formatDate, formatDecimal } from "@/lib/domain/format";
import type { PilhaFotoRow } from "@/lib/pilha/queries";
import type { CriarLevantamentoState } from "../actions";
import {
  PILHA_STATUS_TO_BADGE,
  PILHA_STATUS_LABEL,
  CONTAMINACAO_LABEL,
  CONTAMINACAO_TIP,
  ORIGEM_DENSIDADE_PILHA_LABEL,
  type PilhaDetail,
  type LevantamentoHistorico,
  type LoteReutilizouRap,
} from "@/lib/pilha/schema";

/**
 * PilhaDetalhe (T-20) — Detalhe da Pilha de RAP (Tela 9 do Design System).
 *
 * Server Component (sem "use client"): interatividade limitada a `<Link>`s
 * (breadcrumb, lotes que reutilizaram). Únicos componentes cliente indiretos
 * são `<CalcPopover>` (massa) e `<TipBasic>` (contaminação) — ambas ilhas
 * client com estado puramente local (hover/click).
 *
 * Layout: tela de detalhe da pilha de RAP (ver `DESIGN.md`).
 *
 * Estrutura:
 *   - Breadcrumb ‹ Voltar para pilhas
 *   - Header: nome + StatusBadge
 *   - Métricas grid 4 colunas:
 *     - Localização (rodovia + km)
 *     - Volume estimado (m³)
 *     - Massa (CalcPopover "Massa = Volume × Densidade")
 *     - Contaminação (TipBasic + label pt-BR do último levantamento)
 *   - Grid 2 colunas:
 *     - Histórico de levantamentos (timeline — último verde, demais cinza)
 *     - Lotes que reutilizaram este RAP (lista clicável ou empty state)
 *   - Observação (se houver) — span completo
 *   - Footer auditoria: "Cadastrado em dd/mm/aaaa · atualizado em ..."
 *
 * Decisões:
 *   - `volume_m3`/`massa_t`/`contaminacao` derivam do último levantamento
 *     (join client-side feito em `getPilha`). Quando null, exibe "—".
 *   - `criado_por_nome` (T-97): resolvido via join com `app_user` em
 *     `getPilha` — footer mostra apenas a data quando é null.
 *   - Contaminação é categórica (`organica|inorganica|limpo`) — exibimos o
 *     label pt-BR, não %. Gap documentado para T-21 (decidir se vira numeric).
 *   - Timeline sempre termina com item "Pilha cadastrada" (gray dot), mesmo
 *     quando não há levantamentos — espelha design handoff linhas 619-622.
 */
export interface PilhaDetalheProps {
  pilha: PilhaDetail;
  levantamentos: LevantamentoHistorico[];
  lotes: LoteReutilizouRap[];
  fotos: PilhaFotoRow[];
  anexarFotoAction: (
    prev: AnexoUploadState,
    formData: FormData
  ) => Promise<AnexoUploadState>;
  criarLevantamentoAction: (
    prev: CriarLevantamentoState,
    formData: FormData
  ) => Promise<CriarLevantamentoState>;
  anexarLevantamentoFotoAction: (
    prev: AnexoUploadState,
    formData: FormData
  ) => Promise<AnexoUploadState>;
  /** `podeVerLotes()`: sem ele (apontador) o ticket aparece sem link para `/lotes`. */
  podeVerLote?: boolean;
  /** `quemCancela`, decidido na página. */
  podeCancelar?: boolean;
}

export function PilhaDetalhe({
  pilha,
  levantamentos,
  lotes,
  fotos,
  anexarFotoAction,
  criarLevantamentoAction,
  anexarLevantamentoFotoAction,
  podeVerLote = true,
  podeCancelar = false,
}: PilhaDetalheProps) {
  return (
    <div
      className="p-6 max-w-[1400px] mx-auto space-y-5"
      data-testid="pilha-detalhe"
      data-pilha-id={pilha.id}
      data-pilha-status={pilha.status}
    >
      {/* Breadcrumb */}
      <BackLink href="/rap" label="Voltar para pilhas" />

      {/* Header */}
      <header
        className="flex items-center gap-3 flex-wrap"
        data-testid="pilha-detalhe-header"
      >
        <h1 className="font-display text-app-h1 text-forest-ink">
          {pilha.nome}
        </h1>
        {!pilha.cancelado_em && (
          <StatusBadge
            status={PILHA_STATUS_TO_BADGE[pilha.status]}
            label={PILHA_STATUS_LABEL[pilha.status]}
          />
        )}
        {podeCancelar && (
          <div className="ml-auto">
            <CancelarRegistro
              tabela="estoque_pilha"
              id={pilha.id}
              rotulo="Cancelar pilha"
              titulo={`Cancelar a pilha ${pilha.nome}`}
              efeito="A pilha sai das listas e não recebe mais fresagem, transferência nem levantamento. Pilha com fresagem, transferência ou lote ligado não pode ser cancelada."
            />
          </div>
        )}
      </header>

      <AvisoCancelado registro={pilha} />

      {/* Métricas — grid 4 colunas */}
      <MetricasPilha pilha={pilha} />

      {/* Qualidade do RAP (T-106) */}
      <QualidadePilha pilha={pilha} />

      {/* Novo levantamento de volume — cubagem (T-113.B) */}
      {!pilha.cancelado_em && (
        <NovoLevantamentoPanel
          pilhaId={pilha.id}
          criarLevantamentoAction={criarLevantamentoAction}
          anexarFotoAction={anexarLevantamentoFotoAction}
        />
      )}

      {/* Grid principal: timeline + lotes */}
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <HistoricoLevantamentos
          levantamentos={levantamentos}
          criadoEm={pilha.criado_em}
        />
        <LotesReutilizaram lotes={lotes} podeVerLote={podeVerLote} />
      </div>

      {/* Fotos de campo (T-110) — anexo polimórfico, padrão FotosCampoPanel (T-66) */}
      {!pilha.cancelado_em && (
        <FotosCampoPanel
          entidadeId={pilha.id}
          fieldName="pilha_id"
          fotos={fotos}
          action={anexarFotoAction}
        />
      )}

      {/* Observação (se houver) — span completo */}
      {pilha.observacao && (
        <section
          className="bg-paper border border-subtle rounded-lg p-5"
          data-testid="pilha-detalhe-observacao"
          aria-label="Observação"
        >
          <h2 className="font-sans font-bold text-forest-ink text-sm mb-2">
            Observação
          </h2>
          <p className="text-app-body text-forest-ink whitespace-pre-wrap">
            {pilha.observacao}
          </p>
        </section>
      )}

      {/* Footer auditoria */}
      <footer
        className="text-app-label text-lichen"
        data-testid="pilha-detalhe-auditoria"
      >
        Cadastrado em {formatDate(pilha.criado_em)}
        {pilha.criado_por_nome ? ` por ${pilha.criado_por_nome}` : ""}
        {pilha.atualizado_em && pilha.atualizado_em !== pilha.criado_em
          ? ` · atualizado em ${formatDate(pilha.atualizado_em)}`
          : ""}
      </footer>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Sub-componentes (não exportados — internos a esta tela)
// ----------------------------------------------------------------------------

interface MetricasPilhaProps {
  pilha: PilhaDetail;
}

function MetricasPilha({ pilha }: MetricasPilhaProps) {
  const localizacao = [pilha.rodovia, pilha.km]
    .filter(Boolean)
    .join(" · ");

  return (
    <section
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      data-testid="pilha-detalhe-metricas"
      aria-label="Métricas"
    >
      {/* Localização */}
      <div
        className="bg-paper border border-subtle rounded-[10px] px-[18px] py-4"
        data-testid="pilha-metrica-localizacao"
      >
        <div className="font-sans font-semibold text-lichen text-[13px] mb-2">
          Localização
        </div>
        <div className="font-sans font-bold text-forest-ink text-[15px] leading-[1.3]">
          {pilha.rodovia ?? "—"}
        </div>
        {pilha.km && (
          <div className="font-sans text-lichen text-xs mt-0.5">
            {pilha.km}
          </div>
        )}
        {pilha.municipio && (
          <div className="font-sans text-lichen text-xs mt-0.5">
            {pilha.municipio}
          </div>
        )}
        {pilha.usina_nome && (
          <div className="font-sans text-lichen text-xs mt-0.5">
            Baia da usina: <span className="text-forest-ink font-semibold">{pilha.usina_nome}</span>
          </div>
        )}
      </div>

      {/* Volume estimado */}
      <div
        className="bg-paper border border-subtle rounded-[10px] px-[18px] py-4"
        data-testid="pilha-metrica-volume"
      >
        <div className="font-sans font-semibold text-lichen text-[13px] mb-2">
          Volume estimado
        </div>
        <div className="font-sans font-bold text-forest-ink text-xl leading-none">
          {pilha.volume_m3 !== null ? formatNumber(pilha.volume_m3) : "—"}
          {pilha.volume_m3 !== null && (
            <span className="font-sans font-normal text-[13px] text-lichen ml-1">
              m³
            </span>
          )}
        </div>
      </div>

      {/* Massa (CalcPopover) */}
      <div
        className="bg-paper border border-subtle rounded-[10px] px-[18px] py-4"
        data-testid="pilha-metrica-massa"
      >
        <div className="font-sans font-semibold text-lichen text-[13px] mb-2">
          Massa (vol.↔massa)
        </div>
        <div className="font-sans font-bold text-forest-ink text-xl leading-none">
          {pilha.massa_t !== null ? (
            <CalcPopover
              value={`${formatNumber(pilha.massa_t)} t`}
              formula="Massa = Volume × Densidade"
              vars={[
                {
                  label: "Volume",
                  value:
                    pilha.volume_m3 !== null
                      ? `${formatNumber(pilha.volume_m3)} m³`
                      : "—",
                },
                {
                  label: "Densidade",
                  value:
                    pilha.densidade !== null
                      ? `${formatDecimal(pilha.densidade, 3)} t/m³${pilha.densidade_origem ? ` (${ORIGEM_DENSIDADE_PILHA_LABEL[pilha.densidade_origem]})` : ""}`
                      : "—",
                },
              ]}
            />
          ) : (
            "—"
          )}
        </div>
        {pilha.densidade_origem === "literatura" && (
          <div className="font-sans text-lichen text-xs mt-1">
            Estimada pela densidade da literatura.{" "}
            <Link href="/densidades" className="text-forest-ink underline">Informar a da obra</Link>
          </div>
        )}
      </div>

      {/* Contaminação (TipBasic) */}
      <div
        className="bg-paper border border-subtle rounded-[10px] px-[18px] py-4"
        data-testid="pilha-metrica-contaminacao"
      >
        <TipBasic label="Contaminação" text={CONTAMINACAO_TIP} />
        <div className="font-sans font-bold text-forest-ink text-xl leading-none mt-2">
          {pilha.contaminacao
            ? (CONTAMINACAO_LABEL[pilha.contaminacao] ?? pilha.contaminacao)
            : "Sem levantamento"}
        </div>
      </div>
    </section>
  );
}

/**
 * Qualidade do RAP (T-106) — medida no cadastro da pilha, não no
 * levantamento. Renderiza sempre, com "—" nos campos não medidos: a ausência
 * de medição é informação operacional (e é o que o KPI de cobertura da /rap
 * está contando), não motivo pra esconder a seção.
 */
function QualidadePilha({ pilha }: { pilha: PilhaDetail }) {
  const campos: {
    key: string;
    label: string;
    valor: number | null;
    unidade: string;
  }[] = [
    {
      key: "teor-cap-residual",
      label: "Teor de CAP residual",
      valor: pilha.teor_cap_residual_percent,
      unidade: "%",
    },
    { key: "umidade", label: "Umidade", valor: pilha.umidade_percent, unidade: "%" },
    { key: "finos", label: "Finos", valor: pilha.finos_percent, unidade: "%" },
  ];

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="pilha-detalhe-qualidade"
      aria-label="Qualidade do RAP"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-3">
        Qualidade do RAP
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {campos.map((c) => (
          <div key={c.key} data-testid={`pilha-qualidade-${c.key}`}>
            <div className="font-sans font-semibold text-lichen text-[13px] mb-1.5">
              {c.label}
            </div>
            <div className="font-sans font-bold text-forest-ink text-xl leading-none">
              {c.valor !== null ? (
                <>
                  {formatNumber(c.valor)}
                  <span className="font-sans font-normal text-[13px] text-lichen ml-1">
                    {c.unidade}
                  </span>
                </>
              ) : (
                "—"
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

interface HistoricoLevantamentosProps {
  levantamentos: LevantamentoHistorico[];
  criadoEm: string;
}

function HistoricoLevantamentos({
  levantamentos,
  criadoEm,
}: HistoricoLevantamentosProps) {
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="pilha-detalhe-historico"
      aria-label="Histórico de levantamentos"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
        Histórico de levantamentos
      </h2>

      <div className="flex flex-col gap-3.5">
        {levantamentos.map((lev, i) => (
          <div key={lev.id} className="flex gap-2.5">
            <span
              aria-hidden="true"
              className={clsx(
                "w-2 h-2 rounded-full mt-[5px] flex-none",
                i === 0 ? "bg-forest-ink" : "bg-lichen"
              )}
            />
            <div>
              <div className="font-sans font-semibold text-forest-ink text-app-body">
                Levantamento de estoque
              </div>
              <div className="font-sans text-lichen text-app-label mt-0.5">
                {formatDate(lev.data)} · Volume {formatNumber(lev.volume_m3)} m³
                {lev.densidade !== null && ` · Densidade ${formatDecimal(lev.densidade, 3)} t/m³`}
                {lev.contaminacao &&
                  ` · Contaminação ${CONTAMINACAO_LABEL[lev.contaminacao] ?? lev.contaminacao}`}
              </div>
            </div>
          </div>
        ))}

        {/* Item final — "Pilha cadastrada" (sempre presente) */}
        <div
          className="flex gap-2.5"
          data-testid="pilha-historico-cadastrada"
        >
          <span
            aria-hidden="true"
            className="w-2 h-2 rounded-full mt-[5px] flex-none bg-lichen"
          />
          <div>
            <div className="font-sans font-semibold text-forest-ink text-app-body">
              Pilha cadastrada
            </div>
            <div className="font-sans text-lichen text-app-label mt-0.5">
              {formatDate(criadoEm)}
            </div>
          </div>
        </div>
      </div>

      {levantamentos.length === 0 && (
        <p
          className="mt-3 text-app-label text-lichen"
          data-testid="pilha-historico-empty"
        >
          Nenhum levantamento registrado ainda.
        </p>
      )}
    </section>
  );
}

interface LotesReutilizaramProps {
  lotes: LoteReutilizouRap[];
  podeVerLote: boolean;
}

function LotesReutilizaram({ lotes, podeVerLote }: LotesReutilizaramProps) {
  const Linha: ElementType = podeVerLote ? Link : "div";
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="pilha-detalhe-lotes"
      aria-label="Lotes que reutilizaram este RAP"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm">
        Lotes que reutilizaram este RAP
      </h2>
      <p className="font-sans text-lichen text-app-body mt-1 mb-3.5">
        Vínculo com a usinagem
      </p>

      {lotes.length === 0 ? (
        <div
          className="py-5 px-5 text-center bg-parchment rounded-lg"
          data-testid="pilha-lotes-empty"
        >
          <div className="font-sans font-semibold text-lichen text-app-body">
            Nenhum lote reutilizou este RAP ainda
          </div>
        </div>
      ) : (
        <ul
          className="flex flex-col gap-2"
          data-testid="pilha-lotes-list"
        >
          {lotes.map((lote) => (
            <li key={lote.id}>
              <Linha
                {...(podeVerLote ? { href: `/lotes/${lote.id}` } : {})}
                className={clsx(
                  "flex items-center justify-between gap-3 px-3.5 py-3",
                  "border border-subtle rounded-lg",
                  podeVerLote && "hover:border-accent-500 hover:bg-status-ok-bg transition-colors"
                )}
                data-testid={podeVerLote ? `pilha-lote-link-${lote.id}` : `pilha-lote-${lote.id}`}
                data-lote-id={lote.id}
                data-lote-status={lote.status}
              >
                <span className="flex items-center gap-2.5">
                  <span className="font-sans font-bold text-forest-ink text-app-body">
                    {lote.ticket}
                  </span>
                  {lote.data_usinagem && (
                    <span className="font-sans text-lichen text-app-label">
                      {formatDate(lote.data_usinagem)}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-2.5">
                  {lote.quantidade_usinada_t !== null && (
                    <span className="font-sans text-lichen text-app-label">
                      {formatNumber(lote.quantidade_usinada_t)} t
                    </span>
                  )}
                  <StatusBadge status={lote.status} />
                  {podeVerLote && <SetaIcon className="flex-none text-lichen" />}
                </span>
              </Linha>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ----------------------------------------------------------------------------
// Formatadores pt-BR (somente apresentação — não validar aqui)
// ----------------------------------------------------------------------------

/**
 * Formata número com 1 casa decimal (se < 100) ou inteiro arredondado.
 * Espelha `formatNumber` em `PilhaListagem.tsx` para consistência visual.
 */
function formatNumber(n: number): string {
  if (Math.abs(n) >= 100) return Math.round(n).toString();
  return n.toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}
