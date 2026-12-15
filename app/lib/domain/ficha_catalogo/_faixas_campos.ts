/**
 * Qual grupo de grandeza (`_grandezas.ts`) cada campo numérico digitável do catálogo usa.
 *
 * Tabela única, por chave do campo (`FE04:L:furos.frasco_antes_g`; a primeira regra que casa vale).
 * `comFaixas(spec)` aplica a tabela e devolve a spec com `grandeza` (e `aviso` quando o campo
 * sobrescreve o do grupo) em cada campo numérico, coluna de registro e tabela. Um campo que já
 * declara `grandeza` ou `bloqueio` na própria spec não é tocado.
 *
 * Aviso sobrescrito aqui = a faixa que o código antigo aplicava como bloqueio e que era, na verdade,
 * limite de aceitação estreito (ex.: altura de CP 50–70 mm). Passa a avisar, não a bloquear.
 */

import type { Faixa } from "./_grandezas";
import type { Campo, FichaSpec, FichaSpecVariante, LogRowColuna, TableConfig } from "./_types";

type Regra = readonly [padrao: RegExp, grandeza: string, aviso?: Faixa];

const f = (min: number, max: number): Faixa => ({ min, max });

export const REGRAS_FAIXA: readonly Regra[] = [
  // FE02 — compactação ISC/CBR
  [/^FE02:A:profundidade_m$/, "G-PROF-COLETA-M"],
  [/^FE02:A:pct_retido_4$/, "G-PCT"],
  [/^FE02:A:num_golpes$/, "G-GOLPES"],
  [/^FE02:A:volume_cilindro$/, "G-VOL"],
  [/^FE02:A:cbr_carga_padrao_/, "G-FORCA-KN"],
  [/^FE02:R:comp_/, "G-MASSA-SOLO"],
  [/^FE02:R:cbr_carga_/, "G-FORCA-KN"],
  [/^FE02:R:cbr_massa_umida_p/, "G-MASSA-CP"],
  [/^FE02:R:exp_leitura_/, "G-EXPANSAO"],
  [/^FE02:R:cbr_volume_cp$/, "G-VOL"],
  [/^FE02:R:exp_altura_cp$/, "G-ALT-CP-MM"],
  // FE04 — compactação in situ
  [/^FE04:A:dens_/, "G-DENS-SOLO"],
  [/^FE04:A:umidade_otima_ref$/, "G-UMIDADE"],
  [/^FE04:A:massa_areia_funil_g$/, "G-MASSA-SOLO"],
  [/^FE04:L:furos\.profundidade_cm$/, "G-PROF-FURO-CM"],
  [/^FE04:L:furos\.umidade_pct$/, "G-UMIDADE"],
  [/^FE04:L:furos\.(frasco_antes_g|frasco_depois_g|solo_umido_g)$/, "G-MASSA-SOLO"],
  // FE06 — equivalente de areia
  [/^FE06:L:amostras\.h/, "G-ALT-PROVETA"],
  // FE07 — compressão axial (concreto)
  [/^FE07:A:consumo_cimento_kgm3$/, "G-CIMENTO"],
  [/^FE07:A:teor_cimento_estabilizado_pct$/, "G-PCT"],
  [/^FE07:A:fck_projeto_mpa$/, "G-RESIST-CONC"],
  [/^FE07:R:idade_dias$/, "G-IDADE"],
  [/^FE07:R:abatimento_medido_mm$/, "G-ABATIMENTO"],
  [/^FE07:CR:fc_tabela\.[^.]+\.carga_kgf$/, "G-FORCA-KGF"],
  [/^FE07:CR:fc_tabela\.[^.]+\.diametro_cm$/, "G-DIAM-CP-CM"],
  [/^FE07:CR:fc_tabela\.[^.]+\.altura_cm$/, "G-ALT-CP-CM"],
  // FE08 — tração na flexão (concreto)
  [/^FE08:A:consumo_cimento_kgm3$/, "G-CIMENTO"],
  [/^FE08:A:abatimento_(min|max)_mm$/, "G-ABATIMENTO", f(0, 250)],
  [/^FE08:A:fctm_projeto_mpa$/, "G-RESIST-CONC"],
  [/^FE08:R:idade_dias$/, "G-IDADE"],
  [/^FE08:R:abatimento_medido_mm$/, "G-ABATIMENTO"],
  [/^FE08:R:vao_livre_mm$/, "G-VAO-LIVRE"],
  [/^FE08:CR:tf_tabela\.[^.]+\.carga_kgf$/, "G-FORCA-KGF"],
  [/^FE08:CR:tf_tabela\.[^.]+\.(largura_mm|altura_mm)$/, "G-DIM-VIGA-MM"],
  // FE09 — granulometria de agregados
  [/^FE09:R:massa_amostra_g$/, "G-MASSA-AGREG"],
  [/^FE09:R:(cap_g|cap_umido_g|cap_seco_g)$/, "G-MASSA-SOLO"],
  [/^FE09:CR:pn_tabela\.retido_g\./, "G-MASSA-AGREG"],
  [/^FE09:CR:pn_tabela\.(fx_min|fx_max)\./, "G-PCT"],
  // FE12 — índice de forma
  [/^FE12:R:ret_pct_/, "G-PCT"],
  [/^FE12:L:graos_[^.]+\.(c_mm|e_mm)$/, "G-DIM-GRAO"],
  // FE14 e FE15 — ligante modificado
  [/^FE1[45]:R:visc_\d+_r\d$/, "G-VISC"],
  [/^FE1[45]:R:(pen_r\d|pen_rtfot_r\d)$/, "G-PEN"],
  [/^FE1[45]:R:(pa_anel\d|pa_rtfot_anel\d|sep_fase_anel\d_(topo|fundo))$/, "G-T-PA"],
  [/^FE1[45]:R:rec_el_/, "G-REC-EL"],
  [/^FE1[45]:R:fulgor_leitura_termometro$/, "G-T-FULGOR"],
  [/^FE1[45]:R:fulgor_pressao_barometrica$/, "G-PRESSAO-BARO"],
  [/^FE1[45]:R:massa_recip\d_(antes|depois)$/, "G-MASSA-RTFOT"],
  // FE17 — CAP 50/70
  [/^FE17:A:temperatura_ensaio$/, "G-T-LAB"],
  [/^FE17:R:(penetracao_r\d|pen_rtfot_r\d)$/, "G-PEN"],
  [/^FE17:R:(pa_r\d|rtfot_pa_pre|rtfot_pa_pos)$/, "G-T-PA"],
  [/^FE17:R:(ductilidade_d\d|duct_rtfot_d\d)$/, "G-DUCT"],
  [/^FE17:R:rtfot_massa_/, "G-MASSA-RTFOT"],
  [/^FE17:R:visc_\d+_cp$/, "G-VISC", f(0, 5000)],
  [/^FE17:R:fulgor_c$/, "G-T-FULGOR"],
  // FE18 — temperatura na usina
  [/^FE18:A:temp_mistura_projeto_c$/, "G-T-PROC"],
  [/^FE18:L:registros\.temp_/, "G-T-PROC"],
  [/^FE18:L:registros\.umidade_mistura_pct$/, "G-UMIDADE"],
  // FE19 — dano por umidade induzida
  [/^FE19:A:temperatura_condicionamento$/, "G-T-LAB"],
  [/^FE19:A:temperatura_ensaio_tracao$/, "G-T-LAB", f(0, 60)],
  [/^FE19:A:congelamento_temp_c$/, "G-T-CONGEL"],
  [/^FE19:A:banho_25_h$/, "G-TEMPO-H", f(0, 24)],
  [/^FE19:A:(periodo_condicionamento_h|congelamento_h|banho_60_h)$/, "G-TEMPO-H"],
  [/^FE19:R:diametro_cp$/, "G-DIAM-CP-MM", f(98, 102)],
  [/^FE19:R:(altura_cp_\d|altura_cond_\d)$/, "G-ALT-CP-MM", f(50, 70)],
  [/^FE19:R:massa_/, "G-MASSA-CP"],
  [/^FE19:R:(estabilidade_seca_\d|estabilidade_condicionada_\d)$/, "G-RT"],
  [/^FE19:R:gmm_referencia$/, "G-DENS-MIST"],
  [/^FE19:R:carga_(seca|cond)_\d_n$/, "G-FORCA-N"],
  // FE20 — teor de ligante, granulometria e Marshall
  [/^FE20:A:teor_projeto$/, "G-TEOR-LIGANTE"],
  [/^FE20:A:temperatura_ensaio$/, "G-T-LAB"],
  [/^FE20:R:(tl_m14|tl_m16)$/, "G-MASSA-TL"],
  [/^FE20:R:tl_agua$/, "G-UMIDADE", f(0, 20)],
  [/^FE20:R:tl_filer$/, "G-PCT", f(0, 15)],
  [/^FE20:R:tl_m20$/, "G-CORR-TEOR"],
  [/^FE20:R:tl_fator_corr_rotarex$/, "G-FATOR-ROTAREX"],
  [/^FE20:R:(rice_gmm|rice_gmb_referencia|gmb_projeto)$/, "G-DENS-MIST"],
  [/^FE20:R:gs_agregado$/, "G-GSB"],
  [/^FE20:R:gb_ligante$/, "G-GB"],
  [/^FE20:R:ms_volume_cp$/, "G-VOL", f(400, 600)],
  [/^FE20:C9:(gr_tabela|gr_projeto)\./, "G-PCT"],
  [/^FE20:CR:ms_cp_tabela\.[^.]+\.estabilidade$/, "G-FORCA-KN"],
  [/^FE20:CR:ms_cp_tabela\.[^.]+\.fluxo$/, "G-FLUXO"],
  [/^FE20:CR:ms_cp_tabela\.[^.]+\.(massa_ar|massa_submersa|massa_ssd)$/, "G-MASSA-CP"],
  [/^FE20:CR:ms_cp_tabela\.[^.]+\.espessura_mm$/, "G-ALT-CP-MM"], // altura do CP Marshall (CONFERIR)
  [/^FE20:CR:ms_cp_tabela\.[^.]+\.fator_f$/, "G-FATOR-F"],
  [/^FE20:CR:rt_tabela\.[^.]+\.rt_mpa$/, "G-RT"],
  // FE21 — execução de pista
  [/^FE21:A:temp_projeto_c$/, "G-T-PROC"],
  [/^FE21:A:espessura_camada_cm$/, "G-ESP-CAMADA"],
  [/^FE21:L:registros\.(temp_caminhao|temp_acabadora|temp_rolagem_inicial|temp_rolagem_final)$/, "G-T-PROC"],
  [/^FE21:L:registros\.(temp_ambiente|temp_superficie_pista)$/, "G-T-AMB"],
  [/^FE21:L:registros\.peso_toneladas$/, "G-PESO-T"],
  // FE22 — sonda rotativa
  [/^FE22:R:(massa_cilindro_vazio|massa_cilindro_cheio|cp_massa_ar|cp_massa_imersa|cp_massa_ssd)$/, "G-MASSA-CP"],
  [/^FE22:R:volume_cilindro$/, "G-VOL"],
  [/^FE22:R:umidade_material_pct$/, "G-UMIDADE", f(0, 30)],
  [/^FE22:R:(densidade_maxima_teorica_gmm|gmb_projeto)$/, "G-DENS-MIST"],
  [/^FE22:R:temperatura_material$/, "G-T-PROC"],
  [/^FE22:R:n_golpes$/, "G-GOLPES"],
  [/^FE22:R:(altura_camada|espessura_cp_cm)$/, "G-ESP-CAMADA"],
  // FE24 — Merlin
  [/^FE24:A:fator_correcao$/, "G-FATOR-MERLIN"],
  [/^FE24:L:leituras\.h_colunas_consideradas_centro$/, "G-CONT-MERLIN-H"],
  [/^FE24:L:leituras\./, "G-CONT-MERLIN"],
  // FE33 — densímetro nuclear
  [/^FE33:CR:leituras_tabela\./, "G-DENS-MIST"],
  [/^FE33:R:offset_calibracao_gcm3$/, "G-OFFSET-CAL"],
  [/^FE33:R:desvio_padrao_calibracao_gcm3$/, "G-DESVIO-CAL"],
  [/^FE33:R:(gmb_projeto|densidade_maxima_teorica_gmm|massa_calibracao|leitura_calibracao_diaria)$/, "G-DENS-MIST"],
  [/^FE33:R:(cp_massa_ar|cp_massa_imersa|cp_massa_ssd)$/, "G-MASSA-CP"],
  [/^FE33:R:leitura_umidade_pct$/, "G-UMIDADE", f(0, 30)],
  [/^FE33:R:temperatura_material$/, "G-T-PROC"],
  [/^FE33:R:profundidade_medida$/, "G-PROF-MEDIDA-MM"],
  // FE34 — Rice
  [/^FE34:A:temperatura_ensaio$/, "G-T-LAB"],
  [/^FE34:R:temperatura_agua$/, "G-T-LAB"],
  [/^FE34:R:densidade_agua_T$/, "G-DENS-AGUA"],
  [/^FE34:R:gmb_referencia$/, "G-DENS-MIST"],
  [/^FE34:CR:determinacoes\./, "G-MASSA-CP"],
  // FE36 — umidade
  [/^FE36:L:determinacoes\.massa_/, "G-MASSA-SOLO"],
  // FE38 — textura
  [/^FE38:A:volume_areia_mm3$/, "G-VOL-AREIA-MM3"],
  [/^FE38:L:pontos\.d\d$/, "G-DIM-MANCHA"],
  [/^FE38:L:pontos\.p\d$/, "G-PENDULO"],
];

/** Regra de um campo pela chave, ou `undefined`. */
export function regraDaChave(chave: string): { grandeza: string; aviso?: Faixa } | undefined {
  for (const [padrao, grandeza, aviso] of REGRAS_FAIXA) {
    if (padrao.test(chave)) return aviso ? { grandeza, aviso } : { grandeza };
  }
  return undefined;
}

/** Índice da regra que casa, para o teste que acusa regra sem uso. */
export function indiceDaRegra(chave: string): number {
  return REGRAS_FAIXA.findIndex(([padrao]) => padrao.test(chave));
}

function comFaixasCampo(fe: string, onde: "A" | "R", campo: Campo): Campo {
  if (campo.tipo === "number") {
    if (campo.grandeza || campo.bloqueio) return campo;
    const r = regraDaChave(`${fe}:${onde}:${campo.name}`);
    if (!r) return campo;
    // `min`/`max` antigos ficam só como registro do que o código dizia; com `grandeza` não valem mais.
    return { ...campo, grandeza: r.grandeza, ...(r.aviso ? { aviso: r.aviso } : {}) };
  }
  if (campo.tipo === "table_log_rows" && campo.logRowsConfig) {
    const colunas = campo.logRowsConfig.colunas.map((col): LogRowColuna => {
      if (col.tipo !== "number" || col.formula_expr || col.grandeza || col.bloqueio) return col;
      const r = regraDaChave(`${fe}:L:${campo.name}.${col.name}`);
      return r ? { ...col, grandeza: r.grandeza, ...(r.aviso ? { aviso: r.aviso } : {}) } : col;
    });
    return { ...campo, logRowsConfig: { ...campo.logRowsConfig, colunas } };
  }
  if (campo.tableConfig && campo.tipo === "table_9peneiras") {
    const r = regraDaChave(`${fe}:C9:${campo.name}.${campo.tableConfig.rows[0] ?? ""}`);
    if (!r || campo.tableConfig.grandeza) return campo;
    return { ...campo, tableConfig: { ...campo.tableConfig, grandeza: r.grandeza } };
  }
  if (campo.tableConfig && campo.tipo === "table_replicates") {
    const tc: TableConfig = campo.tableConfig;
    const grandezas: Record<string, string> = { ...(tc.grandezas ?? {}) };
    for (const col of tc.cols ?? []) {
      for (const row of tc.rows) {
        const chaveCelula = `${col}.${row}`;
        if (grandezas[chaveCelula]) continue;
        const r = regraDaChave(`${fe}:CR:${campo.name}.${chaveCelula}`);
        if (r) grandezas[chaveCelula] = r.grandeza;
      }
    }
    return { ...campo, tableConfig: { ...tc, grandezas } };
  }
  return campo;
}

function comFaixasVariante(fe: string, v: FichaSpecVariante): FichaSpecVariante {
  const o = v.overrides;
  return {
    ...v,
    overrides: {
      ...o,
      ...(o.atributos ? { atributos: o.atributos.map((c) => comFaixasCampo(fe, "A", c)) } : {}),
      ...(o.resultado_bruto
        ? { resultado_bruto: o.resultado_bruto.map((c) => comFaixasCampo(fe, "R", c)) }
        : {}),
    },
  };
}

/** Spec com o grupo de grandeza de cada campo numérico digitável preenchido. */
export function comFaixas(spec: FichaSpec): FichaSpec {
  const fe = spec.fe_code;
  return {
    ...spec,
    atributos: spec.atributos.map((c) => comFaixasCampo(fe, "A", c)),
    resultado_bruto: spec.resultado_bruto.map((c) => comFaixasCampo(fe, "R", c)),
    ...(spec.variantes ? { variantes: spec.variantes.map((v) => comFaixasVariante(fe, v)) } : {}),
  };
}
