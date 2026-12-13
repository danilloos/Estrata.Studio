/**
 * Helpers de formatação para trecho, aplicação CBUQ e produção (T-28 + T-29).
 *
 * Convenção rodoviária padrão para KM (estaqueamento):
 *   valor numérico em quilômetros absolutos (ex.: 123.4505)
 *   → exibição "123+450,500" (km+metro,decimal de milímetro)
 *
 * O DB usa numeric(10,3) para km (precisão de 1 metro). A exibição converte
 * a parte fracionária para metros (×1000) com até 3 casas decimais extras
 * (precisão sub-metro só aparece em cálculos derivados, não no insert direto).
 *
 * Outras unidades seguem formato pt-BR com separadores de milhar.
 */

export { formatKm } from "@/lib/domain/format";
import { formatKm } from "@/lib/domain/format";

/**
 * Formata range de KM (km_inicial — km_final).
 *
 *   formatKmRange(123.0, 123.5) → "123+000 — 123+500"
 */
export function formatKmRange(kmInicial: number, kmFinal: number): string {
  if (!Number.isFinite(kmInicial) || !Number.isFinite(kmFinal)) return "—";
  return `${formatKm(kmInicial)} — ${formatKm(kmFinal)}`;
}

/**
 * Formata área em m² com separador de milhar pt-BR.
 *
 *   formatArea(1245.5) → "1.245,5 m²"
 */
/** T-250 6b (DECISÃO-91): aplicação aberta pela descarga ainda sem área. */
export const AREA_EM_ABERTO = "em aberto";

export function formatArea(m2: number | null): string {
  if (m2 === null) return AREA_EM_ABERTO;
  if (!Number.isFinite(m2)) return "—";
  return `${m2.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  })} m²`;
}

/**
 * Formata espessura em mm.
 *
 *   formatEspessura(50) → "50 mm"
 */
export function formatEspessura(mm: number): string {
  if (!Number.isFinite(mm)) return "—";
  return `${mm.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })} mm`;
}

/**
 * Formata massa em toneladas.
 *
 *   formatMassa(124.5) → "124,5 t"
 */
export function formatMassa(t: number): string {
  if (!Number.isFinite(t)) return "—";
  return `${t.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  })} t`;
}

/**
 * Formata extensão (km_final - km_inicial) em metros ou quilômetros.
 *
 *   formatExtensao(0.4)  → "400 m"
 *   formatExtensao(1.5)  → "1,5 km"
 */
export function formatExtensao(kmExtensao: number): string {
  if (!Number.isFinite(kmExtensao) || kmExtensao < 0) return "—";
  if (kmExtensao < 1) {
    return `${Math.round(kmExtensao * 1000)} m`;
  }
  return `${kmExtensao.toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 3,
  })} km`;
}

/**
 * Formata valor monetário em BRL (Real brasileiro).
 *
 *   formatMoeda(1234.5)   → "R$ 1.234,50"
 *   formatMoeda(null)     → "—"
 *
 * Usado para `periodo_medicao.valor_acumulado` e `producao_etapa.valor_unitario`.
 */
export function formatMoeda(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return v.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Formata mês de referência ISO (YYYY-MM-DD ou YYYY-MM) para pt-BR curto.
 *
 *   formatMesReferencia("2026-07-01") → "Jul/2026"
 *   formatMesReferencia("2026-07")    → "Jul/2026"
 *
 * Usado para a coluna "Mês ref." da listagem de períodos T-29.
 */
export function formatMesReferencia(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dateOnly = iso.slice(0, 10);
  const match = /^(\d{4})-(\d{2})/.exec(dateOnly);
  if (!match) return "—";
  const [, ano, mes] = match;
  const nomes = [
    "Jan",
    "Fev",
    "Mar",
    "Abr",
    "Mai",
    "Jun",
    "Jul",
    "Ago",
    "Set",
    "Out",
    "Nov",
    "Dez",
  ];
  const idx = Number(mes) - 1;
  if (idx < 0 || idx > 11) return "—";
  return `${nomes[idx]}/${ano}`;
}

/**
 * Formata quantidade + unidade em string única.
 *
 *   formatQuantidade(123.5, "m2") → "123,5 m²"
 *   formatQuantidade(50, "t")     → "50 t"
 *
 * Unidades são traduzidas via PRODUCAO_UNIDADE_LABEL (m3→m³, etc).
 */
export function formatQuantidade(
  qtd: number,
  unidadeLabel: string
): string {
  if (!Number.isFinite(qtd)) return "—";
  return `${qtd.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  })} ${unidadeLabel}`;
}

/**
 * Formata data ISO (YYYY-MM-DD ou YYYY-MM-DDTHH:MM:SSZ) para pt-BR curto.
 *
 *   "2026-07-29" → "29/07/2026"
 *
 * Defesa: valida o formato `YYYY-MM-DD` via regex E `Date.parse` para evitar
 * exibir strings malformadas como se fossem datas (ex.: "não-é-data" splita
 * em 3 partes por "-" e antigamente retornava "data/é/não").
 */
export function formatData(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dateOnly = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return "—";
  if (Number.isNaN(Date.parse(dateOnly))) return "—";
  const [y, m, d] = dateOnly.split("-");
  return `${d}/${m}/${y}`;
}
