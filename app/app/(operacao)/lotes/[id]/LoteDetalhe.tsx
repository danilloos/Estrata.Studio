import { SetaIcon } from "@/components/icons/sinais";
import Link from "next/link";
import { DetailField } from "@/components/ui/DetailField";
import clsx from "clsx";
import { BackLink } from "@/components/ui/BackLink";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { QrCode } from "@/components/ui/QrCode";
import { formatDate, formatDecimalVariavel, formatPercentVariavel, formatTimestamp } from "@/lib/domain/format";
import type { DecisaoRegra } from "@/lib/domain/types";
import type { EnsaioFormValues } from "@/lib/ensaio/schema";
import type {
  LoteAplicacaoVinculada,
  LoteDetalhe as LoteDetalheData,
} from "@/lib/lote/schema";
import { LoteStatusActions } from "./LoteStatusActions";
import { InlineEnsaioForm } from "./InlineEnsaioForm";
import { MediaLote, type MediaLoteBloco } from "./MediaLote";
import { SituacaoLaboratorio } from "./SituacaoLaboratorio";
import type { SituacaoLaboratorio as SituacaoLaboratorioLote } from "@/lib/domain/usinagem/media_lote";
import { NovaFichaDoLote } from "./NovaFichaDoLote";
import { APP_URL } from "@/lib/app-url";
import { LOTE_CICLO_LABEL } from "@/lib/lote/status";
import type { MassaDoLote } from "@/lib/lote/escopo";

/**
 * LoteDetalhe (T-16 + T-16.x + T-17) — Detalhe do Lote de Usinagem (Tela 7 do Design System).
 *
 * Server Component (sem "use client"): interatividade limitada a `<Link>`s
 * (breadcrumb, NF-e de origem) e `<form action={...}>` (server action em
 * LoteStatusActions — progressive enhancement nativa do Next 14, funciona
 * sem JS). O único componente cliente indireto é `<CalcPopover>` (importado
 * por LoteStatusActions para exibir a memória de cálculo do motor T-14).
 *
 * Layout: tela de detalhe do lote (ver `DESIGN.md`).
 *
 * Estrutura:
 *   - Breadcrumb ‹ Lotes
 *   - Header: ticket + StatusBadge + QR real (T-17, canto direito)
 *   - Grid 1.1fr 1fr:
 *     - Esquerda: "Dados da usinagem" (todos os campos, "—" para vazios).
 *     - Direita: "Trilha de rastreabilidade" (upstream NF-e + downstream
 *       aplicações — esta última sempre empty state até T-18).
 *   - **Status do lote** (T-16.x): bloco com sugestão do motor T-14 +
 *     botões de transição `<form action={updateLoteStatusAction}>`.
 *   - Observação (se houver) em seção separada, span completo.
 *
 * `sugestaoMotor` é computada no `page.tsx` (server-side, motor puro TS) e
 * passada como prop — `null` quando `teor_ligante_aferido` é null (lote
 * rascunho sem aferição, motor não tem insumo para decidir).
 *
 * `nfe_id=null` é tratado graciosamente (lote rascunho sem NF vinculada):
 * mostra empty state "Lote sem NF-e vinculada" no bloco upstream.
 *
 * QR real (T-17): `<QrCode>` do `components/ui/QrCode.tsx` wrapper de
 * `QRCodeSVG`. Codifica URL absoluta `${NEXT_PUBLIC_APP_URL}/lotes/{id}`
 * — scan via PWA no campo abre o lote no browser. Cores preto-em-branco
 * fixas (contraste máximo para scanners de baixa qualidade).
 */
export interface LoteDetalheProps {
  lote: LoteDetalheData;
  aplicacoes: LoteAplicacaoVinculada[];
  sugestaoMotor: DecisaoRegra | null;
  /** T-105: segunda sugestão independente (faixa de temperatura de usinagem). */
  sugestaoTemperatura?: DecisaoRegra | null;
  /** T-227 S4: critério pela média das fichas do lote (teor e espessura). */
  mediasLote?: MediaLoteBloco[];
  /** T-227 S4.4: mostra "Abrir NC" no selo reprovado (mesma função da action). */
  podeAbrirNc?: boolean;
  /** Pode criar ficha (mesma função do cadastro de ficha: `podeEscrever`). */
  podeCriarFicha?: boolean;
  /** T-227 S4.6: a leitura das fichas da média falhou. */
  mediaLeituraFalhou?: boolean;
  /** Quem não vê relatórios (fiscal da usina): só a situação do laboratório, no lugar da média. */
  situacaoLaboratorio?: SituacaoLaboratorioLote;
  /** Quem não vê relatórios: o cartão de fator de pagamento (que vem de ensaios) não é renderizado. */
  ocultarFp?: boolean;
  /** Quem não abre a nota fiscal (fiscal da usina): lê só o número, sem link. */
  semAcessoNota?: boolean;
  /** Massa do lote na obra ativa; `null` quando a leitura falhou. */
  massa?: MassaDoLote | null;
  /**
   * T-16.y — quando definido (deep-link `?action=addEnsaio&familia&etapa&tipo`
   * validado server-side), renderiza o `<InlineEnsaioForm>` entre o bloco de
   * status e a observação. `undefined` omite o bloco — comportamento default.
   */
  ensaioInitialValues?: Partial<EnsaioFormValues>;
}

export function LoteDetalhe({
  lote,
  aplicacoes,
  sugestaoMotor,
  sugestaoTemperatura = null,
  mediasLote = [],
  podeAbrirNc = false,
  podeCriarFicha = false,
  mediaLeituraFalhou = false,
  situacaoLaboratorio,
  ocultarFp = false,
  semAcessoNota = false,
  massa = null,
  ensaioInitialValues,
}: LoteDetalheProps) {
  return (
    <div
      className="p-6 max-w-[1400px] mx-auto space-y-5"
      data-testid="lote-detalhe"
      data-lote-id={lote.id}
      data-lote-status={lote.status}
    >
      {/* Breadcrumb */}
      <BackLink href="/lotes" label="Lotes" />

      {/* Header com ticket + status + QR real (T-17) */}
      <header
        className="flex items-start justify-between gap-4 flex-wrap"
        data-testid="lote-detalhe-header"
      >
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="font-display text-app-h1 text-forest-ink">
            Lote {lote.codigo ?? lote.ticket}
          </h1>
          <StatusBadge status={lote.status} />
          {lote.ciclo && (
            // T-250 fatia 3: aberto/fechado do lote da usina, separado do status de qualidade.
            <span
              data-testid="lote-ciclo"
              className={clsx(
                "rounded-full border px-2 text-app-label",
                lote.ciclo === "fechado" ? "border-subtle text-lichen" : "border-status-ok-dot text-forest-ink"
              )}
            >
              {LOTE_CICLO_LABEL[lote.ciclo]}
            </span>
          )}
        </div>
        <QrCode
          value={`${APP_URL}/lotes/${lote.id}`}
          label={lote.ticket}
          size={120}
          ariaLabel={`QR Code do lote ${lote.ticket}`}
          className="shadow-xs"
        />
      </header>

      {/* Grid principal: dados + rastreabilidade */}
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <DadosUsinagem lote={lote} massa={massa} />
        <Rastreabilidade lote={lote} aplicacoes={aplicacoes} semAcessoNota={semAcessoNota} />
      </div>

      {/* T-16.x — Ações de status (motor T-14 + transições permitidas) */}
      <LoteStatusActions
        lote={lote}
        sugestaoMotor={sugestaoMotor}
        sugestaoTemperatura={sugestaoTemperatura}
      />

      {/* T-227 S4.8 — botões que criam ficha FE20/FE22 já ligada a este lote (só quem pode escrever) */}
      {podeCriarFicha && <NovaFichaDoLote loteId={lote.id} />}

      {/* T-227 S4 — Média do lote (teor e espessura) */}
      {mediasLote.length > 0 && <MediaLote blocos={mediasLote} loteId={lote.id} podeAbrirNc={podeAbrirNc} leituraFalhou={mediaLeituraFalhou} />}
      {situacaoLaboratorio && <SituacaoLaboratorio situacao={situacaoLaboratorio} />}

      {/* T-32 — Fator de Pagamento (FP) calculado */}
      {!ocultarFp && <CardFatorPagamento lote={lote} />}

      {/* T-16.y — Form inline de ensaio (deep-link addEnsaio das pendências) */}
      {ensaioInitialValues && (
        <InlineEnsaioForm
          initialValues={ensaioInitialValues}
          loteId={lote.id}
          loteTicket={lote.ticket}
        />
      )}

      {/* Observação (se houver) — fora do grid para span completo */}
      {lote.observacao && (
        <section
          className="bg-paper border border-subtle rounded-lg p-5"
          data-testid="lote-detalhe-observacao"
          aria-label="Observação"
        >
          <h2 className="font-sans font-bold text-forest-ink text-sm mb-2">
            Observação
          </h2>
          <p className="text-app-body text-forest-ink whitespace-pre-wrap">
            {lote.observacao}
          </p>
        </section>
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------
// Sub-componentes (não exportados — internos a esta tela)
// ----------------------------------------------------------------------------

interface DadosUsinagemProps {
  lote: LoteDetalheData;
  massa: MassaDoLote | null;
}

function DadosUsinagem({ lote, massa }: DadosUsinagemProps) {
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="lote-detalhe-dados"
      aria-label="Dados da usinagem"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
        Dados da usinagem
      </h2>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
        <DetailField
          label="Ticket"
          value={lote.ticket}
          data-testid="lote-field-ticket"
        />
        <DetailField
          label="Data de usinagem"
          value={formatDate(lote.data_usinagem)}
          data-testid="lote-field-data-usinagem"
        />
        <DetailField
          label="Dosagem"
          value={`${lote.dosagem_numero} · ${lote.tipo_ligante} (${formatPercentVariavel(
            lote.teor_ligante_alvo
          )})`}
          data-testid="lote-field-dosagem"
        />
        <DetailField
          label="Produzida (t)"
          value={formatDecimalVariavel(lote.quantidade_usinada_t)}
          data-testid="lote-field-quantidade"
        />
        <DetailField
          label="Aplicada (t)"
          value={massa ? formatDecimalVariavel(massa.aplicada) : null}
          sub="Nesta obra"
          data-testid="lote-field-aplicada"
        />
        <DetailField
          label="Devolvida da pista (t)"
          value={massa ? formatDecimalVariavel(massa.devolvida) : null}
          data-testid="lote-field-devolvida"
        />
        <DetailField
          label="Usina"
          value={lote.usina}
          data-testid="lote-field-usina"
        />
        <DetailField
          label="Teor de ligante aferido"
          value={
            lote.teor_ligante_aferido !== null
              ? formatPercentVariavel(lote.teor_ligante_aferido)
              : null
          }
          sub={`Alvo: ${formatPercentVariavel(lote.teor_ligante_alvo)}`}
          data-testid="lote-field-teor-ligante"
        />
        <DetailField
          label="% RAP aferido"
          value={
            lote.teor_rap_aferido !== null
              ? formatPercentVariavel(lote.teor_rap_aferido)
              : null
          }
          data-testid="lote-field-teor-rap"
        />
        <DetailField
          label="Temperatura (mistura / ambiente)"
          value={
            lote.temperatura_mistura !== null ||
            lote.temperatura_ambiente !== null
              ? `${lote.temperatura_mistura !== null ? formatTemp(lote.temperatura_mistura) : "—"} / ${
                  lote.temperatura_ambiente !== null
                    ? formatTemp(lote.temperatura_ambiente)
                    : "—"
                }`
              : null
          }
          data-testid="lote-field-temperatura"
        />
        <DetailField
          label="Umidade"
          value={
            lote.umidade_percent !== null
              ? formatPercentVariavel(lote.umidade_percent)
              : null
          }
          data-testid="lote-field-umidade"
        />
        <DetailField
          label="Linha de usinagem"
          value={lote.linha_usinagem}
          data-testid="lote-field-linha-usinagem"
        />
        <DetailField
          label="Placa do caminhão"
          value={lote.placa_caminhao}
          data-testid="lote-field-placa"
        />
        <DetailField
          label="Rodovia"
          value={lote.rodovia}
          data-testid="lote-field-rodovia"
        />
        <DetailField label="KM" value={lote.km} data-testid="lote-field-km" />
      </dl>

      <p className="mt-5 text-app-label text-lichen">
        Cadastrado em {formatTimestamp(lote.criado_em)}
        {lote.atualizado_em && lote.atualizado_em !== lote.criado_em
          ? ` · atualizado em ${formatTimestamp(lote.atualizado_em)}`
          : ""}
      </p>
    </section>
  );
}

interface RastreabilidadeProps {
  lote: LoteDetalheData;
  aplicacoes: LoteAplicacaoVinculada[];
  semAcessoNota: boolean;
}

function Rastreabilidade({ lote, aplicacoes, semAcessoNota }: RastreabilidadeProps) {
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="lote-detalhe-rastreabilidade"
      aria-label="Trilha de rastreabilidade"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm">
        Trilha de rastreabilidade
      </h2>
      <p className="text-app-body text-lichen mt-1 mb-4">
        Cadeia: NF-e de origem → este lote → aplicações em pista
      </p>

      {/* Upstream — NF-e de origem do ligante */}
      <div className="mb-4">
        <h3 className="font-sans font-semibold text-forest-ink text-[13px] mb-2">
          Origem (NF-e)
        </h3>
        {lote.nfe_id && semAcessoNota ? (
          <p className="px-3.5 py-3 border border-subtle rounded-lg font-sans font-semibold text-forest-ink text-app-body">
            {lote.nfe_numero ? `NF-e ${lote.nfe_numero}` : "NF-e vinculada"}
          </p>
        ) : lote.nfe_id && lote.nfe_numero ? (
          <Link
            href={`/nfe/${lote.nfe_id}`}
            className={clsx(
              "flex items-center justify-between gap-3 px-3.5 py-3",
              "border border-subtle rounded-lg",
              "hover:border-accent-500 hover:bg-status-ok-bg",
              "transition-colors"
            )}
            data-testid="lote-detalhe-nfe-link"
            data-nfe-id={lote.nfe_id}
          >
            <span className="font-sans font-semibold text-forest-ink text-app-body">
              NF-e {lote.nfe_numero}
            </span>
            <SetaIcon className="flex-none text-lichen" />
          </Link>
        ) : (
          <div
            className="py-5 px-4 text-center bg-parchment rounded-lg"
            data-testid="lote-detalhe-nfe-empty"
          >
            <div className="font-sans font-semibold text-forest-ink text-sm mb-1">
              Lote sem NF-e vinculada
            </div>
            <div className="text-app-label text-lichen">
              Rascunho ou entrada manual sem nota fiscal de origem.
            </div>
          </div>
        )}
      </div>

      {/* T-21 — Reuso RAP (pilha de fresado) */}
      <div className="mb-4">
        <h3 className="font-sans font-semibold text-forest-ink text-[13px] mb-2">
          Reuso RAP (pilha)
        </h3>
        {lote.pilha_id && lote.pilha_nome ? (
          <Link
            href={`/rap/${lote.pilha_id}`}
            className={clsx(
              "flex items-center justify-between gap-3 px-3.5 py-3",
              "border border-subtle rounded-lg",
              "hover:border-accent-500 hover:bg-status-ok-bg",
              "transition-colors"
            )}
            data-testid="lote-detalhe-pilha-link"
            data-pilha-id={lote.pilha_id}
          >
            <span className="font-sans font-semibold text-forest-ink text-app-body">
              {lote.pilha_nome}
            </span>
            <SetaIcon className="flex-none text-lichen" />
          </Link>
        ) : (
          <div
            className="py-5 px-4 text-center bg-parchment rounded-lg"
            data-testid="lote-detalhe-pilha-empty"
          >
            <div className="font-sans font-semibold text-forest-ink text-sm mb-1">
              Lote sem pilha de RAP vinculada
            </div>
            <div className="text-app-label text-lichen">
              Lote produzido apenas com agregados virgens — sem fresado reutilizado.
            </div>
          </div>
        )}
      </div>

      {/* Downstream — aplicações CBUQ (placeholder T-16 → T-18) */}
      <div>
        <h3 className="font-sans font-semibold text-forest-ink text-[13px] mb-2">
          Destino (aplicações)
        </h3>
        {aplicacoes.length === 0 ? (
          <div
            className="py-5 px-4 text-center bg-parchment rounded-lg"
            data-testid="lote-detalhe-aplicacoes-empty"
          >
            <div className="font-sans font-semibold text-forest-ink text-sm mb-1">
              Nenhuma aplicação registrada
            </div>
            <div className="text-app-label text-lichen">
              As cargas deste lote aplicadas na pista aparecem aqui.
            </div>
          </div>
        ) : (
          <ul
            className="flex flex-col gap-2"
            data-testid="lote-detalhe-aplicacoes-list"
          >
            {aplicacoes.map((a) => (
              <li key={a.id}>
                <span
                  className="flex items-center justify-between gap-3 px-3.5 py-3 border border-subtle rounded-lg"
                  data-aplicacao-id={a.id}
                  data-aplicacao-status={a.status}
                >
                  <span className="font-sans font-semibold text-forest-ink text-app-body">
                    {a.ticket}
                    <span
                      className="block font-normal text-app-label text-lichen"
                      data-testid="lote-detalhe-aplicacao-toneladas"
                    >
                      {a.quantidade_aplicada_t.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} t neste lote
                      {a.outros_lotes > 0
                        ? ` · a aplicação tem mais ${a.outros_lotes} ${a.outros_lotes === 1 ? "lote" : "lotes"}`
                        : ""}
                    </span>
                  </span>
                  <StatusBadge status={a.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------
// Formatadores pt-BR (somente apresentação — não validar aqui)
// ----------------------------------------------------------------------------



function formatTemp(c: number): string {
  return c.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
}

// ----------------------------------------------------------------------------
// T-32 — Card Fator de Pagamento (FP)
// ----------------------------------------------------------------------------

/**
 * Card que exibe o Fator de Pagamento calculado do lote (T-32).
 *
 * Server Component — mostra dados de `lote.fp_*` (persistidos por
 * `updateLoteFP`). O FP é recalculado automaticamente quando ensaios
 * vinculados ao lote são salvos (`recalcularFpLote` em `ensaios/actions.ts`).
 * A liberação do lote permanece manual (gate separado).
 *
 * Quando `fp_calculado` é null (sem ensaios suficientes), mostra empty state
 * com explicação dos parâmetros necessários.
 */
function CardFatorPagamento({ lote }: { lote: LoteDetalheData }) {
  const fp = lote.fp_calculado;
  const status = lote.fp_status;
  const limitante = lote.fp_parametro_limitante;
  const cenario = lote.cenario_contratual;

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="lote-detalhe-fp"
      aria-label="Fator de Pagamento"
    >
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-sans font-bold text-forest-ink text-sm">
          Fator de Pagamento (FP)
        </h2>
        <span className="text-app-label text-lichen font-mono">
          {cenario === "usinagem_aplicacao"
            ? "Usinagem + Aplicação"
            : cenario === "so_usinagem"
            ? "Só usinagem"
            : "Só aplicação"}
        </span>
      </div>

      {fp === null ? (
        <div
          className="py-4 px-3 text-center bg-parchment rounded-lg"
          data-testid="lote-detalhe-fp-empty"
        >
          <div className="font-sans font-semibold text-forest-ink text-sm mb-1">
            FP não calculado
          </div>
          <div className="text-app-label text-lichen">
            Vincule ensaios de teor de ligante, granulometria e grau de
            compactação ao lote para habilitar o cálculo do FP.
          </div>
        </div>
      ) : (
        <div
          className="flex items-center gap-4"
          data-testid="lote-detalhe-fp-valor"
        >
          <div>
            <p className="text-app-label text-lichen">
              FP calculado
            </p>
            <p className="font-sans font-bold text-forest-ink text-2xl font-mono">
              {fp.toFixed(3).replace(".", ",")}
            </p>
          </div>
          {status && (
            <StatusBadge
              status={
                status === "aprovado"
                  ? "aprovado"
                  : status === "aprovado_com_restricao"
                  ? "atencao"
                  : "reprovado"
              }
            />
          )}
          {limitante && (
            <div className="ml-auto text-right">
              <p className="text-app-label text-lichen">
                Limitante
              </p>
              <p className="font-sans font-semibold text-forest-ink text-app-body">
                {limitante}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
