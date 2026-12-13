"use client";

import Link from "next/link";
import { NOME_CURTO } from "@/lib/brand";
import { useState } from "react";
import { StatusBadge, ALL_STATUS } from "@/components/ui/StatusBadge";
import { TipBasic } from "@/components/ui/TipBasic";
import { CalcPopover } from "@/components/ui/CalcPopover";
import { KpiCard } from "@/components/ui/KpiCard";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { FormPanel } from "@/components/ui/FormPanel";
import { Dropzone } from "@/components/ui/Dropzone";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
BrandIcon,
BrandLockup,
BrandWordmark,
} from "@/components/brand/BrandMark";
import {
teorReal,
toleranciaTeor,
balancoMassaCAP,
produtividade,
} from "@/lib/domain/usinagem";

// Pré-computa os CalcResultados uma vez (motor é puro TS).
const TOL_FORA = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.5 });
const TOL_OK = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.18 });

interface NFeRow {
id: string;
numero: string;
fornecedor: string;
volume: number;
}

const NFE_ROWS: NFeRow[] = [
{ id: "1", numero: "NF-001", fornecedor: "Petrobras", volume: 1000 },
{ id: "2", numero: "NF-002", fornecedor: "Braskem", volume: 500 },
{ id: "3", numero: "NF-003", fornecedor: "Repsol", volume: 750 },
];

const NFE_COLS: DataTableColumn<NFeRow>[] = [
{ key: "numero", header: "NF-e", accessor: (r) => r.numero },
{ key: "fornecedor", header: "Fornecedor", accessor: (r) => r.fornecedor },
{
key: "volume",
header: "Volume (L)",
align: "right",
accessor: (r) => r.volume.toLocaleString("pt-BR"),
},
];

/** Uma amostra de cor da paleta. */
function Swatch({
name,
className,
note,
dark = false,
}: {
name: string;
className: string;
note?: string;
dark?: boolean;
}) {
return (
<div>
<div
className={`h-14 rounded-sm data-border ${className} ${
dark ? "text-parchment" : "text-forest-ink"
} flex items-end p-1.5`}
>
<span className="font-mono text-[9px] opacity-70">{note}</span>
</div>
<p className="mt-1 font-mono text-[10px] text-stone">{name}</p>
</div>
);
}

function SectionTitle({
eyebrow,
title,
children,
}: {
eyebrow: string;
title: string;
children?: React.ReactNode;
}) {
return (
<div className="mb-4">
<div className="pill-category inline-block">{eyebrow}</div>
<h2 className="mt-2.5 font-display text-app-h2 text-forest-ink">
{title}
</h2>
{children && (
<p className="mt-1 text-app-body text-lichen max-w-2xl">{children}</p>
)}
</div>
);
}

/**
 * Swatch page — prova viva dos tokens PaviCycle.Studio + componentes.
 *
 * **Histórico:** esta página originalmente vivia em `app/app/page.tsx` (raiz).
 * Em 2026-08-03 (T-40.B), a raiz foi trocada por `redirect("/home")` e o
 * swatch foi preservado em `/dev/swatch` para acesso de desenvolvedor
 * (rota protegida por padrão — exige login, mas não exige obra ativa).
 *
 * **T-84 (rebranding):** virou também o lugar onde os tokens Studio são
 * exercitados de verdade. Não é decorativo: o JIT do Tailwind só emite uma
 * classe que aparece no código-fonte, então um token que ninguém usa ainda
 * não tem CSS gerado e não pode ser validado. Ao instanciar cada token aqui,
 * esta página é o teste de fumaça da fundação inteira.
 */
export default function SwatchPage() {
const [etapa, setEtapa] = useState<"usinagem" | "pista">("usinagem");

return (
<main className="min-h-screen bg-parchment p-8 max-w-5xl mx-auto">
<header className="mb-10">
<BrandLockup size={26} withEndorsement />
<h1 className="mt-4 font-display text-app-h1 text-forest-ink">
Swatch — fundação de design
</h1>
<p className="mt-1 text-app-body text-lichen max-w-2xl">
Paleta VDC × forma Lattice. Nenhuma cor é hardcoded fora de{" "}
<code className="font-mono text-app-label text-saffron">
globals.css
</code>{" "}
e{" "}
<code className="font-mono text-app-label text-saffron">
tailwind.config.ts
</code>
.
</p>
</header>

{/* ---- Marca ---- */}
<section className="mb-10">
<SectionTitle eyebrow="Marca" title="Testemunho em estratos">
Quatro anéis concêntricos = camadas do pavimento (revestimento, base,
sub-base, subleito), uma cor da rampa por anel, núcleo ciano.
</SectionTitle>
<div className="flex items-center gap-8 rounded-card bg-paper p-6 elev-lattice">
<div className="flex flex-col items-center gap-2">
<BrandIcon size={56} />
<span className="font-mono text-[10px] text-stone">multicolor</span>
</div>
<div className="flex flex-col items-center gap-2">
<div className="rounded-sm bg-forest-ink p-3">
<BrandIcon size={56} variant="reverse" />
</div>
<span className="font-mono text-[10px] text-stone">reverse</span>
</div>
<div className="flex flex-col items-center gap-2 text-forest-ink">
<BrandIcon size={56} variant="mono" />
<span className="font-mono text-[10px] text-stone">mono</span>
</div>
<div className="flex flex-col gap-3 border-l border-data pl-8">
<BrandWordmark size={28} />
<BrandWordmark size={20} short />
</div>
</div>
</section>

{/* ---- Paleta ---- */}
<section className="mb-10">
<SectionTitle eyebrow="Paleta" title="Canvas, acento, status, seção">
O acento é a única faixa que muda por tenant. Status é FIXO — nunca
repintado. O CTA primário é sempre Forest Ink.
</SectionTitle>

<p className="mb-2 font-mono text-app-eyebrow uppercase text-stone">
Canvas &amp; estrutura
</p>
<div className="mb-6 grid grid-cols-4 gap-3 md:grid-cols-7">
<Swatch name="parchment" className="bg-parchment" note="canvas" />
<Swatch name="paper" className="bg-paper" note="card" />
<Swatch name="forest.ink" className="bg-forest-ink" note="tinta" dark />
<Swatch name="slate" className="bg-slate" note="borda" dark />
<Swatch name="lichen" className="bg-lichen" note="2º texto" dark />
<Swatch name="stone" className="bg-stone" note="silencioso" dark />
<Swatch name="mist" className="bg-mist" note="metadado" dark />
</div>

<p className="mb-2 font-mono text-app-eyebrow uppercase text-stone">
Acento do tenant · repintado em runtime
</p>
<div className="mb-6 grid grid-cols-5 gap-3">
<Swatch name="accent.50" className="bg-accent-50" />
<Swatch name="accent.300" className="bg-accent-300" note="nav ativa" />
<Swatch name="accent.500" className="bg-accent-500" note="foco" />
<Swatch name="accent.700" className="bg-accent-700" note="link" dark />
<Swatch name="accent.900" className="bg-accent-900" dark />
</div>

<p className="mb-2 font-mono text-app-eyebrow uppercase text-stone">
Marca &amp; destaque
</p>
<div className="mb-6 grid grid-cols-3 gap-3">
<Swatch name="meadow" className="bg-meadow" note="só category pill" />
<Swatch name="amber" className="bg-amber" note="dot/borda" />
<Swatch name="saffron" className="bg-saffron" note="texto técnico" dark />
</div>

<p className="mb-2 font-mono text-app-eyebrow uppercase text-stone">
Status · FIXO, nunca por tenant
</p>
<div className="mb-6 flex flex-wrap gap-2">
<span className="inline-flex items-center gap-2 rounded-badge bg-status-ok-bg px-3 py-1.5 text-app-label text-status-ok-text">
<span className="h-2 w-2 rounded-full bg-status-ok-dot" />
Conforme
</span>
<span className="inline-flex items-center gap-2 rounded-badge bg-status-warn-bg px-3 py-1.5 text-app-label text-status-warn-text">
<span className="h-2 w-2 rounded-full bg-status-warn-dot" />
Atenção
</span>
<span className="inline-flex items-center gap-2 rounded-badge bg-status-block-bg px-3 py-1.5 text-app-label text-status-block-text">
<span className="h-2 w-2 rounded-full bg-status-block-dot" />⬡ Não
conforme
</span>
<span className="inline-flex items-center gap-2 rounded-badge bg-status-draft-bg px-3 py-1.5 text-app-label text-status-draft-text">
<span className="h-2 w-2 rounded-full bg-status-draft-dot" />
Rascunho
</span>
</div>

<p className="mb-2 font-mono text-app-eyebrow uppercase text-stone">
Pastéis de seção · só em card contido
</p>
<div className="mb-6 grid grid-cols-5 gap-3">
<Swatch name="section.overview" className="bg-section-overview" note="mint" />
<Swatch name="section.chain" className="bg-section-chain" note="lime" />
<Swatch name="section.lab" className="bg-section-lab" note="lavender" />
<Swatch name="section.registry" className="bg-section-registry" note="blush" />
<Swatch
name="support.buttercream"
className="bg-support-buttercream"
note="admin"
/>
</div>

<p className="mb-2 font-mono text-app-eyebrow uppercase text-stone">
Camada de dado · multicor categórico
</p>
<div className="grid grid-cols-4 gap-3 md:grid-cols-8">
<Swatch name="chart.forest" className="bg-chart-forest" dark />
<Swatch name="chart.teal" className="bg-chart-teal" dark />
<Swatch name="chart.olive" className="bg-chart-olive" dark />
<Swatch name="chart.plum" className="bg-chart-plum" dark />
<Swatch name="chart.saffron" className="bg-chart-saffron" dark />
<Swatch name="chart.iris" className="bg-chart-iris" dark />
<Swatch name="chart.cyan" className="bg-chart-cyan" />
<Swatch name="chart.lichen" className="bg-chart-lichen" dark />
</div>
</section>

{/* ---- Tipografia ---- */}
<section className="mb-10">
<SectionTitle eyebrow="Tipografia" title="Três famílias, duas escalas">
Space Grotesk (marca/display), Inter (UI/corpo/grade), IBM Plex Mono
(todo dado técnico, com numeral tabular). A escala de marketing é
exclusiva do login e de vazios grandes.
</SectionTitle>
<div className="grid gap-4 md:grid-cols-2">
<div className="rounded-card bg-paper p-5 elev-lattice">
<p className="mb-3 font-mono text-app-eyebrow uppercase text-stone">
Escala de aplicação
</p>
<p className="font-display text-app-h1 text-forest-ink">
H1 · Visão geral da obra
</p>
<p className="mt-2 font-display text-app-h2 text-forest-ink">
H2 · Cadeia produtiva
</p>
<p className="mt-2 text-app-card font-medium text-forest-ink">
Card · Lote L-2026-0481
</p>
<p className="mt-2 text-app-body text-lichen">
Body · texto corrido de 14px com altura 1,40.
</p>
<p className="mt-2 font-mono text-app-cell tnum text-saffron">
Cell · 1.284,6 t · 4,82 %
</p>
</div>
<div className="rounded-card bg-paper p-5 elev-lattice">
<p className="mb-3 font-mono text-app-eyebrow uppercase text-stone">
Escala de marketing
</p>
<p className="font-display text-mkt-heading text-forest-ink">
{NOME_CURTO}
</p>
<p className="mt-3 text-mkt-sub text-lichen">
Sub · rastreabilidade de ponta a ponta
</p>
<p className="mt-2 text-mkt-body text-lichen">
Body · 16px, altura 1,30.
</p>
<p className="mt-3 font-mono text-mkt-caption uppercase text-stone">
Caption · rótulo técnico
</p>
</div>
</div>
</section>

{/* ---- Forma ---- */}
<section className="mb-10">
<SectionTitle eyebrow="Forma" title="Elevação, borda de dado, pílula">
Card usa a pilha de sombra + anel de 1px. Tabela e grade usam borda
REAL — ali a linha é informação, não decoração. Nenhum canto vivo em
elemento interativo.
</SectionTitle>
<div className="grid gap-4 md:grid-cols-3">
<div className="rounded-card bg-paper p-5 elev-lattice">
<p className="font-mono text-app-eyebrow uppercase text-stone">
elev-lattice
</p>
<p className="mt-2 text-app-body text-lichen">
Pilha de 4% em 5 camadas + anel. Substitui a borda.
</p>
</div>
<div className="rounded-card bg-paper p-5 data-border">
<p className="font-mono text-app-eyebrow uppercase text-stone">
data-border
</p>
<p className="mt-2 text-app-body text-lichen">
1px sólido, zero sombra. Tabela, grade, carta de controle.
</p>
</div>
<div className="flex flex-col items-start gap-3 rounded-card bg-paper p-5 elev-lattice">
<p className="font-mono text-app-eyebrow uppercase text-stone">
Par de botões
</p>
<div className="flex gap-2">
<button type="button" className="btn btn-fill btn-sm">
Validar ficha
</button>
<button type="button" className="btn btn-outline btn-sm">
Cancelar
</button>
</div>
<span className="font-mono text-[10px] text-stone">
preenchido = Forest Ink, nunca o acento
</span>
</div>
</div>
</section>

<SectionTitle
eyebrow="Componentes"
title="Primitivos herdados"
>
Ainda no desenho anterior — repintados pela camada de compat, refinados
por arquétipo em T-87/T-89.
</SectionTitle>

<section className="mt-6 rounded-lg border border-subtle bg-white p-5 elev-lattice">
<h2 className="text-base font-bold text-forest-ink">
StatusBadge — 14 status
</h2>
<p className="text-app-label text-lichen mt-1 mb-4">
4 tons: success (6), attention (3), danger (3), neutral (2).
</p>
<div className="flex flex-wrap gap-2">
{ALL_STATUS.map((s) => (
<StatusBadge key={s} status={s} />
))}
</div>
</section>

<section className="mt-6 rounded-lg border border-subtle bg-white p-5 elev-lattice">
<h2 className="text-base font-bold text-forest-ink">
TipBasic — tooltip camada-1
</h2>
<p className="text-app-label text-lichen mt-1 mb-4">
Hover (ou focus via Tab) sobre o trigger para revelar o balão
escuro <code className="text-accent-700">#2E2E2E</code>.
</p>
<div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-forest-ink">
<TipBasic
label="GC"
text="Grau de Compactação — relação entre densidade aferida em campo e densidade de referência de laboratório."
/>
<TipBasic
label="Tipo de ligante"
text="Classifica a nota fiscal: CAP tradicional, ligante modificado (polímero) ou outro."
/>
<TipBasic
label="Ensaios anexos"
text="Documentos PDF anexados à NF-e para rastreabilidade laboratorial."
/>
</div>
</section>

<section className="mt-6 rounded-lg border border-subtle bg-white p-5 elev-lattice">
<h2 className="text-base font-bold text-forest-ink">
CalcPopover — memória de cálculo camada-2
</h2>
<p className="text-app-label text-lichen mt-1 mb-4">
Cada trigger abaixo consome um <code className="text-accent-700">
CalcResultado</code> direto do motor T-14. Clique (ou Enter/Space)
para abrir o card; Escape ou clique fora fecha.
</p>
<ul className="space-y-3 text-forest-ink">
<li className="flex flex-wrap items-center gap-2">
<span className="text-app-body text-lichen w-44">
Teor real (lote 100t, CAP 5.200kg):
</span>
<CalcPopover
{...teorReal({ massaCap: 5_200, massaTotal: 100_000 })}
/>
</li>
<li className="flex flex-wrap items-center gap-2">
<span className="text-app-body text-lichen w-44">
Tolerância teor (proj 5,0% / afer 5,5%):
</span>
<CalcPopover {...TOL_FORA.calc} />
<StatusBadge status={TOL_FORA.status} />
</li>
<li className="flex flex-wrap items-center gap-2">
<span className="text-app-body text-lichen w-44">
Tolerância teor (proj 5,0% / afer 5,18%):
</span>
<CalcPopover {...TOL_OK.calc} />
<StatusBadge status={TOL_OK.status} />
</li>
<li className="flex flex-wrap items-center gap-2">
<span className="text-app-body text-lichen w-44">
Balanço CAP (teor 5,0%, 100t):
</span>
<CalcPopover
{...balancoMassaCAP({
massaTotal: 100_000,
teorProjeto: 5.0,
massaCapInformada: 5_200,
})}
/>
</li>
<li className="flex flex-wrap items-center gap-2">
<span className="text-app-body text-lichen w-44">
Produtividade (100t em 8h):
</span>
<CalcPopover
{...produtividade({ massaTotal: 100_000, duracaoHoras: 8 })}
/>
<span className="text-app-label text-lichen">
(sem norma — badge omitido)
</span>
</li>
</ul>
</section>

<section className="mt-6">
<h2 className="text-base font-bold text-forest-ink mb-3">
KpiCard — indicadores
</h2>
<div className="grid grid-cols-2 gap-4 md:grid-cols-4">
<KpiCard
label="Massa produzida"
value="1.245"
unidade="t"
tendencia={{ direcao: "up", delta: "+12%" }}
/>
<KpiCard
label="Taxa de NC"
value="3,2%"
tendencia={{
direcao: "up",
delta: "+0,4 p.p.",
comparacao: "vs. semana anterior",
positiva: false,
}}
/>
<KpiCard
label="Teor médio CAP"
value="5,18%"
tendencia={{ direcao: "flat", delta: "0%" }}
/>
<KpiCard
label="Produtividade"
value="12,5"
unidade="t/h"
tendencia={{ direcao: "down", delta: "-3%" }}
/>
</div>
</section>

<section className="mt-6">
<h2 className="text-base font-bold text-forest-ink mb-3">
DataTable — tabela clicável
</h2>
<DataTable
columns={NFE_COLS}
rows={NFE_ROWS}
rowKey={(r) => r.id}
onRowClick={(r) => alert(`Abrir NF-e ${r.numero}`)}
/>
</section>

<section className="mt-6">
<h2 className="text-base font-bold text-forest-ink mb-3">
FormPanel — painel expansível
</h2>
<FormPanel
title="Nova NF-e"
subtitle="Campos obrigatórios marcados com *"
ctaLabel="+ Nova NF-e"
>
<div className="grid grid-cols-2 gap-4">
<label className="flex flex-col gap-1">
<span className="text-app-label uppercase text-lichen">
Número *
</span>
<input
type="text"
className="rounded-md border border-subtle bg-paper px-3 py-2 text-app-body"
placeholder="NF-0001"
/>
</label>
<label className="flex flex-col gap-1">
<span className="text-app-label uppercase text-lichen">
Fornecedor *
</span>
<input
type="text"
className="rounded-md border border-subtle bg-paper px-3 py-2 text-app-body"
placeholder="Petrobras"
/>
</label>
</div>
</FormPanel>
</section>

<section className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
<div>
<h2 className="text-base font-bold text-forest-ink mb-3">
Dropzone — upload de PDF
</h2>
<Dropzone
label="Solte o XML/PDF da NF-e aqui"
hint="Máx 5 MB · Aceita: application/pdf, application/xml"
accept="application/pdf,application/xml"
multiple
/>
</div>

<div>
<h2 className="text-base font-bold text-forest-ink mb-3">
SegmentedControl — etapa do ensaio
</h2>
<div className="rounded-lg border border-subtle bg-white p-4 elev-lattice">
<p className="text-app-label text-lichen mb-3">
Valor atual: <code className="text-accent-700">{etapa}</code>
</p>
<SegmentedControl
ariaLabel="Etapa do ensaio"
options={[
{ value: "usinagem", label: "Usinagem" },
{ value: "pista", label: "Aplicação em pista" },
]}
value={etapa}
onChange={(v) => setEtapa(v)}
/>
</div>
</div>
</section>

<p className="mt-6 text-app-label">
<Link href="/home" className="text-accent-700 underline">
/home
</Link>
</p>
</main>
);
}
