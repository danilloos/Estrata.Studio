"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { devolverFichasEmLoteAction } from "./actions";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatDate } from "@/lib/domain/format";
import { CONFORMIDADES, CONFORMIDADE_LABEL, isConformidade } from "@/lib/ficha/conformidade";
import { feLabel } from "@/lib/domain/ficha_catalogo";
import {
FICHA_STATUS_FILTER_VALUES,
FICHA_STATUS_LABEL,
isFichaStatusFilterValue,
type FichaListRow,
type FichaStatusFilterValue,
} from "@/lib/ficha/schema";
import {
CATEGORIAS,
CATEGORIA_LABEL,
SUBGRUPOS_ASFALTO,
SUBGRUPO_LABEL,
categoriaDaFamilia,
subgrupoDeAsfalto,
type Categoria,
type SubgrupoAsfalto,
} from "@/lib/ficha/categorias";

/**
 * FichasListagem (T-40.0)
 *
 * DataTable com filtros (categoria, subgrupo de asfalto, status...) e linhas
 * clicáveis. Click na linha navega para `/fichas/[id]` (detalhe denso).
 *
 * Colunas (espelham FichaListRow + spec T-40):
 * Identificação | Categoria | FE | Obra/Estaca | Data ensaio | Status
 *
 * - Identificação: unique_id (FE17-2026-000001) ou fallback "Sem ID".
 * - Categoria: Asfalto, Concreto ou Solos e Agregados; em asfalto, mais o subgrupo.
 * - FE: fe_code (FE17, FE20, etc.).
 * - Obra/Estaca: concatena obra + estaca_km.
 * - Data ensaio: dd/mm/aaaa.
 * - Status: StatusBadge pré-computado server-side (badge_status).
 *
 * A categoria vem da URL (`?categoria=`): a página do servidor lê o parâmetro e
 * a troca de categoria navega para a nova URL (a página traz do banco o que a
 * categoria pede, como as moldagens do Concreto). Os outros filtros são
 * client-side; `initialFilters` (status, conformidade, rodovia) só dá o valor inicial.
 */
export interface FichasListagemProps {
rows: FichaListRow[];
/** T-234: quem valida (admin ou gestor da obra) pode devolver fichas em ensaio em lote. */
podeDevolver?: boolean;
/**
* 0227: lista do laboratório. Traz as obras da concessão dele (nome vindo da visão mínima): a coluna "Obra" mostra o
* nome e ganha o filtro por obra. Sem esta propriedade a lista é a de sempre (a fila "Aguardando validação" é do escritório).
*/
obrasLaboratorio?: readonly { id: string; nome: string }[];
/** Categoria pedida na URL; sem ela, "Todas". */
categoria?: Categoria | null;
/** Subgrupo de asfalto inicial (vem do `?familia=ligantes` antigo). */
subgrupoInicial?: SubgrupoAsfalto | null;
/** Seção própria da categoria (as moldagens do Concreto), entre a escolha de categoria e as fichas. */
children?: ReactNode;
/**
* Filtros vindos da URL (searchParams). Quando definidos, mesclam com
* o estado local do SegmentedControl — ex.: `?status=validado` pré-seleciona
* o filtro de status para "validado" no mount.
*/
initialFilters?: {
status?: FichaStatusFilterValue | null;
conformidade?: string | null;
rodovia?: string | null;
};
}

const CATEGORIA_OPTIONS = [
{ value: "todos", label: "Todas" },
...CATEGORIAS.map((c) => ({ value: c, label: CATEGORIA_LABEL[c] })),
];

const SUBGRUPO_OPTIONS = [
{ value: "todos", label: "Todos" },
...SUBGRUPOS_ASFALTO.map((s) => ({ value: s, label: SUBGRUPO_LABEL[s] })),
];

/** "Asfalto · Pista"; as outras categorias só o nome. */
function rotuloCategoria(r: FichaListRow): string {
const categoria = categoriaDaFamilia(r.familia);
if (!categoria) return r.familia;
return categoria === "asfalto"
? `${CATEGORIA_LABEL[categoria]} · ${SUBGRUPO_LABEL[subgrupoDeAsfalto(r.familia, r.fe_code)]}`
: CATEGORIA_LABEL[categoria];
}

/** T-234: "todas" + as três conformidades canônicas. */
const CONFORMIDADE_OPTIONS = [
{ value: "todas", label: "Todas" },
...CONFORMIDADES.map((c) => ({ value: c, label: CONFORMIDADE_LABEL[c] })),
];

const STATUS_OPTIONS = FICHA_STATUS_FILTER_VALUES.map((s) => ({
value: s,
label: s === "todos" ? "Todos" : FICHA_STATUS_LABEL[s],
}));

export function FichasListagem({ rows, categoria = null, subgrupoInicial = null, initialFilters, podeDevolver = false, obrasLaboratorio, children }:FichasListagemProps) {
const router = useRouter();
const [filtroObra, setFiltroObra] = useState<string>("todas");
const nomeDaObra = (r: FichaListRow) => obrasLaboratorio?.find((o) => o.id === r.obra_id)?.nome ?? r.obra;
const [filtroSubgrupo, setFiltroSubgrupo] = useState<string>(subgrupoInicial ?? "todos");
const [filtroStatus, setFiltroStatus] = useState<string>(
initialFilters?.status ?? "todos"
);

const [filtroConformidade, setFiltroConformidade] = useState<string>(
initialFilters?.conformidade && isConformidade(initialFilters.conformidade) ? initialFilters.conformidade : "todas"
);
const [filtroRodovia, setFiltroRodovia] = useState<string>(initialFilters?.rodovia ?? "todas");

// T-234: rodovias presentes nas próprias fichas (sem cadastro à parte).
const rodovias = useMemo(
() => [...new Set(rows.map((r) => r.rodovia).filter((x): x is string => !!x))].sort(),
[rows]
);
// Fila de aprovação: fichas em ensaio esperam a validação do gestor.
const aguardandoValidacao = useMemo(() => rows.filter((r) => r.status === "em_ensaio").length, [rows]);

const filtered = useMemo(() => {
return rows.filter((r) => {
if (categoria && categoriaDaFamilia(r.familia) !== categoria) return false;
if (categoria === "asfalto" && filtroSubgrupo !== "todos" && subgrupoDeAsfalto(r.familia, r.fe_code) !== filtroSubgrupo) return false;
if (filtroStatus !== "todos" && r.status !== filtroStatus) return false;
if (filtroConformidade !== "todas" && r.conformidade !== filtroConformidade) return false;
if (filtroRodovia !== "todas" && r.rodovia !== filtroRodovia) return false;
if (filtroObra !== "todas" && r.obra_id !== filtroObra) return false;
return true;
});
}, [rows, categoria, filtroSubgrupo, filtroStatus, filtroConformidade, filtroRodovia, filtroObra]);

const [marcadas, setMarcadas] = useState<ReadonlySet<string>>(new Set());
const [abrirMotivo, setAbrirMotivo] = useState(false);
const [motivo, setMotivo] = useState("");
const [resultado, setResultado] = useState<string | null>(null);
const [erro, setErro] = useState<string | null>(null);
const [pendente, startTransition] = useTransition();

// Só some da seleção o que ainda existe na lista (filtro/refresh).
const idsEmEnsaio = useMemo(
() => new Set(rows.filter((r) => r.status === "em_ensaio").map((r) => r.id)),
[rows]
);
const marcadasValidas = [...marcadas].filter((id) => idsEmEnsaio.has(id));

function alternar(id: string) {
setMarcadas((prev) => {
const n = new Set(prev);
if (n.has(id)) n.delete(id);
else n.add(id);
return n;
});
}

function confirmarDevolucao() {
const fd = new FormData();
for (const id of marcadasValidas) fd.append("fichaIds", id);
fd.set("justificativa", motivo.trim());
setErro(null);
startTransition(async () => {
const r = await devolverFichasEmLoteAction(null, fd);
if (!r || !r.ok) {
setErro(r?.error ?? "Falha ao devolver as fichas.");
return;
}
const ok = `${r.devolvidas} ${r.devolvidas === 1 ? "ficha devolvida para correção" : "fichas devolvidas para correção"}`;
const falha = r.falhas.length
? ` · ${r.falhas.length} não devolvida${r.falhas.length === 1 ? "" : "s"}: ${r.falhas.map((f) => f.error).join(" / ")}`
: "";
setResultado(ok + falha);
setMarcadas(new Set());
setAbrirMotivo(false);
setMotivo("");
router.refresh();
});
}

const columns: DataTableColumn<FichaListRow>[] = useMemo(
() => [
...(podeDevolver
? [
{
key: "sel",
header: "",
width: "40px",
render: (r: FichaListRow) =>
r.status === "em_ensaio" ? (
<input
type="checkbox"
data-testid={`ficha-sel-${r.id}`}
aria-label={`Selecionar ${r.codigo_exibicao ?? r.unique_id ?? "ficha"}`}
checked={marcadas.has(r.id)}
onChange={() => alternar(r.id)}
onClick={(e) => e.stopPropagation()}
onKeyDown={(e) => e.stopPropagation()}
className="h-4 w-4"
/>
) : null,
},
]
: []),
{
key: "codigo_exibicao",
header: "Identificação",
render: (r) => (
<span title={r.unique_id ? `ref. interna: ${r.unique_id}` : undefined}>
{r.codigo_exibicao ?? r.unique_id ?? "Sem ID"}
</span>
),
width: "180px",
},
{
key: "categoria",
header: "Categoria",
accessor: rotuloCategoria,
width: "180px",
},
{
key: "fe_code",
header: "FE",
accessor: (r) => feLabel(r.fe_code),
width: "260px",
},
{
key: "obra",
header: obrasLaboratorio ? "Obra" : "Obra / Estaca",
accessor: (r) => (obrasLaboratorio ? nomeDaObra(r) : `${r.obra} · ${r.estaca_km}`),
},
{
key: "data_ensaio",
header: "Data ensaio",
accessor: (r) => formatDate(r.data_ensaio),
width: "120px",
},
{
key: "conformidade",
header: "Conformidade",
width: "140px",
accessor: (r) => CONFORMIDADE_LABEL[r.conformidade] ?? "—",
},
{
key: "status",
header: "Status",
width: "140px",
render: (r) => <StatusBadge status={r.badge_status} />,
},
],
// eslint-disable-next-line react-hooks/exhaustive-deps
[podeDevolver, marcadas, obrasLaboratorio]
);

const hasFilter =
categoria !== null || filtroStatus !== "todos" || filtroConformidade !== "todas" || filtroRodovia !== "todas" || filtroObra !== "todas";
const filaAtiva = filtroStatus === "em_ensaio";

return (
<div className="space-y-4" data-testid="ficha-listagem">
<div className="flex items-center gap-3 flex-wrap">
<SegmentedControl
options={CATEGORIA_OPTIONS}
value={categoria ?? "todos"}
onChange={(v) => {
setFiltroSubgrupo("todos");
router.push(v === "todos" ? "/fichas" : `/fichas?categoria=${v}`, { scroll: false });
}}
ariaLabel="Filtrar por categoria"
/>
{categoria === "asfalto" && (
<SegmentedControl
options={SUBGRUPO_OPTIONS}
value={filtroSubgrupo}
onChange={(v) => setFiltroSubgrupo(v)}
ariaLabel="Filtrar por subgrupo"
/>
)}
</div>

{children}

<div className="flex items-center justify-between gap-3 flex-wrap">
<h2 className="font-sans font-bold text-forest-ink text-base">
Fichas registradas{" "}
<span className="text-lichen font-semibold text-app-body ml-1">
({filtered.length} {filtered.length === 1 ? "registro" : "registros"})
</span>
</h2>
<div className="flex items-center gap-3 flex-wrap">
{obrasLaboratorio && (
<label className="text-app-label text-lichen flex items-center gap-2">
Obra
<select
value={filtroObra}
onChange={(e) => setFiltroObra(e.target.value)}
data-testid="ficha-filtro-obra"
className="border border-subtle rounded px-2 py-1 bg-paper text-forest-ink"
>
<option value="todas">todas</option>
{obrasLaboratorio.map((o) => (
<option key={o.id} value={o.id}>
{o.nome}
</option>
))}
</select>
</label>
)}
{!obrasLaboratorio && (
<button
type="button"
onClick={() => setFiltroStatus(filaAtiva ? "todos" : "em_ensaio")}
aria-pressed={filaAtiva}
data-testid="ficha-fila-aprovacao"
className={
filaAtiva
? "btn btn-fill btn-sm"
: "btn btn-sm"
}
>
Aguardando validação ({aguardandoValidacao})
</button>
)}
<SegmentedControl
options={STATUS_OPTIONS}
value={filtroStatus}
onChange={(v) => {
// Aceita apenas valores canônicos; "todos" passa direto.
if (isFichaStatusFilterValue(v)) {
setFiltroStatus(v);
}
}}
ariaLabel="Filtrar por status"
/>
<SegmentedControl
options={CONFORMIDADE_OPTIONS}
value={filtroConformidade}
onChange={(v) => setFiltroConformidade(v)}
ariaLabel="Filtrar por conformidade"
/>
<label className="text-app-label text-lichen flex items-center gap-2">
Rodovia
<select
value={filtroRodovia}
onChange={(e) => setFiltroRodovia(e.target.value)}
className="border border-subtle rounded px-2 py-1 bg-paper text-forest-ink"
>
<option value="todas">todas</option>
{rodovias.map((rod) => (
<option key={rod} value={rod}>
{rod}
</option>
))}
</select>
</label>
</div>
</div>

{resultado && (
<p role="status" data-testid="ficha-devolver-resultado" className="text-app-body text-forest-ink">
{resultado}
</p>
)}
{marcadasValidas.length > 0 && (
<div
data-testid="ficha-devolver-barra"
className="rounded-md border border-sage bg-hover-row p-3 space-y-2"
>
<div className="flex items-center justify-between gap-3 flex-wrap">
<span className="text-app-body text-forest-ink">
{marcadasValidas.length} {marcadasValidas.length === 1 ? "ficha selecionada" : "fichas selecionadas"}
</span>
{!abrirMotivo && (
<button
type="button"
data-testid="ficha-devolver-abrir"
onClick={() => setAbrirMotivo(true)}
className="rounded-md border border-forest-ink px-3 py-1.5 text-app-body font-semibold text-forest-ink"
>
Devolver para correção
</button>
)}
</div>
{abrirMotivo && (
<div className="space-y-2">
<label className="block text-app-body text-forest-ink" htmlFor="ficha-devolver-motivo">
Motivo (obrigatório, mínimo 20 caracteres). Vale para todas as fichas selecionadas.
</label>
<textarea
id="ficha-devolver-motivo"
data-testid="ficha-devolver-motivo"
value={motivo}
onChange={(e) => setMotivo(e.target.value)}
rows={3}
maxLength={2000}
className="w-full rounded-md border border-sage p-2 text-app-body"
/>
{erro && <p role="alert" className="text-app-body text-red-700">{erro}</p>}
<div className="flex gap-2">
<button
type="button"
data-testid="ficha-devolver-confirmar"
disabled={pendente || motivo.trim().length < 20}
onClick={confirmarDevolucao}
className="rounded-md bg-accent-700 px-3 py-1.5 text-app-body font-semibold text-paper disabled:opacity-50"
>
{pendente ? "Devolvendo…" : "Confirmar devolução"}
</button>
<button
type="button"
onClick={() => setAbrirMotivo(false)}
className="rounded-md px-3 py-1.5 text-app-body text-forest-ink"
>
Cancelar
</button>
</div>
</div>
)}
</div>
)}

<DataTable
columns={columns}
rows={filtered}
rowKey={(r) => r.id}
onRowClick={(r) => router.push(`/fichas/${r.id}`)}
emptyMessage={
hasFilter
? "Nenhuma ficha com os filtros selecionados."
: "Nenhuma ficha cadastrada. Use o formulário acima."
}
testId="ficha-data-table"
/>
</div>
);
}
