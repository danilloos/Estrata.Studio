import { SetaIcon } from "@/components/icons/sinais";
import Link from "next/link";
import clsx from "clsx";
import { BackLink } from "@/components/ui/BackLink";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatBytes, formatCnpj, formatDate, formatDecimalAte, formatDecimalVariavel, formatTimestamp } from "@/lib/domain/format";
import { fichaToBadgeStatus, isFichaStatus } from "@/lib/ficha/status";
import type {
  NfeDetalhe as NfeDetalheData,
  NfeLoteVinculado,
  NfeAnexo,
  NfeArquivoDados,
  NfeItemNota,
} from "@/lib/nfe/schema";
import type { FichaResumoNfe } from "@/lib/nfe/queries";

/**
 * NfeDetalhe (T-12) — Detalhe da NF-e (Tela 5 do Design System).
 *
 * Server Component (sem "use client"): sem interatividade além de `<Link>`s
 * para voltar à listagem e (futuro) para o detalhe de lotes. Quando T-12.1
 * adicionar ações de mudança de status, elas virarão `<form action={...}>`
 * (server action) — também sem need de client.
 *
 * Layout: tela de detalhe da NF-e (ver `DESIGN.md`).
 *
 * Grid 1.1fr 1fr:
 *   - Esquerda: "Dados da nota" (todos os campos, "—" para vazios).
 *   - Direita: "Trilha de rastreabilidade" (lotes vinculados ou empty state).
 * Abaixo: "Anexos" (lista de PDFs ou empty state).
 *
 * `fornecedor_nome=null` é tratado graciosamente (T-11 fez fornecedor_id
 * opcional para rascunhos sem fornecedor identificado).
 */
export interface NfeDetalheProps {
  nf: NfeDetalheData;
  lotes: NfeLoteVinculado[];
  anexos: NfeAnexo[];
  /**
   * URLs assinadas para download dos anexos (bucket `nfe-anexos` é privado).
   * Map: `anexo.id → signedUrl`. Anexos sem URL no map aparecem sem link
   * (apenas nome+tipo) — visual idêntico, só não clica.
   */
  anexoUrls?: Map<string, string>;
  /** Ficha de recebimento vinculada (funil control-usina) — null/ausente = análise ainda não iniciada. */
  analiseMaterial?: FichaResumoNfe | null;
  /** Campos que só o arquivo traz (origem, chave, impostos, transporte). Ausente = tela como era antes do envio por arquivo. */
  arquivo?: NfeArquivoDados | null;
  /** Itens da nota lida de arquivo; vazio esconde o bloco. */
  itens?: NfeItemNota[];
}

export function NfeDetalhe({ nf, lotes, anexos, anexoUrls, analiseMaterial = null, arquivo = null, itens = [] }: NfeDetalheProps) {
  return (
    <div
      className="p-6 max-w-[1400px] mx-auto space-y-5"
      data-testid="nfe-detalhe"
      data-nfe-id={nf.id}
      data-nfe-status={nf.status}
    >
      {/* Breadcrumb */}
      <BackLink href="/nfe" label="Notas fiscais" />

      {/* Header com número + status */}
      <header
        className="flex items-center gap-3 flex-wrap"
        data-testid="nfe-detalhe-header"
      >
        <h1 className="font-display text-app-h1 text-forest-ink">
          NF-e {nf.numero}
        </h1>
        <StatusBadge status={nf.status} />
      </header>

      {/* Análise do material — entrada única do recebimento de carga (2026-08-27) */}
      <AnaliseDoMaterial nf={nf} analiseMaterial={analiseMaterial} />

      {/* Grid principal: dados + rastreabilidade */}
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <DadosDaNota nf={nf} />
        <Rastreabilidade lotes={lotes} />
      </div>

      {arquivo && <DadosDoDocumento a={arquivo} />}
      <ItensDaNota itens={itens} />
      {arquivo && <Impostos a={arquivo} />}
      {arquivo && <Transporte a={arquivo} />}

      {/* Anexos */}
      <Anexos anexos={anexos} anexoUrls={anexoUrls} />

      {/* Observação (se houver) — fora do grid para span completo */}
      {nf.observacao && (
        <section
          className="bg-paper border border-subtle rounded-lg p-5"
          data-testid="nfe-detalhe-observacao"
          aria-label="Observação"
        >
          <h2 className="font-sans font-bold text-forest-ink text-sm mb-2">
            Observação
          </h2>
          <p className="text-body-sm text-forest-ink whitespace-pre-wrap">
            {nf.observacao}
          </p>
        </section>
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------
// Sub-componentes (não exportados — internos a esta tela)
// ----------------------------------------------------------------------------

interface DadosDaNotaProps {
  nf: NfeDetalheData;
}

function DadosDaNota({ nf }: DadosDaNotaProps) {
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="nfe-detalhe-dados"
      aria-label="Dados da nota"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
        Dados da nota
      </h2>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
        <Field
          label="Número"
          value={nf.numero}
          data-testid="nfe-field-numero"
        />
        <Field
          label="Data de emissão"
          value={formatDate(nf.data_nf)}
          data-testid="nfe-field-data-nf"
        />
        <Field
          label="Fornecedor"
          value={nf.fornecedor_nome}
          sub={nf.fornecedor_cnpj ? formatCnpj(nf.fornecedor_cnpj) : null}
          data-testid="nfe-field-fornecedor"
        />
        <Field
          label="Ligante"
          value={
            nf.ligante_nome
              ? `${nf.ligante_codigo ?? "—"} · ${nf.ligante_nome}`
              : null
          }
          data-testid="nfe-field-ligante"
        />
        <Field
          label="Volume (t)"
          value={formatDecimalVariavel(nf.quantidade_t)}
          data-testid="nfe-field-volume"
        />
        <Field
          label="Valor unitário"
          value={
            nf.valor_unitario !== null
              ? formatValorUnitario(nf.valor_unitario)
              : null
          }
          data-testid="nfe-field-valor-unitario"
        />
        <Field
          label="Local de entrega"
          value={nf.local_entrega_nome}
          data-testid="nfe-field-local-entrega"
        />
        <Field
          label="Data de chegada"
          value={nf.data_chegada ? formatDate(nf.data_chegada) : null}
          data-testid="nfe-field-data-chegada"
        />
        <Field
          label="Ensaios"
          value={nf.ensaios}
          data-testid="nfe-field-ensaios"
          multiline
        />
      </dl>

      <p className="mt-5 text-caption text-lichen">
        Cadastrada em {formatTimestamp(nf.criado_em)}
        {nf.atualizado_em && nf.atualizado_em !== nf.criado_em
          ? ` · atualizada em ${formatTimestamp(nf.atualizado_em)}`
          : ""}
      </p>
    </section>
  );
}

/**
 * Análise do material (unificação NF-e + Recebimento de Carga, 2026-08-27):
 * a NF-e é a entrada única — "receber carga" agora é dar entrada da NF e,
 * na sequência, analisar o material recebido. Sem ficha ainda: CTA pro
 * wizard pré-preenchido (`?nfeId=`, pula usina+NF, só pede o tipo de FE).
 * Com ficha: resumo + link pra ficha completa (`nf.status` já reflete o
 * parecer via sync automático em `updateFichaStatus`, ver lib/ficha/queries.ts).
 */
function AnaliseDoMaterial({
  nf,
  analiseMaterial,
}: {
  nf: NfeDetalheData;
  analiseMaterial: FichaResumoNfe | null;
}) {
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="nfe-detalhe-analise-material"
      aria-label="Análise do material"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-1">
        Análise do material
      </h2>

      {analiseMaterial ? (
        <div className="flex items-center gap-3 flex-wrap mt-3">
          <StatusBadge status={fichaToBadgeStatus(
            isFichaStatus(analiseMaterial.status) ? analiseMaterial.status : "rascunho"
          )} />
          <span
            className="text-body-sm text-forest-ink"
            title={
              analiseMaterial.unique_id
                ? `ref. interna: ${analiseMaterial.unique_id}`
                : undefined
            }
          >
            {analiseMaterial.fe_code}
            {analiseMaterial.codigo_exibicao
              ? ` · ${analiseMaterial.codigo_exibicao}`
              : analiseMaterial.unique_id
                ? ` · ${analiseMaterial.unique_id}`
                : ""}
          </span>
          <Link
            href={`/fichas/${analiseMaterial.id}`}
            className="text-body-sm font-semibold text-accent-700 hover:underline ml-auto"
            data-testid="nfe-analise-material-link"
          >
            Ver ficha completa
          </Link>
        </div>
      ) : (
        <div className="mt-3">
          <p className="text-body-sm text-lichen mb-3">
            Nenhuma análise iniciada — dê entrada no ensaio de caracterização
            do ligante recebido para liberar ou bloquear esta NF-e.
          </p>
          <Link
            href={`/usina-ensaios?nfeId=${nf.id}`}
            className="btn btn-fill btn-sm"
            data-testid="nfe-analise-material-iniciar"
          >
            Iniciar análise do material
          </Link>
        </div>
      )}
    </section>
  );
}

interface RastreabilidadeProps {
  lotes: NfeLoteVinculado[];
}

function Rastreabilidade({ lotes }: RastreabilidadeProps) {
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="nfe-detalhe-rastreabilidade"
      aria-label="Trilha de rastreabilidade"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm">
        Trilha de rastreabilidade
      </h2>
      <p className="text-body-sm text-lichen mt-1 mb-4">
        Lotes de usinagem que consumiram este ligante
      </p>

      {lotes.length === 0 ? (
        <div
          className="py-5 px-4 text-center bg-parchment rounded-lg"
          data-testid="nfe-detalhe-lotes-empty"
        >
          <div className="font-sans font-semibold text-forest-ink text-sm mb-1">
            Nenhum lote vinculado ainda
          </div>
          <div className="text-caption text-lichen">
            Esta NF-e ainda não foi consumida em nenhum lote de usinagem.
          </div>
        </div>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="nfe-detalhe-lotes-list">
          {lotes.map((l) => (
            <li key={l.id}>
              <Link
                href={`/lotes/${l.id}`}
                className={clsx(
                  "flex items-center justify-between gap-3 px-3.5 py-3",
                  "border border-subtle rounded-lg",
                  "hover:border-accent-500 hover:bg-status-ok-bg",
                  "transition-colors"
                )}
                data-lote-id={l.id}
                data-lote-status={l.status}
              >
                <span className="font-sans font-semibold text-forest-ink text-body-sm">
                  {l.ticket}
                </span>
                <span className="flex items-center gap-2.5">
                  <StatusBadge status={l.status} />
                  <SetaIcon className="flex-none text-lichen" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ----------------------------------------------------------------------------
// Nota lida de arquivo: documento, itens, impostos e transporte (só aparecem com dado)
// ----------------------------------------------------------------------------

const ORIGEM_ROTULO: Record<string, string> = { manual: "Digitada", xml: "XML", pdf: "PDF" };

/** Chave de acesso em grupos de 4 dígitos, para ler e conferir com o documento. */
function chaveEmGrupos(chave: string): string {
  return chave.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ");
}

const moeda = (v: number | null): string | null => (v === null ? null : formatValorUnitario(v));
const kg = (v: number | null): string | null => (v === null ? null : `${formatDecimalAte(v, 3)} kg`);

function DadosDoDocumento({ a }: { a: NfeArquivoDados }) {
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="nfe-detalhe-documento"
      aria-label="Dados do documento"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-4">Dados do documento</h2>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
        <Field label="Origem da nota" value={ORIGEM_ROTULO[a.origem] ?? a.origem} data-testid="nfe-field-origem" />
        {a.chave_acesso && <Field label="Chave de acesso" value={chaveEmGrupos(a.chave_acesso)} data-testid="nfe-field-chave" />}
        {a.serie && <Field label="Série" value={a.serie} data-testid="nfe-field-serie" />}
        {(a.emitente_nome || a.emitente_cnpj) && (
          <Field
            label="Emitente"
            value={a.emitente_nome}
            sub={a.emitente_cnpj ? formatCnpj(a.emitente_cnpj) : null}
            data-testid="nfe-field-emitente"
          />
        )}
        {a.natureza_operacao && <Field label="Natureza da operação" value={a.natureza_operacao} data-testid="nfe-field-natureza" />}
        {a.data_emissao && <Field label="Emissão (data e hora)" value={formatTimestamp(a.data_emissao)} data-testid="nfe-field-data-emissao" />}
        {a.valor_total !== null && <Field label="Valor total da nota" value={moeda(a.valor_total)} data-testid="nfe-field-valor-total" />}
      </dl>
    </section>
  );
}

function ItensDaNota({ itens }: { itens: NfeItemNota[] }) {
  if (itens.length === 0) return null;
  const cabecalhos = ["Item", "Descrição", "Unidade", "Quantidade", "Valor unitário", "Valor total"];
  return (
    <section className="bg-paper border border-subtle rounded-lg p-5" data-testid="nfe-detalhe-itens" aria-label="Itens">
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-4">Itens</h2>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-body-sm">
          <thead>
            <tr className="text-left text-lichen">
              {cabecalhos.map((c, i) => (
                <th key={c} scope="col" className={clsx("px-2 py-2 font-semibold", i >= 3 && "text-right")}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {itens.map((it) => (
              <tr key={it.id} className="border-t border-subtle align-top text-forest-ink">
                <td className="px-2 py-2 tnum">{it.numero_item}</td>
                <td className="px-2 py-2">
                  {it.descricao ?? "—"}
                  {(it.codigo || it.ncm) && (
                    <span className="block text-caption text-lichen">
                      {[it.codigo && `Código ${it.codigo}`, it.ncm && `NCM ${it.ncm}`].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </td>
                <td className="px-2 py-2">{it.unidade ?? "—"}</td>
                <td className="px-2 py-2 text-right tnum">{it.quantidade === null ? "—" : formatDecimalAte(it.quantidade, 3)}</td>
                <td className="px-2 py-2 text-right tnum">{moeda(it.valor_unitario) ?? "—"}</td>
                <td className="px-2 py-2 text-right tnum">{moeda(it.valor_total) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Bloco de rótulo e valor que esconde o campo sem dado e some por inteiro se nenhum campo tem dado. */
function BlocoComDado({
  titulo,
  testId,
  campos,
}: {
  titulo: string;
  testId: string;
  campos: { label: string; value: string | null; sub?: string | null }[];
}) {
  const com = campos.filter((c) => c.value !== null && c.value !== "");
  if (com.length === 0) return null;
  return (
    <section className="bg-paper border border-subtle rounded-lg p-5" data-testid={testId} aria-label={titulo}>
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-4">{titulo}</h2>
      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-4">
        {com.map((c) => (
          <Field key={c.label} label={c.label} value={c.value} sub={c.sub} />
        ))}
      </dl>
    </section>
  );
}

function Impostos({ a }: { a: NfeArquivoDados }) {
  return (
    <BlocoComDado
      titulo="Impostos"
      testId="nfe-detalhe-impostos"
      campos={[
        { label: "ICMS", value: moeda(a.valor_icms) },
        { label: "ICMS ST", value: moeda(a.valor_icms_st) },
        { label: "IPI", value: moeda(a.valor_ipi) },
        { label: "PIS", value: moeda(a.valor_pis) },
        { label: "COFINS", value: moeda(a.valor_cofins) },
      ]}
    />
  );
}

function Transporte({ a }: { a: NfeArquivoDados }) {
  const placa = [a.veiculo_placa, a.veiculo_uf].filter(Boolean).join(" · ");
  return (
    <BlocoComDado
      titulo="Transporte"
      testId="nfe-detalhe-transporte"
      campos={[
        { label: "Modalidade do frete", value: a.frete_modalidade },
        {
          label: "Transportador",
          value: a.transportador_nome,
          sub: a.transportador_documento ? formatCnpj(a.transportador_documento) : null,
        },
        { label: "Veículo", value: placa || null },
        { label: "Peso líquido", value: kg(a.peso_liquido_kg) },
        { label: "Peso bruto", value: kg(a.peso_bruto_kg) },
        { label: "Volumes", value: a.volumes === null ? null : formatDecimalAte(a.volumes, 3) },
      ]}
    />
  );
}

interface AnexosProps {
  anexos: NfeAnexo[];
  anexoUrls?: Map<string, string>;
}

function Anexos({ anexos, anexoUrls }: AnexosProps) {
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5"
      data-testid="nfe-detalhe-anexos"
      aria-label="Anexos"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
        Anexos
      </h2>

      {anexos.length === 0 ? (
        <div
          className="py-5 px-4 text-center bg-parchment rounded-lg"
          data-testid="nfe-detalhe-anexos-empty"
        >
          <div className="font-sans font-semibold text-forest-ink text-sm mb-1">
            Sem anexos
          </div>
          <div className="text-caption text-lichen">
            Nenhum PDF vinculado a esta NF-e.
          </div>
        </div>
      ) : (
        <ul
          className="flex flex-col gap-2"
          data-testid="nfe-detalhe-anexos-list"
        >
          {anexos.map((a) => {
            const url = anexoUrls?.get(a.id);
            const Wrapper = url ? "a" : "div";
            const wrapperProps = url
              ? { href: url, target: "_blank" as const, rel: "noreferrer" }
              : {};
            return (
              <li key={a.id}>
                <Wrapper
                  {...wrapperProps}
                  className={clsx(
                    "flex items-center gap-3 px-3 py-2.5",
                    "border border-subtle rounded-lg",
                    url && "hover:border-accent-500 hover:bg-status-ok-bg",
                    "transition-colors"
                  )}
                  data-testid="nfe-anexo-item"
                  data-anexo-id={a.id}
                >
                  <span
                    className={clsx(
                      "inline-flex items-center justify-center",
                      "w-8 h-8 rounded-md",
                      "bg-status-block-bg text-status-block-text",
                      "font-sans font-bold text-[12px]",
                      "flex-none"
                    )}
                  >
                    {a.mime?.includes("xml") ? "XML" : a.mime?.includes("pdf") || !a.mime ? "PDF" : "FILE"}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-sans font-semibold text-forest-ink text-body-sm truncate">
                      {a.nome_arquivo ?? "arquivo sem nome"}
                    </span>
                    <span className="block text-caption text-lichen">
                      {formatBytes(a.tamanho_bytes)}
                      {a.criado_em ? ` · ${formatTimestamp(a.criado_em)}` : ""}
                    </span>
                  </span>
                </Wrapper>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ----------------------------------------------------------------------------
// Field helper — label uppercase + valor (ou "—" se null/empty)
// ----------------------------------------------------------------------------

interface FieldProps {
  label: string;
  value: string | null;
  sub?: string | null;
  multiline?: boolean;
  "data-testid"?: string;
}

function Field({
  label,
  value,
  sub,
  multiline,
  "data-testid": testId,
}: FieldProps) {
  const hasValue = value !== null && value !== "" && value !== undefined;
  return (
    <div data-testid={testId}>
      <dt className="font-sans font-semibold text-lichen text-[13px] mb-1.5">
        {label}
      </dt>
      <dd
        className={clsx(
          "font-sans font-semibold text-forest-ink text-body-sm",
          multiline && "whitespace-pre-wrap wrap-break-word"
        )}
      >
        {hasValue ? value : "—"}
      </dd>
      {sub ? (
        <p className="text-caption text-lichen mt-0.5">{sub}</p>
      ) : null}
    </div>
  );
}

// ----------------------------------------------------------------------------
// Formatadores pt-BR (somente apresentação — não validar aqui)
// ----------------------------------------------------------------------------

function formatValorUnitario(v: number): string {
  return v.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

/** Formata CNPJ em pt-BR (14 dígitos → XX.XXX.XXX/XXXX-XX). Aceita curto. */

