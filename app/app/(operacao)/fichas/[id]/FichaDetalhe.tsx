import Link from "next/link";
import { DetailField } from "@/components/ui/DetailField";
import { BackLink } from "@/components/ui/BackLink";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { feLabel } from "@/lib/domain/ficha_catalogo";
import { formatDate, formatTimestamp } from "@/lib/domain/format";
import type {
FichaDetalheRow as FichaDetalheData,
FichaVersaoRow,
} from "@/lib/ficha/schema";
import { FICHA_FAMILIA_LABEL } from "@/lib/ficha/schema";
import { autorDaVersao } from "@/lib/ficha/versao";
import { tituloDoMotivo } from "@/lib/ficha/status";
import { rotuloFaixa, rotuloPista } from "@/lib/trecho/status";
import { FichaStatusActions } from "./FichaStatusActions";
import { EquipamentosDaFicha } from "./EquipamentosDaFicha";

/**
 * FichaDetalhe (T-40.0) — Detalhe da Ficha de Ensaio.
 *
 * Server Component (sem "use client"): interatividade limitada a `<Link>`s
 * (breadcrumb, ensaio/projeto/lote vinculados) e o bloco client
 * `FichaStatusActions` que gerencia a state machine via Server Action.
 *
 * Estrutura:
 * - Breadcrumb ‹ Fichas
 * - Header: unique_id + fe_code + StatusBadge
 * - Grid 1.1fr 1fr:
 * - Esquerda: "Dados da ficha" (identificação + localização + datas).
 * - Direita: "Resultado do ensaio" (atributos + valores medidos +
 * cálculos — jsonb formatado).
 * - **Status da ficha** (T-40): bloco com transições permitidas.
 * - Versões históricas (timeline auditoria jsonb).
 *
 * Quando `ensaio_id`/`projeto_dosagem_id`/`lote_usinagem_id` são null,
 * mostramos empty state "Sem vínculo".
 *
 * Quando jsonb está vazio, mostramos "Sem dados laboratoriais".
 */
export interface FichaDetalheProps {
ficha: FichaDetalheData;
versoes: FichaVersaoRow[];
equipamentos?: readonly import("@/lib/ficha/queries").FichaEquipamentoRow[];
/** `ehValidadorFicha` resolvido na página (T-272 F11); sem ele, nega. */
podeValidar?: boolean;
/** 0227: false esconde o Descartar (laboratório só descarta o próprio rascunho). */
podeDescartar?: boolean;
/** 0227: destinos de status que `podeTransitarFicha` aceita (laboratório). */
destinosPermitidos?: readonly string[];
/** 0228: o laboratório só navega em /fichas e /perfil; NF-e, ensaio, projeto e lote viram texto. Padrão: links como antes. */
soLaboratorio?: boolean;
}

export function FichaDetalhe({ ficha, versoes, equipamentos, podeValidar = false, podeDescartar = true, destinosPermitidos, soLaboratorio = false }: FichaDetalheProps) {
return (
<div
className="p-6 max-w-[1400px] mx-auto space-y-5"
data-testid="ficha-detalhe"
data-ficha-id={ficha.id}
data-ficha-status={ficha.status}
>
{/* Breadcrumb */}
<BackLink href="/fichas" label="Fichas" />

{/* Origem — NF-e (unificação Recebimento de Carga, 2026-08-27) */}
{ficha.nfe_id && ficha.nfe_numero && (soLaboratorio ? (
<span className="inline-flex items-center gap-1 text-app-label text-lichen" data-testid="ficha-detalhe-nfe-origem">
Análise da NF-e {ficha.nfe_numero}
</span>
) : (
<Link
href={`/nfe/${ficha.nfe_id}`}
className="inline-flex items-center gap-1 text-app-label text-accent-700 underline underline-offset-2"
data-testid="ficha-detalhe-nfe-origem"
>
Análise da NF-e {ficha.nfe_numero}
</Link>
))}

{/* Header */}
<header
className="flex items-start justify-between gap-4 flex-wrap"
data-testid="ficha-detalhe-header"
>
<div className="flex items-center gap-3 flex-wrap">
<h1
className="font-display text-app-h1 text-forest-ink"
title={ficha.unique_id ? `ref. interna: ${ficha.unique_id}` : undefined}
>
{ficha.codigo_exibicao ?? ficha.unique_id ?? `Ficha ${ficha.fe_code}`}
</h1>
<span
className="px-2 py-0.5 bg-section-overview text-forest-ink text-app-label font-mono rounded"
title={ficha.fe_code}
>
{feLabel(ficha.fe_code, false)}
</span>
<StatusBadge status={ficha.badge_status} />
</div>
<div className="text-right">
<p className="text-app-label text-lichen">Versão</p>
<p className="font-sans font-bold text-forest-ink text-app-body">
#{ficha.versao}
</p>
</div>
</header>

{/* Equipamentos vinculados (QR, 0045) */}
{equipamentos && equipamentos.length > 0 && (
<EquipamentosDaFicha equipamentos={equipamentos} />
)}

{/* Grid principal: dados + resultado */}
<div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
<DadosFicha ficha={ficha} />
<ResultadoFicha ficha={ficha} />
</div>

{/* T-40 — Ações de status (state machine) */}
<FichaStatusActions ficha={ficha} podeValidar={podeValidar} podeDescartar={podeDescartar} destinosPermitidos={destinosPermitidos} />

{/* Vínculos (ensaio / projeto / lote) */}
<Vinculos ficha={ficha} semLinks={soLaboratorio} />

{/* Versões históricas (timeline auditoria) */}
<Versoes versoes={versoes} />
</div>
);
}

// ----------------------------------------------------------------------------
// Sub-componentes
// ----------------------------------------------------------------------------

function DadosFicha({ ficha }: { ficha: FichaDetalheData }) {
return (
<section
className="bg-paper border border-subtle rounded-lg p-5"
data-testid="ficha-detalhe-dados"
aria-label="Dados da ficha"
>
<h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
Dados da ficha
</h2>
<dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
<DetailField
label="Identificação"
value={ficha.codigo_exibicao ?? ficha.unique_id}
title={ficha.unique_id ? `ref. interna: ${ficha.unique_id}` : undefined}
data-testid="ficha-field-unique-id"
/>
<DetailField
label="Família"
value={FICHA_FAMILIA_LABEL[ficha.familia] ?? ficha.familia}
data-testid="ficha-field-familia"
/>
{ficha.variante && (
<DetailField
label="Variante"
value={ficha.variante}
data-testid="ficha-field-variante"
/>
)}
<DetailField
label="Obra"
value={ficha.obra}
data-testid="ficha-field-obra"
/>
<DetailField
label="Unidade executora"
value={ficha.unidade}
data-testid="ficha-field-unidade"
/>
<DetailField
label="Estaca / KM"
value={ficha.estaca_km}
data-testid="ficha-field-estaca-km"
/>
{ficha.rodovia && (
<DetailField label="Rodovia" value={ficha.rodovia} />
)}
{ficha.pista && <DetailField label="Pista" value={rotuloPista(ficha.pista)} />}
{ficha.faixa && <DetailField label="Faixa" value={rotuloFaixa(ficha.faixa)} />}
{ficha.posicao && (
<DetailField label="Posição" value={ficha.posicao} />
)}
{ficha.registro_num && (
<DetailField label="N° registro" value={ficha.registro_num} />
)}
<DetailField
label="Contrato"
value={ficha.contrato}
data-testid="ficha-field-contrato"
/>
<DetailField
label="Data coleta"
value={formatDate(ficha.data_coleta)}
data-testid="ficha-field-data-coleta"
/>
<DetailField
label="Data ensaio"
value={formatDate(ficha.data_ensaio)}
data-testid="ficha-field-data-ensaio"
/>
{ficha.hora_ensaio && (
<DetailField label="Hora ensaio" value={ficha.hora_ensaio} />
)}
</dl>
<p className="mt-5 text-app-label text-lichen">
Criado em {formatTimestamp(ficha.criado_em)}
{ficha.atualizado_em && ficha.atualizado_em !== ficha.criado_em
? ` · atualizado em ${formatTimestamp(ficha.atualizado_em)}`
: ""}
</p>
</section>
);
}

function ResultadoFicha({ ficha }: { ficha: FichaDetalheData }) {
const hasAtributos = Object.keys(ficha.atributos).length > 0;
const hasResultado = Object.keys(ficha.resultado_bruto).length > 0;
const hasCalc = ficha.resultado_calc && Object.keys(ficha.resultado_calc).length > 0;

if (!hasAtributos && !hasResultado && !hasCalc) {
return (
<section
className="bg-paper border border-subtle rounded-lg p-5"
data-testid="ficha-detalhe-resultado"
>
<h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
Resultado do ensaio
</h2>
<div
className="py-5 px-4 text-center bg-parchment rounded-lg"
data-testid="ficha-detalhe-resultado-empty"
>
<div className="font-sans font-semibold text-forest-ink text-sm mb-1">
Sem dados laboratoriais
</div>
<div className="text-app-label text-lichen">
Ficha criada como rascunho — valores serão preenchidos ao iniciar
o ensaio.
</div>
</div>
</section>
);
}

return (
<section
className="bg-paper border border-subtle rounded-lg p-5"
data-testid="ficha-detalhe-resultado"
>
<h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
Resultado do ensaio
</h2>

{hasAtributos && (
<div className="mb-4" data-testid="ficha-detalhe-atributos">
<h3 className="font-sans font-semibold text-forest-ink text-[13px] mb-2">
Atributos da amostra
</h3>
<dl className="space-y-1">
{Object.entries(ficha.atributos).map(([k, v]) => (
<div key={k} className="flex justify-between gap-3">
<dt className="text-app-body text-lichen">{k}</dt>
<dd className="text-app-body text-forest-ink font-mono">
{formatJsonValue(v)}
</dd>
</div>
))}
</dl>
</div>
)}

{hasResultado && (
<div className="mb-4" data-testid="ficha-detalhe-resultado-bruto">
<h3 className="font-sans font-semibold text-forest-ink text-[13px] mb-2">
Valores medidos
</h3>
<dl className="space-y-1">
{Object.entries(ficha.resultado_bruto).map(([k, v]) => (
<div key={k} className="flex justify-between gap-3">
<dt className="text-app-body text-lichen">{k}</dt>
<dd className="text-app-body text-forest-ink font-mono">
{formatJsonValue(v)}
</dd>
</div>
))}
</dl>
</div>
)}

{hasCalc && ficha.resultado_calc && (
<div className="mb-4" data-testid="ficha-detalhe-resultado-calc">
<h3 className="font-sans font-semibold text-forest-ink text-[13px] mb-2">
Cálculos derivados
</h3>
<dl className="space-y-1">
{Object.entries(ficha.resultado_calc).map(([k, v]) => (
<div key={k} className="flex justify-between gap-3">
<dt className="text-app-body text-lichen">{k}</dt>
<dd className="text-app-body text-forest-ink font-mono font-semibold">
{formatJsonValue(v)}
</dd>
</div>
))}
</dl>
</div>
)}

{ficha.inconsistencias && ficha.inconsistencias.length > 0 && (
<div
className="mt-4 p-3 bg-status-warn-bg rounded-lg border border-status-warn-dot/40"
data-testid="ficha-detalhe-inconsistencias"
>
<h3 className="font-sans font-semibold text-forest-ink text-[13px] mb-2">
Alertas de validação
</h3>
<ul className="space-y-1">
{ficha.inconsistencias.map((inc, idx) => (
<li
key={`${inc.campo}-${idx}`}
className="text-app-body text-forest-ink"
data-severidade={inc.severidade}
>
<span className="font-semibold">{inc.campo}:</span> {inc.mensagem}
</li>
))}
</ul>
</div>
)}

{ficha.motivo_reprovacao && (
<div
className="mt-4 p-3 bg-status-block-bg/20 rounded-lg border border-status-block-dot/40"
data-testid="ficha-detalhe-motivo-reprovacao"
>
<h3 className="font-sans font-semibold text-forest-ink text-[13px] mb-1">
{tituloDoMotivo(ficha.status)}
</h3>
<p className="text-app-body text-forest-ink whitespace-pre-wrap">
{ficha.motivo_reprovacao}
</p>
</div>
)}
</section>
);
}

function Vinculos({ ficha, semLinks }: { ficha: FichaDetalheData; semLinks: boolean }) {
return (
<section
className="bg-paper border border-subtle rounded-lg p-5"
data-testid="ficha-detalhe-vinculos"
>
<h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
Vínculos
</h2>
<ul className="space-y-2">
<VinculoRow
semLink={semLinks}
label="Ensaio"
href={ficha.ensaio_id ? `/ensaios/${ficha.ensaio_id}` : null}
value={ficha.ensaio_id ? "Ver ensaio vinculado" : null}
/>
<VinculoRow
semLink={semLinks}
label="Projeto de dosagem"
href={
ficha.projeto_dosagem_id
? `/projetos/${ficha.projeto_dosagem_id}`
: null
}
value={
ficha.projeto_dosagem_id ? "Ver projeto de dosagem" : null
}
/>
<VinculoRow
semLink={semLinks}
label="Lote de usinagem"
href={
ficha.lote_usinagem_id ? `/lotes/${ficha.lote_usinagem_id}` : null
}
value={ficha.lote_usinagem_id ? "Ver lote" : null}
/>
</ul>
</section>
);
}

function VinculoRow({
label,
href,
value,
semLink = false,
}: {
label: string;
href: string | null;
value: string | null;
/** Laboratório: o vínculo aparece como texto, sem atalho para fora de /fichas. */
semLink?: boolean;
}) {
return (
<li className="flex items-center justify-between gap-3">
<span className="text-app-body text-lichen">{label}</span>
{href && value && semLink ? (
<span className="text-app-body text-forest-ink">{value}</span>
) : href && value ? (
<Link
href={href}
className="text-app-body text-accent-700 underline underline-offset-2"
>
{value}
</Link>
) : (
<span className="text-app-body text-lichen">—</span>
)}
</li>
);
}

function Versoes({ versoes }: { versoes: FichaVersaoRow[] }) {
if (versoes.length === 0) {
return null;
}
return (
<section
className="bg-paper border border-subtle rounded-lg p-5"
data-testid="ficha-detalhe-versoes"
>
<h2 className="font-sans font-bold text-forest-ink text-sm mb-4">
Histórico de versões
</h2>
<ol className="space-y-3">
{versoes.map((v) => (
<li
key={v.id}
className="border-l-2 border-subtle pl-3"
data-testid={`ficha-versao-${v.versao}`}
>
<div className="flex items-center gap-2 mb-1">
<span className="font-sans font-semibold text-forest-ink text-app-body">
v{v.versao}
</span>
<span className="text-app-label text-lichen">
{formatTimestamp(v.alterado_em)}
</span>
{v.motivo && (
<span className="text-app-label text-lichen">
· {v.motivo}
</span>
)}
</div>
{v.alterado_por && (
<p className="text-app-label text-lichen">
por {autorDaVersao(v)}
</p>
)}
</li>
))}
</ol>
</section>
);
}

// ----------------------------------------------------------------------------
// Formatadores
// ----------------------------------------------------------------------------

function formatJsonValue(v: unknown): string {
if (v === null || v === undefined) return "—";
if (typeof v === "number") {
return v.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
}
if (typeof v === "string" || typeof v === "boolean") return String(v);
try {
return JSON.stringify(v);
} catch {
return String(v);
}
}
