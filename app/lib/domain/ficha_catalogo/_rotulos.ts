/**
 * Rótulos legíveis para saídas e linhas de tabela (Excel, laudo PDF, grade). Puro.
 * Ordem: campo do catálogo (atributo ou resultado bruto) → rótulo da fórmula → nome técnico sem "_".
 */
import type { Campo, FichaSpec, TableConfig } from "./_types";
import { ROTULOS_SAIDAS_POR_FE } from "./_rotulos_saidas";

/** Nome técnico sem underscore: último recurso quando o catálogo não tem rótulo. */
export function legivel(nome: string): string {
  return nome.replace(/_/g, " ");
}

export function rotuloDaSaida(
  spec: Pick<FichaSpec, "atributos" | "resultado_bruto" | "formulas"> & { readonly fe_code?: string },
  nome: string
): string {
  const campo = [...spec.atributos, ...spec.resultado_bruto].find((c) => c.name === nome);
  if (campo?.label) return campo.label;
  const formula = spec.formulas.find((x) => x.output === nome);
  return formula?.label ?? (spec.fe_code ? ROTULOS_SAIDAS_POR_FE[spec.fe_code]?.[nome] : undefined) ?? legivel(nome);
}

/** Nome da opção escolhida num campo de lista; null quando o campo não é lista ou o valor não está nela. */
export function rotuloDaOpcao(campo: Pick<Campo, "options">, valor: unknown): string | null {
  return campo.options?.find((o) => o.value === String(valor))?.label ?? null;
}

/** Saídas `status` com leitura própria (não são 1 = aprovado / 0 = reprovado). */
const STATUS_COM_LEITURA_PROPRIA = new Set(["isc_status_geral", "isc_status_reprovado"]);

/** Classificações do catálogo que valem só 1 (dentro do critério) ou 0 (fora). As de 3 níveis ficam de fora. */
const CLASSIFICACAO_1_0 = new Set([
  "tl_teor_classificacao", "tl_perda_classificacao", "vol_classificacao",
  "isc_fluxo_classificacao", "isc_vv_classificacao", "isc_vam_classificacao", "isc_pbf_classificacao", "isc_teor_classificacao",
]);

/** Veredito 1/0 do catálogo: nome com a palavra `status` ou `st` ("fe17_status", "vol_status_vv", "pn_st_3"). */
export function ehStatusBinario(nome: string): boolean {
  if (STATUS_COM_LEITURA_PROPRIA.has(nome)) return false;
  return /(^|_)(status|st)(_|$)/.test(nome) || CLASSIFICACAO_1_0.has(nome);
}

/** Saída 1/0 de pergunta (atendeu, conforme, válida, curva com pico, contagem confere) lida como Sim/Não. */
export function ehSimNao(nome: string): boolean {
  return /_(atendido|conforme)$/.test(nome) || /(^|_)valida(_|$)/.test(nome) || /_com_pico$/.test(nome) || nome === "isc_status_reprovado" || /^contagem_ok(_|$)/.test(nome);
}

/**
 * Palavra de um status do catálogo, igual na grade e no Excel: Aprovado, Reprovado ou — (não avaliado).
 * Devolve null quando a saída não é status. Valor que não é 1 nem 0 em status binário fica "—".
 */
export function palavraDoStatus(nome: string, valor: unknown): string | null {
  if (nome === "isc_status_geral") return valor === 1 ? "Aprovado" : valor === 2 ? "Condicional" : valor === 3 ? "Reprovado" : "—";
  if (!ehStatusBinario(nome)) return null;
  return valor === 1 ? "Aprovado" : valor === 0 ? "Reprovado" : "—";
}

/**
 * Palavra de uma saída 1/0 de pergunta ou de veredito, igual na grade, no laudo PDF e no Excel:
 * status → Aprovado/Reprovado/—; pergunta → Sim/Não/—. Devolve null quando a saída é número comum.
 */
export function palavraDaSaida(nome: string, valor: unknown): string | null {
  const status = palavraDoStatus(nome, valor);
  if (status !== null) return status;
  if (!ehSimNao(nome)) return null;
  return valor === 1 || valor === true ? "Sim" : valor === 0 || valor === false ? "Não" : "—";
}

/** Leituras de tabela de réplicas (Marshall, Rice, RT). */
const LEITURA_LABELS: Readonly<Record<string, string>> = {
  estabilidade: "Estabilidade (kN)",
  fluxo: "Fluxo (mm)",
  massa_ar: "Massa no ar (g)",
  massa_submersa: "Massa imersa (g)",
  massa_ssd: "Massa saturada superfície seca (g)",
  espessura_mm: "Espessura média (mm)",
  fator_f: "Fator f (Tab. A1)",
  rt_mpa: "Resistência à tração, RT (MPa)",
  l1: "Leitura 1", l2: "Leitura 2", l3: "Leitura 3", l4: "Leitura 4", l5: "Leitura 5",
  A: "A — amostra seca (g)",
  B: "B — picnômetro + água (g)",
  C: "C — picnômetro + amostra + água (g)",
  A_sss: "A SSS — superfície seca (g)",
};

/** Peneiras da tabela de retida acumulada. */
const PENEIRA_LABELS: Readonly<Record<string, string>> = {
  "1": '1"', "3_4": '3/4"', "5_8": '5/8"', "1_2": '1/2"', "3_8": '3/8"', "1_4": '1/4"', "4": "#4", "8": "#8", "10": "#10",
  "16": "#16", "30": "#30", "40": "#40", "50": "#50", "80": "#80", "100": "#100", "200": "#200",
};

const COLUNA_LABELS: Readonly<Record<string, string>> = {
  cp1: "CP1", cp2: "CP2", cp3: "CP3", cp4: "CP4", cp5: "CP5", cp6: "CP6",
  det1: "Det. 1", det2: "Det. 2", det3: "Det. 3",
  retido_g: "Retido acum. (g)", fx_min: "Faixa mín. (%)", fx_max: "Faixa máx. (%)",
};

export function rotuloDaLinha(tableConfig: Pick<TableConfig, "rowLabels"> | undefined, linha: string): string {
  return tableConfig?.rowLabels?.[linha] ?? LEITURA_LABELS[linha] ?? PENEIRA_LABELS[linha] ?? legivel(linha);
}

export function rotuloDaColuna(tableConfig: Pick<TableConfig, "colLabels"> | undefined, coluna: string): string {
  return tableConfig?.colLabels?.[coluna] ?? COLUNA_LABELS[coluna] ?? coluna.toUpperCase();
}
