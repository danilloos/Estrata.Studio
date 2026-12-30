"use client";

import type { ReactNode } from "react";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TipBasic } from "@/components/ui/TipBasic";
import { inputClsPaper } from "@/components/ui/inputCls";
import {
  FieldGroup as FieldGroupBase,
  type FieldGroupProps as FieldGroupBaseProps,
} from "@/components/ui/FieldGroup";
import { MapsLinkInput } from "@/components/mapas/MapsLinkInput";
import {
TRECHO_SENTIDOS,
TRECHO_PISTAS,
TRECHO_FAIXAS,
TRECHO_SENTIDO_LABEL,
TRECHO_PISTA_LABEL,
TRECHO_FAIXA_LABEL,
type TrechoSentido,
type TrechoPista,
type TrechoFaixa,
} from "@/lib/trecho/status";

/**
 * Tipo do callback `register` do RHF, simplificado (não-genérico em T).
 *
 * Componentes caller tipam com `UseFormRegister<AplicacaoFormValues>` etc.
 * Internamente, este componente só precisa chamar `register(name)` onde
 * `name` é um dos 8 campos do trecho. Como T é genérico, `Path<T>` (que
 * `UseFormRegister<T>` exige) não aceita `keyof T` — por isso expomos a
 * `RegisterFieldFn` que aceita string e retorna props spread.
 */
export type RegisterFieldFn = (
name: string,
options?: {
setValueAs?: (v: unknown) => unknown;
required?: boolean | string;
}
) => React.InputHTMLAttributes<HTMLInputElement>;

/**
 * TrechoFields (T-28 + T-29)
 *
 * Fragmento de formulário compartilhado com os campos do trecho:
 * - rodovia (texto livre — catálogo futuro)
 * - km_inicial + km_final (números absolutos)
 * - sentido (SegmentedControl 6 valores)
 * - pista (SegmentedControl 3 valores)
 * - faixa (SegmentedControl 5 valores)
 * - latitude + longitude (números — converte para geom no builder)
 *
 * Não tem `<form>` próprio — usa `register` do RHF do caller. Permite que
 * T-28 (AplicacaoFormPanel) e T-29 (ProducaoFormPanel) reutilizem a mesma
 * UI sem duplicar validações nem acessibilidade.
 *
 * Acessibilidade: todos os campos têm `<label htmlFor>` + `data-testid`.
 * Cores (vermelho) quando `error[name]` está setado.
 */
export interface TrechoFieldErrors {
rodovia?: string;
km_inicial?: string;
km_final?: string;
sentido?: string;
pista?: string;
faixa?: string;
latitude?: string;
longitude?: string;
}

export interface TrechoFieldsProps {
register: RegisterFieldFn;
errors: TrechoFieldErrors;
/** Estado controlado de `sentido` (do `watch` no caller). */
sentidoValue: string;
/** Estado controlado de `pista` (do `watch` no caller). */
pistaValue: string;
/** Estado controlado de `faixa` (do `watch` no caller). */
faixaValue: string;
/** Callback quando usuário muda sentido (caller usa `setValue`). */
onSentidoChange: (v: TrechoSentido) => void;
onPistaChange: (v: TrechoPista) => void;
onFaixaChange: (v: TrechoFaixa) => void;
/** Prefixo para testids (default: 'trecho'). Permite múltiplos painéis. */
testIdPrefix?: string;
/** Callback do link do Google Maps colado (caller chama `setValue` do próprio RHF). */
onCoordenadasResolved?: (lat: number, lng: number) => void;
}

export function TrechoFields({
register,
errors,
sentidoValue,
pistaValue,
faixaValue,
onSentidoChange,
onPistaChange,
onFaixaChange,
testIdPrefix = "trecho",
onCoordenadasResolved,
}: TrechoFieldsProps) {
const p = testIdPrefix;
return (
<div className="space-y-4" data-testid={`${p}-trecho-fields`}>
{/* Linha 1: Rodovia + KM inicial + KM final */}
<div className="grid grid-cols-1 md:grid-cols-3 gap-4">
<FieldGroup
label={
<span className="inline-flex items-center gap-1">
<TipBasic
label="Rodovia *"
text="Identificação da rodovia no padrão DNIT (BR-XXX, SP-XXX, etc.). Texto livre — catálogo canônico de rodovias da concessão será entregue em versão posterior."
/>
</span>
}
error={errors.rodovia}
htmlFor={`${p}-rodovia`}
>
<input
id={`${p}-rodovia`}
data-testid={`${p}-rodovia`}
placeholder="Ex.: BR-116"
maxLength={20}
className={inputClsPaper(!!errors.rodovia)}
{...register("rodovia", {
setValueAs: (v: unknown) =>
typeof v === "string" ? v.trim() : v,
})}
/>
</FieldGroup>

<FieldGroup
label={
<span className="inline-flex items-center gap-1">
<TipBasic
label="KM inicial *"
text="KM absoluto inicial do trecho onde a massa asfáltica foi aplicada. Valor numérico em quilômetros (ex.: 123,450 representa 123 km + 450 metros). Use ponto como separador decimal."
/>
</span>
}
error={errors.km_inicial}
htmlFor={`${p}-km_inicial`}
>
<input
id={`${p}-km_inicial`}
data-testid={`${p}-km_inicial`}
type="number"
step="0.001"
min={0}
inputMode="decimal"
placeholder="Ex.: 123.45"
className={inputClsPaper(!!errors.km_inicial)}
{...register("km_inicial", {
setValueAs: parseDecimalNumber,
})}
/>
</FieldGroup>

<FieldGroup
label={
<span className="inline-flex items-center gap-1">
<TipBasic
label="KM final *"
text="KM absoluto final do trecho. Deve ser maior ou igual ao inicial (CHECK constraint). Para trechos pontuais, use o mesmo valor do inicial."
/>
</span>
}
error={errors.km_final}
htmlFor={`${p}-km_final`}
>
<input
id={`${p}-km_final`}
data-testid={`${p}-km_final`}
type="number"
step="0.001"
min={0}
inputMode="decimal"
placeholder="Ex.: 123.85"
className={inputClsPaper(!!errors.km_final)}
{...register("km_final", {
setValueAs: parseDecimalNumber,
})}
/>
</FieldGroup>
</div>

{/* Linha 2: Sentido + Pista + Faixa (SegmentedControls) */}
<div className="grid grid-cols-1 md:grid-cols-3 gap-4">
<FieldGroup
label={
<span className="inline-flex items-center gap-1">
<TipBasic
label="Sentido *"
text="Sentido da rodovia no trecho. Crescente/Decrescente seguem a quilometragem (crescente = KM sobe); Norte/Sul/Leste/Oeste são cardeais usados em rodovias não-quilometradas."
/>
</span>
}
error={errors.sentido}
htmlFor={`${p}-sentido`}
data-testid={`${p}-sentido-field`}
>
<SegmentedControl
options={TRECHO_SENTIDOS.map((v) => ({
value: v,
label: TRECHO_SENTIDO_LABEL[v],
}))}
value={sentidoValue}
onChange={(v) => onSentidoChange(v as TrechoSentido)}
ariaLabel="Sentido da rodovia"
/>
</FieldGroup>

<FieldGroup
label={
<span className="inline-flex items-center gap-1">
<TipBasic
label="Pista *"
text="Tipo de pista. Principal = pista de rolamento central; Marginal = pista paralela (前线 de tráfego local); Alça de acesso = conexão entre rodovias ou entradas/saídas."
/>
</span>
}
error={errors.pista}
htmlFor={`${p}-pista`}
data-testid={`${p}-pista-field`}
>
<SegmentedControl
options={TRECHO_PISTAS.map((v) => ({
value: v,
label: TRECHO_PISTA_LABEL[v],
}))}
value={pistaValue}
onChange={(v) => onPistaChange(v as TrechoPista)}
ariaLabel="Tipo de pista"
/>
</FieldGroup>

<FieldGroup
label={
<span className="inline-flex items-center gap-1">
<TipBasic
label="Faixa *"
text="Faixa de rolamento dentro da pista. Faixa 1/2/3 = faixas de rolamento (a 1 é a mais à esquerda); Acostamento = faixa de emergência; Canteiro central = canteiro divisório."
/>
</span>
}
error={errors.faixa}
htmlFor={`${p}-faixa`}
data-testid={`${p}-faixa-field`}
>
<SegmentedControl
options={TRECHO_FAIXAS.map((v) => ({
value: v,
label: TRECHO_FAIXA_LABEL[v],
}))}
value={faixaValue}
onChange={(v) => onFaixaChange(v as TrechoFaixa)}
ariaLabel="Faixa de rolamento"
/>
</FieldGroup>
</div>

{/* Link do Google Maps — preenche latitude/longitude abaixo */}
{onCoordenadasResolved && (
<MapsLinkInput onResolved={onCoordenadasResolved} />
)}

{/* Linha 3: Latitude + Longitude */}
<div className="grid grid-cols-1 md:grid-cols-2 gap-4">
<FieldGroup
label={
<span className="inline-flex items-center gap-1">
<TipBasic
label="Latitude *"
text="Latitude do centroide do trecho (precisão sub-metro). Será gravada como coluna numérica E derivará o PostGIS Point 4326 que alimenta o mapa de calor T-28."
/>
</span>
}
error={errors.latitude}
htmlFor={`${p}-latitude`}
>
<input
id={`${p}-latitude`}
data-testid={`${p}-latitude`}
type="number"
step="0.000001"
min={-90}
max={90}
inputMode="decimal"
placeholder="Ex.: -23.56"
className={inputClsPaper(!!errors.latitude)}
{...register("latitude", {
setValueAs: parseDecimalNumber,
})}
/>
</FieldGroup>

<FieldGroup
label={
<span className="inline-flex items-center gap-1">
<TipBasic
label="Longitude *"
text="Longitude do centroide do trecho. Negativa para o hemisfério oeste (Brasil)."
/>
</span>
}
error={errors.longitude}
htmlFor={`${p}-longitude`}
>
<input
id={`${p}-longitude`}
data-testid={`${p}-longitude`}
type="number"
step="0.000001"
min={-180}
max={180}
inputMode="decimal"
placeholder="Ex.: -46.65"
className={inputClsPaper(!!errors.longitude)}
{...register("longitude", {
setValueAs: parseDecimalNumber,
})}
/>
</FieldGroup>
</div>
</div>
);
}

// ---- sub-componentes ----

// Dedup 2026-09-22: cópia local removida — o componente vive em
// `components/ui/FieldGroup.tsx`. Este arquivo usava `text-app-label`
// (12px) no rótulo, por isso o wrapper fino com `size="md"` (mesma
// divergência herdada da família `/fichas`, documentada lá).
function FieldGroup(props: Omit<FieldGroupBaseProps, "size">) {
return <FieldGroupBase {...props} size="md" />;
}



/**
 * Converte string de input numérico (pt-BR ou EN) para number.
 *
 * Aceita "5.2", "5,2", "-1.5", "1234.567". Rejeita strings não-numéricas
 * retornando NaN (zod dispara "deve ser numérico").
 *
 * Exportado para ser reutilizado em AplicacaoFormPanel (T-28) e
 * ProducaoFormPanel (T-29) nos campos numéricos específicos de cada schema.
 */
export function parseDecimalNumber(v: unknown): unknown {
if (typeof v === "number") return v;
if (typeof v !== "string") return v;
const s = v.trim();
if (s === "") return undefined;
// Aceita vírgula ou ponto decimal
const n = Number(s.replace(",", "."));
return Number.isFinite(n) ? n : NaN;
}
