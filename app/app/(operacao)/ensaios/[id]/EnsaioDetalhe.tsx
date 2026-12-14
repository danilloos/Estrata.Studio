import Link from "next/link";
import { DetailField } from "@/components/ui/DetailField";
import clsx from "clsx";
import { BackLink } from "@/components/ui/BackLink";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CalcPopover } from "@/components/ui/CalcPopover";
import { formatDate, formatTimestamp } from "@/lib/domain/format";
import {
  ENSAIO_ETAPA_LABEL,
  ENSAIO_FAMILIA_LABEL,
  ENSAIO_PARECER_LABEL,
  ENSAIO_REF_TIPO_LABEL,
  type EnsaioRefTipo,
} from "@/lib/ensaio/status";
import { toBadgeStatus, type EnsaioDetalhe as EnsaioDetalheData } from "@/lib/ensaio/schema";
import {
  avaliaEnsaio,
  getRegraNumericaPorParametro,
} from "@/lib/domain/regras/lab_R11_R44";

/**
 * EnsaioDetalhe (T-27) — Detalhe do Ensaio.
 *
 * Server Component (sem "use client"): a única interatividade é `<Link>`
 * (breadcrumb, referência `lote`). Quando o ensaio referencia lote,
 * exibe link para `/lotes/[ref_id]`; demais ref_tipos (rodovia_km,
 * projeto_dosagem, ficha) são exibidos textualmente porque as rotas
 * detalhe dessas entidades ainda não existem (T-futuro).
 *
 * Visual: layout canônico de detalhe (espelha T-16 LoteDetalhe e T-20
 * PilhaDetalhe). Design System não tem `.dc.html` dedicado para
 * "Ensaios-Detalhe" — apenas `data-screen-label="Ensaios"` (listagem).
 * A consistência visual entre as 5 telas de detalhe (NF-e, Lote, Pilha,
 * Ensaio, período de medição) é preservada pelo reuso do template.
 *
 * Estrutura:
 *   - Breadcrumb ‹ Ensaios
 *   - Header: tipo do ensaio (h1) + StatusBadge do parecer
 *   - Grid 1.1fr 1fr:
 *     - Esquerda: "Dados do ensaio" (familia, etapa, tipo, norma,
 *       resultado valor+unidade, parecer, responsável, laboratório,
 *       data — "—" para vazios).
 *     - Direita: "Referência" (polimórfica por ref_tipo; somente `lote`
 *       é navegável hoje — link para `/lotes/[ref_id]`).
 *   - Footer: auditoria (Cadastrado em ... · atualizado em ... quando ≠).
 *
 * `parecer === null` (sem parecer) é tratado com StatusBadge
 * `status="rascunho"` e `label="Sem parecer"` — o "rascunho" do
 * StatusBadge compartilha o tom neutral com "Sem parecer" (visual
 * não conflita com o domínio do ensaio).
 *
 * `resultado_valor` pode ser number (maioria: teor, densidade,
 * estabilidade) ou string (categóricos: "pass/fail",
 * "conforme/nao_conforme"). Number formatado com `toLocaleString`
 * pt-BR + unidade; string exibida as-is.
 */
export interface EnsaioDetalheProps {
  ensaio: EnsaioDetalheData;
  /** T-193: destino resolvido no servidor para ref_tipo=sondagem_camada (furo da camada). */
  refLink?: { rotulo: string; href: string } | null;
}

export function EnsaioDetalhe({ ensaio, refLink = null }: EnsaioDetalheProps) {
  const badgeStatus = toBadgeStatus(ensaio.parecer);
  const badgeLabel =
    ensaio.parecer === null ? "Sem parecer" : ENSAIO_PARECER_LABEL[ensaio.parecer];

  return (
    <div
      className="p-6 max-w-[1400px] mx-auto space-y-5"
      data-testid="ensaio-detalhe"
      data-ensaio-id={ensaio.id}
      data-ensaio-parecer={ensaio.parecer ?? "sem-parecer"}
    >
      {/* Breadcrumb */}
      <BackLink href="/ensaios" label="Ensaios" />

      {/* Header com tipo + StatusBadge */}
      <header
        className="flex items-start justify-between gap-4 flex-wrap"
        data-testid="ensaio-detalhe-header"
      >
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="font-sans font-bold text-forest-ink text-2xl">
            {ensaio.tipo}
          </h1>
          <StatusBadge status={badgeStatus} label={badgeLabel} />
        </div>
      </header>

      {/* Grid principal: dados + referência */}
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <DadosEnsaio ensaio={ensaio} />
        <Referencia ensaio={ensaio} refLink={refLink} />
      </div>

      {/* Auditoria */}
      <p
        className="text-app-label text-lichen"
        data-testid="ensaio-detalhe-auditoria"
      >
        Cadastrado em {formatTimestamp(ensaio.criado_em)}
        {ensaio.criado_por_nome ? ` por ${ensaio.criado_por_nome}` : ""}
        {ensaio.atualizado_em && ensaio.atualizado_em !== ensaio.criado_em
          ? ` · atualizado em ${formatTimestamp(ensaio.atualizado_em)}`
          : ""}
      </p>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Sub-componentes (não exportados — internos a esta tela)
// ----------------------------------------------------------------------------

interface DadosEnsaioProps {
  ensaio: EnsaioDetalheData;
}

function DadosEnsaio({ ensaio }: DadosEnsaioProps) {
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="ensaio-detalhe-dados"
      aria-label="Dados do ensaio"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
        Dados do ensaio
      </h2>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
        <DetailField
          label="Família"
          value={ENSAIO_FAMILIA_LABEL[ensaio.familia]}
          data-testid="ensaio-field-familia"
        />
        <DetailField
          label="Etapa"
          value={ENSAIO_ETAPA_LABEL[ensaio.etapa]}
          data-testid="ensaio-field-etapa"
        />
        <DetailField
          label="Tipo de ensaio"
          value={ensaio.tipo}
          data-testid="ensaio-field-tipo"
        />
        <DetailField
          label="Norma"
          value={ensaio.norma}
          data-testid="ensaio-field-norma"
        />
        <ResultadoField ensaio={ensaio} />
        <DetailField
          label="Parecer"
          value={ensaio.parecer ? ENSAIO_PARECER_LABEL[ensaio.parecer] : null}
          data-testid="ensaio-field-parecer"
        />
        <DetailField
          label="Responsável"
          value={ensaio.responsavel}
          data-testid="ensaio-field-responsavel"
        />
        <DetailField
          label="Laboratório"
          value={ensaio.laboratorio}
          data-testid="ensaio-field-laboratorio"
        />
        <DetailField
          label="Data do ensaio"
          value={formatDate(ensaio.data)}
          data-testid="ensaio-field-data"
        />
      </dl>
    </section>
  );
}

/**
 * Campo "Resultado" — quando `ensaio.tipo` casa com o `parametro` de uma
 * regra R11-R44 numérica (min/max/faixa) aplicável à (familia, etapa) do
 * ensaio, substitui o texto plano por `<CalcPopover>` (memória de
 * cálculo + badge de norma) e um `StatusBadge` de conformidade (T-31).
 * Regras `booleano`/`tolerancia` e ensaios sem `tipo` casando com o
 * catálogo caem no fallback textual (mesmo comportamento de antes) —
 * "sem validação automática" documentado no roteiro T-31.
 */
function ResultadoField({ ensaio }: { ensaio: EnsaioDetalheData }) {
  const regra =
    typeof ensaio.resultado_valor === "number"
      ? getRegraNumericaPorParametro(ensaio.tipo)
      : undefined;
  const aplicavel =
    regra?.aplicaA.some(
      (a) => a.familia === ensaio.familia && a.etapa === ensaio.etapa
    ) ?? false;

  if (regra && aplicavel && typeof ensaio.resultado_valor === "number") {
    const resultado = avaliaEnsaio(ensaio.resultado_valor, regra);
    return (
      <div data-testid="ensaio-field-resultado">
        <dt className="font-sans font-semibold text-lichen text-[10.5px] uppercase tracking-[0.04em] mb-1.5">
          Resultado
        </dt>
        <dd className="font-sans font-semibold text-forest-ink text-app-body flex items-center gap-2 flex-wrap">
          {resultado.calculo && <CalcPopover {...resultado.calculo} />}
          <StatusBadge
            status={resultado.aprovado ? "conforme" : "nao-conforme"}
            label={resultado.aprovado ? "Conforme" : "Não conforme"}
          />
        </dd>
      </div>
    );
  }

  return (
    <DetailField
      label="Resultado"
      value={formatResultado(ensaio.resultado_valor, ensaio.resultado_unidade)}
      data-testid="ensaio-field-resultado"
    />
  );
}

interface ReferenciaProps {
  ensaio: EnsaioDetalheData;
  refLink: { rotulo: string; href: string } | null;
}

function Referencia({ ensaio, refLink }: ReferenciaProps) {
  const refLabelTipo = ENSAIO_REF_TIPO_LABEL[ensaio.ref_tipo];

  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="ensaio-detalhe-referencia"
      aria-label="Referência"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm">Referência</h2>
      <p className="text-app-body text-lichen mt-1 mb-4">
        Entidade/locação amarrada a este ensaio ({refLabelTipo})
      </p>

      <ReferenciaBody ensaio={ensaio} refLink={refLink} />

      {/* metadata do jsonb resultado, se houver */}
      {ensaio.resultado_metadata &&
        Object.keys(ensaio.resultado_metadata).length > 0 && (
          <div className="mt-5 pt-4 border-t border-subtle">
            <h3 className="font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-2">
              Memória de cálculo
            </h3>
            <pre
              className="text-app-label text-forest-ink font-mono whitespace-pre-wrap wrap-break-word bg-parchment rounded p-3"
              data-testid="ensaio-detalhe-resultado-metadata"
            >
              {JSON.stringify(ensaio.resultado_metadata, null, 2)}
            </pre>
          </div>
        )}
    </section>
  );
}

interface ReferenciaBodyProps {
  ensaio: EnsaioDetalheData;
  refLink: { rotulo: string; href: string } | null;
}

/**
 * Renderiza o conteúdo da seção "Referência" conforme `ref_tipo`:
 *   - `lote`           → `<Link>` para `/lotes/[ref_id]` (quando ref_id preenchido)
 *   - `projeto_dosagem`→ texto (sem rota detalhe hoje)
 *   - `rodovia_km`     → texto (ref_id é null por schema)
 *   - `ficha`          → texto (sem rota detalhe hoje — T-29+)
 *
 * Para `lote` com `ref_id=null` ou `ref_label=null` (edge case FK órfã
 * ou insert via SQL direto sem preencher ref_label), cai no empty state
 * — mesma filosofia do `nfe_id` órfã tratada em LoteDetalhe (T-16).
 */
function ReferenciaBody({ ensaio, refLink }: ReferenciaBodyProps) {
  const refTipo: EnsaioRefTipo = ensaio.ref_tipo;
  const display = ensaio.ref_label ?? null;

  // Único ref_tipo navegável hoje: lote.
  if (refTipo === "lote" && ensaio.ref_id && display) {
    return (
      <Link
        href={`/lotes/${ensaio.ref_id}`}
        className={clsx(
          "flex items-center justify-between gap-3 px-3.5 py-3",
          "border border-subtle rounded-lg",
          "hover:border-accent-500 hover:bg-status-ok-bg",
          "transition-colors"
        )}
        data-testid="ensaio-detalhe-lote-link"
        data-lote-id={ensaio.ref_id}
      >
        <span className="font-sans font-semibold text-forest-ink text-app-body">
          {display}
        </span>
        <span className="text-lichen font-bold">›</span>
      </Link>
    );
  }

  // T-193: camada de sondagem navega para o furo.
  if (refTipo === "sondagem_camada" && refLink) {
    return (
      <Link
        href={refLink.href}
        className={clsx(
          "flex items-center justify-between gap-3 px-3.5 py-3",
          "border border-subtle rounded-lg",
          "hover:border-accent-500 hover:bg-status-ok-bg",
          "transition-colors"
        )}
        data-testid="ensaio-detalhe-sondagem-link"
      >
        <span className="font-sans font-semibold text-forest-ink text-app-body">{refLink.rotulo}</span>
        <span className="text-lichen font-bold">›</span>
      </Link>
    );
  }

  // Textual para projeto_dosagem / rodovia_km / ficha / lote-sem-ref.
  if (display) {
    return (
      <div
        className="py-3 px-3.5 border border-subtle rounded-lg"
        data-testid="ensaio-detalhe-referencia-textual"
        data-ref-tipo={refTipo}
      >
        <div className="font-sans font-semibold text-forest-ink text-app-body">
          {display}
        </div>
        <div className="text-app-label text-lichen mt-0.5">
          {ENSAIO_REF_TIPO_LABEL[refTipo]}
        </div>
      </div>
    );
  }

  // Empty state — ref_label ausente.
  return (
    <div
      className="py-5 px-4 text-center bg-parchment rounded-lg"
      data-testid="ensaio-detalhe-referencia-empty"
    >
      <div className="font-sans font-semibold text-forest-ink text-sm mb-1">
        Sem referência amarrada
      </div>
      <div className="text-app-label text-lichen">
        Ensaio cadastrado sem vínculo a lote, rodovia, projeto de dosagem ou
        ficha específica.
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Formatadores pt-BR (somente apresentação — não validar aqui)
// ----------------------------------------------------------------------------

/**
 * Formata o resultado do ensaio:
 *   - number → `toLocaleString` pt-BR (até 4 casas) + unidade se presente
 *   - string → as-is (categóricos: "pass/fail", "conforme/nao_conforme")
 *
 * Unidade entre parênteses quando presente (ex.: "5,2 (%)", "conforme").
 */
function formatResultado(
  valor: number | string | null,
  unidade: string | null
): string | null {
  if (valor === null || valor === undefined || valor === "") return null;

  const valorStr =
    typeof valor === "number"
      ? valor.toLocaleString("pt-BR", { maximumFractionDigits: 4 })
      : String(valor);

  if (unidade) {
    return `${valorStr} (${unidade})`;
  }
  return valorStr;
}
