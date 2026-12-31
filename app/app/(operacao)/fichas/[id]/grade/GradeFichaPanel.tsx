"use client";

import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { urlLoginDeVolta } from "@/components/shell/AvisoSessaoExpirada";
import { useMemo, useState, useCallback, useRef, useEffect, useTransition } from "react";
import Link from "next/link";
import clsx from "clsx";
import { GradeFicha } from "./GradeFicha";
import { GradeSidebar } from "@/components/fichas/GradeSidebar";
import { GradeGraficoGranulometria } from "@/components/fichas/GradeGraficoGranulometria";
import { CurvaResistencia } from "@/components/concreto/CurvaResistencia";
import { classeCimento } from "@/lib/domain/concreto/curva_resistencia";
import { pontosGranulometria } from "@/lib/domain/ficha_catalogo/FE09_granulometria_agregados";
import { EquipamentosDaFicha } from "../EquipamentosDaFicha";
import { AssinaturaDoLaudo, type AssinaturaDoLaudoProps } from "../AssinaturaDoLaudo";
import { GradeActionBar } from "@/components/fichas/GradeActionBar";
import { useFichaAutoSave, type UseFichaAutoSaveOptions } from "@/lib/hooks/useFichaAutoSave";
import { updateFichaBodyAction, updateFichaLoteAction, updateFichaTracoAction } from "./actions";
import { SeletorLote, type LoteOpcao } from "@/components/fichas/SeletorLote";
import { DensidadeMaximaRef } from "@/components/fichas/DensidadeMaximaRef";
import { inputClsPaper } from "@/components/ui/inputCls";
import { getSpec, calcular, validar, comDefaultsDeSelect } from "@/lib/domain/ficha_catalogo/_helpers";
import { FICHA_STATUS_LABEL, isFichaStatusTerminal, feLigaLote, feLigaTraco, tituloDoMotivo } from "@/lib/ficha/status";
import type { FillPattern } from "@/lib/hooks/useFillHandle";
import type { FichaDetalheRow, FichaVersaoRow } from "@/lib/ficha/schema";
import { aplicarGmm, CAMPO_GMM, exigeMotivoGmm, GMM_MANUAL, resolverGmm, situacaoDaOrigem, type GmmOpcao } from "@/lib/ficha/gmm_ref";
import { aplicarFe02Ref, valoresDaOpcaoFe02, type Fe02Opcao } from "@/lib/ficha/fe02_ref";

/**
 * GradeFichaPanel (T-40.B Phase 1) — Wrapper client da GradeFicha.
 *
 * Orquestra:
 * - Estado local de valores (`atributos` + `resultado_bruto`) inicializado
 * a partir da `ficha` server-side.
 * - `useFichaAutoSave` para debounce 1500ms → `updateFichaBodyAction`.
 * - Recálculo live (`calcular(spec, valores)` + `validar(spec, valores)`)
 * para feedback imediato na UI.
 * - Toolbar com status badge + auto-save indicator.
 *
 * **Single source of truth:** cliente mantém inputs como estado local;
 * servidor recalcula `resultado_calc` no `updateFichaBodyAction` para
 * garantir snapshot único persistido (defense in depth).
 */
export interface GradeFichaPanelProps {
  /** Equipamentos vinculados à ficha (ficha_equipamento, 0045) — seção
   *  read-only no corpo do painel. */
  equipamentos?: readonly import("@/lib/ficha/queries").FichaEquipamentoRow[];
readonly ficha: FichaDetalheRow;
/**
* True quando o usuário corrente pode transitar a ficha para `validado`
* (computado server-side em `page.tsx` via `resolveUserContext` +
* `podeTransitarFichaComRole`). Repassado para `<GradeSidebar>` ocultar o
* botão Validar quando false.
*
* **T-40.B Phase 2b (2026-08-04).**
*/
readonly podeValidar?: boolean;
/** T-200: a FE tem modelo de Excel (computado em page.tsx). */
readonly excelDisponivel?: boolean;
/**
* Versões históricas da ficha (timeline de auditoria). Consumido pela
* action bar (T-40.B Phase 2c) no botão "Ver histórico" para renderizar
* `<GradeHistoricoModal>`.
*
* Opcional — quando ausente (e.g., testes isolados do GradeFicha), o
* botão histórico exibe mensagem "sem versões".
*
* **T-40.B Phase 2c (2026-08-05).**
*/
readonly versoes?: readonly FichaVersaoRow[];
/**
* Limites de aceite configuráveis (T-91) já achatados em `lim_*`,
* resolvidos server-side (`getLimitesFichaFlatValues`) e mesclados no
* recálculo live — populado para as FEs com gate configurável (FE20, FE19,
* FE02, FE22, FE33 — ver `lib/limite_aceite/ficha_gates.ts`).
* Vazio `{}` para as demais FEs (sem-op no `calcular`/`validar`).
*/
readonly limitesConfig?: Readonly<Record<string, number>>;
/**
* S3a.4: atributos de projeto herdados do traço (`projeto_dosagem_id`),
* resolvidos server-side. Vencem o valor digitado e aparecem travados.
*/
readonly valoresProjeto?: Readonly<Record<string, number>>;
/**
* T-245: campos de `resultado_bruto` herdados do traço (curva de projeto da FE20),
* resolvidos server-side. Vencem o digitado e a tabela aparece travada.
*/
readonly brutoProjeto?: Readonly<Record<string, unknown>>;
/**
* S3b.3: FE02 validadas da obra, para a FE04 escolher a referência
* (`fe02_ref_id`). Só FE04 usa; o escolhido trava dens/umidade de referência.
*/
readonly fe02Opcoes?: readonly Fe02Opcao[];
/**
* DECISÃO-58: a FE02 gravada na ficha não vale mais (excluída, não validada,
* outra obra). A ligação já vem solta e os dois valores ficam destravados.
*/
readonly fe02RefInvalida?: boolean;
/** T-227 S4.8: lotes de usinagem da obra da ficha (só FE20/FE22 mostram o seletor). */
readonly lotesOpcoes?: readonly LoteOpcao[];
/** DECISÃO-474: ensaios de densidade máxima validados da obra (só as fichas que usam o valor). `null` = a leitura falhou. */
readonly gmmOpcoes?: readonly GmmOpcao[] | null;
/** DECISÃO-474: misturas (traços) da concessão, para as fichas de mistura asfáltica. */
readonly tracosOpcoes?: readonly { readonly id: string; readonly rotulo: string }[];
/** 0227: botão Descartar só para quem pode (o laboratório, só no próprio rascunho). Padrão: como antes. */
readonly podeDescartar?: boolean;
/** 0227: destinos de status que `podeTransitarFicha` aceita (laboratório). Sem a lista, vale a máquina de estados. */
readonly destinosPermitidos?: readonly string[];
/** 0227 (DECISÃO-373): o laboratório escolhe o lote só na ficha que ele abriu (`podeLigarEquipamentoLote`). Padrão: como antes. */
readonly loteEditavel?: boolean;
/** 0227: sem baixar a ficha (o laboratório continua sem exportar). Padrão: como antes. */
readonly exportDisponivel?: boolean;
/** 0228: o laboratório só navega em /fichas e /perfil; o atalho da NF-e vira texto. Padrão: link como antes. */
readonly soLaboratorio?: boolean;
/** 0259: situação da assinatura do laudo. */
readonly assinatura?: Pick<AssinaturaDoLaudoProps, "situacao" | "podeResolver">;
}

const EMPTY_FE02: readonly Fe02Opcao[] = [];
const EMPTY_LOTES: readonly LoteOpcao[] = [];
const EMPTY_GMM: readonly GmmOpcao[] = [];
const EMPTY_TRACOS: readonly { readonly id: string; readonly rotulo: string }[] = [];

const EMPTY_VALORES_PROJETO: Readonly<Record<string, number>> = {};
const EMPTY_BRUTO_PROJETO: Readonly<Record<string, unknown>> = {};

const numeroOuNulo = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function GradeFichaPanel({
ficha,
podeValidar = false,
excelDisponivel = true,
versoes,
equipamentos,
limitesConfig = {},
valoresProjeto: valoresTraco = EMPTY_VALORES_PROJETO,
brutoProjeto = EMPTY_BRUTO_PROJETO,
fe02Opcoes = EMPTY_FE02,
fe02RefInvalida = false,
lotesOpcoes = EMPTY_LOTES,
gmmOpcoes,
tracosOpcoes = EMPTY_TRACOS,
podeDescartar = true,
destinosPermitidos,
loteEditavel = true,
exportDisponivel = true,
soLaboratorio = false,
assinatura,
}: GradeFichaPanelProps) {
// T-214 D2: leitor ve a grade como ficha terminal (somente leitura).
const podeEscrever = usePodeEscrever();
const isTerminal = isFichaStatusTerminal(ficha.status) || !podeEscrever;
const specBase = getSpec(ficha.fe_code, ficha.variante ?? undefined);
// S3b.3: FE02 de referência da FE04 (escolha do usuário) e valores que ela trava.
const ehFe04 = ficha.fe_code === "FE04";
const [fe02RefId, setFe02RefId] = useState<string>(
!fe02RefInvalida && typeof ficha.atributos?.fe02_ref_id === "string" ? (ficha.atributos.fe02_ref_id as string) : ""
);
// T-227 S4.8: lote de usinagem da ficha (FE20/FE22), gravado na hora da escolha.
const [loteId, setLoteId] = useState<string>(ficha.lote_usinagem_id ?? "");
const [loteErro, setLoteErro] = useState<string | null>(null);
const [lotePendente, setLotePendente] = useState(false);
// Último lote CONFIRMADO pelo servidor: o rollback volta para ele, não para o valor da closure.
const loteConfirmado = useRef<string>(ficha.lote_usinagem_id ?? "");
// Ressincroniza quando o servidor manda outro lote (revalidação); não atropela uma action em curso.
const lotePendenteRef = useRef(false);
useEffect(() => {
if (lotePendenteRef.current) return;
const doServidor = ficha.lote_usinagem_id ?? "";
loteConfirmado.current = doServidor;
setLoteId(doServidor);
}, [ficha.lote_usinagem_id]);
const escolherLote = useCallback(
async (id: string) => {
setLoteId(id);
setLoteErro(null);
setLotePendente(true);
lotePendenteRef.current = true;
try {
const r = await updateFichaLoteAction(ficha.id, id || null);
if (r.ok) {
loteConfirmado.current = id;
} else {
setLoteId(loteConfirmado.current);
setLoteErro(r.error);
}
} finally {
lotePendenteRef.current = false;
setLotePendente(false);
}
},
[ficha.id]
);
const fe02Sel = ehFe04 ? fe02Opcoes.find((o) => o.id === fe02RefId) : undefined;
const valoresProjeto = useMemo(
() => ({ ...valoresTraco, ...valoresDaOpcaoFe02(fe02Sel) }),
[valoresTraco, fe02Sel]
);
// S3a.4: campo herdado do traço fica travado, com a origem no tooltip.
const specTravada = useMemo(() => {
if (!specBase || (Object.keys(valoresProjeto).length === 0 && Object.keys(brutoProjeto).length === 0)) return specBase;
return {
...specBase,
// T-245: curva de projeto do traço trava a tabela correspondente de resultado_bruto.
resultado_bruto: specBase.resultado_bruto.map((c) =>
c.name in brutoProjeto
? {
...c,
travado: true as const,
tooltip: [c.tooltip, "Curva do projeto de dosagem (travado). Para mudar, edite o traço."].filter(Boolean).join(" "),
}
: c
),
atributos: specBase.atributos.map((c) =>
c.name in valoresProjeto
? {
...c,
travado: true as const,
tooltip: [
c.tooltip,
fe02Sel && (c.name === "dens_seca_max_ref" || c.name === "umidade_otima_ref")
? `Valor da FE02 ${fe02Sel.codigo} (travado). Para mudar, escolha outra FE02.`
: "Valor do projeto de dosagem (travado). Para mudar, edite o traço.",
].filter(Boolean).join(" "),
}
: c
),
};
}, [specBase, valoresProjeto, brutoProjeto]);

// Fill handle pattern — estado lifted (T-40.B Phase 2b).
// GradeFichaPanel é o owner; GradeFicha + sub-tabelas only read + forward.
const [fillPattern, setFillPattern] = useState<FillPattern>("copy");

// Estado local — fonte de verdade para inputs editáveis. Defaults de select
// do catálogo entram no estado (a célula já os exibe) para que recálculo e
// auto-save os vejam (SPECS §Qualidade-Formulas-R3, revisão final T-187).
const [atributos, setAtributos] = useState<Record<string, unknown>>(
() => ({
...comDefaultsDeSelect(specTravada?.atributos ?? [], ficha.atributos ?? {}),
...valoresProjeto,
...(fe02RefInvalida ? { fe02_ref_id: null } : {}),
})
);
const [resultadoBruto, setResultadoBruto] = useState<Record<string, unknown>>(
() => ({ ...comDefaultsDeSelect(specTravada?.resultado_bruto ?? [], ficha.resultado_bruto ?? {}), ...brutoProjeto })
);

// DECISÃO-474: a densidade máxima do ensaio vale na conta, no que é gravado e na célula. Ficha encerrada fica com o valor dela.
const campoGmm = gmmOpcoes === undefined ? undefined : CAMPO_GMM[ficha.fe_code];
const gmmViva = campoGmm !== undefined && !isFichaStatusTerminal(ficha.status);
const tracoId = ficha.projeto_dosagem_id ?? null;
const gmmRefId = typeof atributos.gmm_ref_id === "string" && atributos.gmm_ref_id ? atributos.gmm_ref_id : null;
const gmm = useMemo(
() => (gmmViva ? resolverGmm(gmmRefId, tracoId, gmmOpcoes ?? EMPTY_GMM) : ({ opcao: null, modo: "livre", invalida: false } as const)),
[gmmViva, gmmRefId, tracoId, gmmOpcoes]
);
const brutoComGmm = useMemo(
() => (gmm.opcao ? { ...resultadoBruto, ...aplicarGmm(ficha.fe_code, gmm).bruto } : resultadoBruto),
[gmm, resultadoBruto, ficha.fe_code]
);
// O ensaio que chegou sozinho deixou de valer e nenhum outro assumiu: avisa enquanto o valor na tela ainda é o dele.
const gmmOrfa =
  gmmViva && gmm.modo === "livre" && Boolean(ficha.atributos?.gmm_ref_origem_id) &&
  numeroOuNulo(resultadoBruto[campoGmm]) === numeroOuNulo(ficha.resultado_bruto?.[campoGmm]);
// Lista não lida: o valor que veio de um ensaio continua travado, para ninguém trocar sem ver a origem.
const gmmTravada = gmm.opcao !== null || (gmmViva && gmmOpcoes === null && gmmRefId !== GMM_MANUAL && Boolean(ficha.atributos?.gmm_ref_origem_id));
const spec = useMemo(() => {
if (!specTravada || !campoGmm || !gmmTravada) return specTravada;
return {
...specTravada,
resultado_bruto: specTravada.resultado_bruto.map((c) =>
c.name === campoGmm
? {
...c,
travado: true as const,
tooltip: [c.tooltip, `Valor do ensaio ${gmm.opcao?.codigo ?? "de densidade máxima"} (travado). Para mudar, use a caixa Densidade máxima da mistura.`].filter(Boolean).join(" "),
}
: c
),
};
}, [specTravada, campoGmm, gmmTravada, gmm]);
const escolherGmm = useCallback(
(refId: string | null, motivo: string | null) => {
// Ao digitar, o campo abre com o valor que estava valendo.
if (campoGmm && refId === GMM_MANUAL && gmm.opcao) {
const valor = gmm.opcao.gmm;
setResultadoBruto((prev) => ({ ...prev, [campoGmm]: valor }));
}
setAtributos((prev) => ({ ...prev, gmm_ref_id: refId, gmm_ref_motivo: motivo }));
},
[campoGmm, gmm]
);

// Auto-save com debounce.
// Cast da action para o tipo genérico esperado pelo hook — o contrato
// (FormData → { ok, versao?, error? }) é satisfeito pela UpdateFichaBodyState,
// mas o TypeScript não consegue inferir devido à discriminated union.
const action = updateFichaBodyAction as unknown as UseFichaAutoSaveOptions["action"];
const autoSave = useFichaAutoSave({
fichaId: ficha.id,
obraId: ficha.obra, // obra no schema é o nome; obra_id resolvido no server via requireActiveObra
feCode: ficha.fe_code,
variante: ficha.variante ?? "",
status: ficha.status,
versaoInicial: ficha.versao,
watchedValues: { atributos, resultado_bruto: brutoComGmm },
action,
delayMs: 1500,
});

// Recálculo live (debounce-free — é só pra UI).
// limitesConfig (T-91/T-182) entra POR ÚLTIMO — nenhum campo de catálogo
// usa o prefixo lim_*, e a ordem garante que um valor vindo da ficha nunca
// sobrescreve o limite configurado (mesma ordem da action server-side).
const valoresMesclados = useMemo(
() => ({ ...atributos, ...brutoComGmm, ...limitesConfig }),
[limitesConfig, atributos, brutoComGmm]
);
const resultadoCalc = useMemo(
() => (spec ? calcular(spec, valoresMesclados) : {}),
[spec, valoresMesclados]
);
const inconsistencias = useMemo(
() => (spec ? validar(spec, valoresMesclados) : []),
[spec, valoresMesclados]
);

// Values para GradeFicha: inputs + outputs (formula_output precisa ver resultado_calc).
const gradeValues = useMemo(
() => ({ ...valoresMesclados, ...resultadoCalc }),
[valoresMesclados, resultadoCalc]
);

// DECISÃO-474: mistura (traço) da ficha. Grava antes o que está na tela, porque a troca recalcula a ficha no servidor; a
// página remonta a grade com o traço novo (`key`), por isso ela fica parada enquanto a resposta não chega.
const [tracoErro, setTracoErro] = useState<string | null>(null);
const [tracoEscolhido, setTracoEscolhido] = useState<string | null>(null);
const [tracoPendente, iniciarTroca] = useTransition();
const { flush } = autoSave;
const escolherTraco = (id: string) => {
setTracoErro(null);
setTracoEscolhido(id);
iniciarTroca(async () => {
try {
if (!(await flush())) {
setTracoErro("A ficha ainda não foi gravada. Espere a gravação terminar e escolha a mistura de novo.");
setTracoEscolhido(null);
return;
}
const r = await updateFichaTracoAction(ficha.id, id || null);
if (!r.ok) {
setTracoErro(r.error);
setTracoEscolhido(null);
}
} catch {
setTracoErro("Não foi possível gravar a mistura. Confira a conexão e tente de novo.");
setTracoEscolhido(null);
}
});
};

const escolherFe02 = useCallback(
(id: string) => {
if (isTerminal) return;
setFe02RefId(id);
const o = fe02Opcoes.find((x) => x.id === id);
setAtributos((prev) => aplicarFe02Ref(prev, id, o));
},
[isTerminal, fe02Opcoes]
);

const handleChange = useCallback(
(name: string, value: unknown) => {
if (isTerminal) return;
// Decide em qual mapa vai — se é atributo ou resultado_bruto.
if (
spec?.atributos.some((c) => c.name === name) ||
ficha.atributos?.[name] !== undefined
) {
setAtributos((prev) => ({ ...prev, [name]: value }));
} else {
setResultadoBruto((prev) => ({ ...prev, [name]: value }));
}
},
[isTerminal, spec, ficha.atributos]
);

if (!spec) {
// Fallback — FE não catalogada em Wave 1.
return (
<div
className="p-6 max-w-[1400px] mx-auto"
data-testid="grade-ficha-panel-fallback"
>
<p className="text-app-body text-forest-ink">
Esta ficha (<code className="font-mono font-semibold">{ficha.fe_code}</code>)
não possui spec catalogada em Wave 1 (FE02/FE17/FE19/FE20/FE22/FE33/FE34).
</p>
<p className="text-app-label text-lichen mt-2">
Use o{" "}
<Link
href={`/fichas/${ficha.id}`}
className="text-forest-ink underline"
>
modo detalhe
</Link>{" "}
para visualizar os dados jsonb.
</p>
</div>
);
}

// Sidebar visível quando há outputs_principais declarados (ou erros fallback)
// E a ficha não está em status terminal (fichas terminais não precisam do
// botão Validar). (T-40.B Phase 2b)
const hasOutputsPrincipais = (spec.outputs_principais?.length ?? 0) > 0;
const hasFallbackErros = inconsistencias.length > 0;
const shouldShowSidebar =
!isTerminal && (hasOutputsPrincipais || hasFallbackErros);

return (
<div
className="p-6 max-w-[1400px] mx-auto space-y-4"
data-testid="grade-ficha-panel"
data-fe-code={ficha.fe_code}
data-ficha-id={ficha.id}
data-has-sidebar={shouldShowSidebar ? "true" : undefined}
>
{/* Origem — NF-e (unificação Recebimento de Carga, 2026-08-27) — mesmo
    testid/copy do FichaDetalhe fallback; fichas Wave 1 (FE17 etc.) são
    exatamente as que nascem do funil NF-e→análise do material. */}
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

{/* Equipamentos vinculados (QR, 0045) — acima da grade, visível sem scroll */}
{equipamentos && equipamentos.length > 0 && (
<EquipamentosDaFicha equipamentos={equipamentos} />
)}

{/* Header */}
<header
className="flex items-start justify-between gap-4 flex-wrap"
data-testid="grade-ficha-panel-header"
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
{spec.titulo}
{ficha.variante ? ` · ${ficha.variante}` : ""}
</span>
<span
className={clsx(
"px-2 py-0.5 rounded text-app-label font-semibold",
isTerminal
? "bg-parchment text-lichen"
: "bg-status-ok-bg text-status-ok-text"
)}
>
{FICHA_STATUS_LABEL[ficha.status]}
</span>
</div>
<div className="flex items-center gap-3">
<AutoSaveIndicator
status={autoSave.status}
lastSavedAt={autoSave.lastSavedAt}
lastError={autoSave.lastError}
sessaoExpirada={autoSave.sessaoExpirada}
versao={autoSave.versao}
isReadOnly={isTerminal}
/>
</div>
</header>

{/* DECISÃO-456: quem preencheu precisa ver o que corrigir assim que abre a ficha. */}
{ficha.motivo_reprovacao && (
<section
className="rounded-card border border-status-warn-dot/40 bg-status-warn-bg p-3 text-status-warn-text"
data-testid="grade-ficha-motivo"
>
<h2 className="text-app-label font-semibold">{tituloDoMotivo(ficha.status)}</h2>
<p className="mt-1 max-w-[75ch] whitespace-pre-wrap break-words text-app-body">{ficha.motivo_reprovacao}</p>
</section>
)}

{ehFe04 && !isTerminal && fe02RefInvalida && !fe02RefId && (
<p className="text-app-label text-status-block-text" role="alert" data-testid="fe02-ref-invalida">
A FE02 de referência não vale mais; confira os valores.
</p>
)}

{ehFe04 && !isTerminal && (
<label className="flex items-center gap-2 text-app-label text-forest-ink" data-testid="fe02-ref-seletor">
FE02 de referência (densidade seca máxima e umidade ótima)
<select
className="border rounded px-2 py-1"
value={fe02RefId}
onChange={(e) => escolherFe02(e.target.value)}
>
<option value="">Digitar manualmente</option>
{fe02Opcoes.map((o) => (
<option key={o.id} value={o.id}>
{o.codigo}
</option>
))}
</select>
</label>
)}

{feLigaLote(ficha.fe_code) && (
<div className="space-y-1" data-testid="lote-seletor">
<label className="flex items-center gap-2 text-app-label text-forest-ink" htmlFor="lote_usinagem_id">
Lote de usinagem
<SeletorLote value={loteId} onChange={(v) => void escolherLote(v)} opcoes={lotesOpcoes} disabled={isTerminal || lotePendente || !loteEditavel} />
</label>
{loteErro && (
<p role="alert" className="text-app-label text-status-block-text">
{loteErro}
</p>
)}
</div>
)}

{feLigaTraco(ficha.fe_code) && (
<div className="max-w-[75ch] space-y-1" data-testid="traco-seletor">
<label className="block space-y-1 text-app-body text-forest-ink">
<span>Mistura (traço de projeto), opcional</span>
<select
className={clsx(inputClsPaper(tracoErro !== null), "min-h-[44px]")}
value={tracoEscolhido ?? tracoId ?? ""}
disabled={isTerminal || tracoPendente || !loteEditavel}
onChange={(e) => escolherTraco(e.target.value)}
>
<option value="">Sem mistura</option>
{tracosOpcoes.map((t) => (
<option key={t.id} value={t.id}>
{t.rotulo}
</option>
))}
</select>
</label>
{tracoErro && (
<p role="alert" className="text-app-label text-status-block-text">
{tracoErro}
</p>
)}
</div>
)}

{campoGmm && gmmOpcoes !== undefined && (
<DensidadeMaximaRef
valor={numeroOuNulo(brutoComGmm[campoGmm])}
resolucao={gmmOrfa ? { ...gmm, invalida: true } : gmm}
opcoes={gmmOpcoes}
refId={gmmRefId}
motivo={typeof atributos.gmm_ref_motivo === "string" && atributos.gmm_ref_motivo ? atributos.gmm_ref_motivo : null}
tracoId={tracoId}
origemId={gmmViva ? null : ((ficha.atributos?.gmm_ref_origem_id as string | null | undefined) ?? null)}
editavel={!isTerminal && !tracoPendente}
situacao={
ficha.status === "validado" && gmmOpcoes
? situacaoDaOrigem(ficha.atributos?.gmm_ref_origem_id, ficha.resultado_bruto?.[campoGmm], gmmOpcoes)
: "em_dia"
}
exigeMotivo={(ref) =>
// Contra o que está na tela e contra o que está gravado: o servidor compara com o gravado.
[gmmRefId, ficha.atributos?.gmm_ref_id].some((salva) => exigeMotivoGmm(salva, ref, tracoId, gmmOpcoes ?? EMPTY_GMM))
}
onEscolher={escolherGmm}
/>
)}

{/* Corpo: grid 1fr|320px quando sidebar visível, senão fluxo vertical */}
<div
className={
shouldShowSidebar
? "grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4"
: "space-y-4"
}
data-testid="grade-ficha-panel-body"
>
{/* GradeFicha (coluna principal) */}
<div className="min-w-0">
<GradeFicha
spec={spec}
values={gradeValues}
inconsistencias={inconsistencias}
onChange={handleChange}
isReadOnly={isTerminal || tracoPendente}
fillPattern={fillPattern}
onFillPatternChange={setFillPattern}
/>
{/* T-232 FE09: gráfico da distribuição granulométrica + faixa de trabalho */}
{ficha.fe_code === "FE09" && (
<GradeGraficoGranulometria
pontos={pontosGranulometria(resultadoCalc, resultadoBruto)}
titulo={[atributos.material, atributos.procedencia].filter((x) => typeof x === "string" && x).join(" · ") || undefined}
/>
)}
{ficha.fe_code === "FE07" && atributos.material !== "estabilizado" && (
<div className="mt-4">
<CurvaResistencia
fck={Number(atributos.fck_projeto_mpa)}
cimento={classeCimento(atributos.classe_cimento)}
rompimentos={
typeof resultadoCalc.fc_tensao_adotada_mpa === "number" && Number(resultadoBruto.idade_dias) > 0
? [{ idadeDias: Number(resultadoBruto.idade_dias), mpa: resultadoCalc.fc_tensao_adotada_mpa }]
: []
}
/>
</div>
)}
{/* Tooltip long-form / norma */}
<p className="text-app-label text-lichen mt-2">
{spec.titulo} · {spec.norma_principal}
</p>
</div>

{/* Sidebar direita (T-40.B Phase 2b — spec §6.5.5) */}
{shouldShowSidebar && (
<aside
className="lg:sticky lg:top-4 lg:self-start"
data-testid="grade-ficha-panel-sidebar-wrap"
>
<GradeSidebar
spec={spec}
resultadoCalc={resultadoCalc}
inconsistencias={inconsistencias}
status={ficha.status}
podeValidar={podeValidar && (!destinosPermitidos || destinosPermitidos.includes("validado"))}
fichaId={ficha.id}
/>
</aside>
)}
</div>

{assinatura && (
<AssinaturaDoLaudo
{...assinatura}
fichaId={ficha.id}
status={ficha.status}
versao={ficha.versao}
gravacao={{ flush: autoSave.flush, versaoAtual: autoSave.versaoAtual, versao: autoSave.versao }}
/>
)}

{/* Action bar inferior (T-40.B Phase 2c — spec §6.5.5) */}
<GradeActionBar
fichaId={ficha.id}
status={ficha.status}
podeValidar={podeValidar}
versoes={versoes ?? []}
onSaveManual={autoSave.flush}
autoSaveStatus={autoSave.status}
excelDisponivel={excelDisponivel}
podeDescartar={podeDescartar}
destinosPermitidos={destinosPermitidos}
exportDisponivel={exportDisponivel}
/>
</div>
);
}

// ----------------------------------------------------------------------------
// AutoSaveIndicator — feedback visual do estado do auto-save
// ----------------------------------------------------------------------------

interface AutoSaveIndicatorProps {
readonly status: "idle" | "saving" | "saved" | "error" | "conflict";
readonly lastSavedAt: Date | null;
readonly lastError: string | null;
readonly sessaoExpirada: boolean;
readonly versao: number | null;
readonly isReadOnly: boolean;
}

function AutoSaveIndicator({
status,
lastSavedAt,
lastError,
sessaoExpirada,
versao,
isReadOnly,
}: AutoSaveIndicatorProps) {
if (isReadOnly) {
return (
<span
className="text-app-label text-lichen font-semibold"
data-testid="grade-ficha-autosave-status"
>
Ficha finalizada — somente leitura
</span>
);
}

const formatTime = (d: Date) =>
d.toLocaleTimeString("pt-BR", {
hour: "2-digit",
minute: "2-digit",
second: "2-digit",
});

let label = "";
let color = "text-lichen";
if (status === "saving") {
label = "Salvando…";
color = "text-forest-ink";
} else if (status === "saved") {
label = lastSavedAt
? `Salvo às ${formatTime(lastSavedAt)}`
: "Salvo";
color = "text-status-ok-text";
} else if (status === "conflict") {
// T-196: não é "erro ao salvar" — é outra pessoa (ou a finalização da ficha).
label = lastError ?? "Ficha alterada por outra pessoa. Recarregue a página.";
color = "text-status-block-text";
} else if (status === "error") {
label = sessaoExpirada ? (lastError ?? "") : `Erro ao salvar: ${lastError ?? "desconhecido"}`;
color = "text-status-block-text";
} else {
label = "Pendente";
}

return (
<span
className={clsx("text-app-label font-semibold", color)}
data-testid="grade-ficha-autosave-status"
data-status={status}
>
{label}
{sessaoExpirada && status === "error" && (
<a href={urlLoginDeVolta(window.location.pathname, window.location.search)} className="ml-2 underline text-forest-ink">
Entrar
</a>
)}
{versao !== null && status === "saved" && (
<span className="ml-2 text-lichen">· v{versao}</span>
)}
</span>
);
}
