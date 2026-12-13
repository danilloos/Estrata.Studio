/**
 * Rótulos em português das saídas calculadas de FE02, FE17, FE19, FE20, FE22, FE33 e FE34 (T-283 F8).
 *
 * Fonte única do texto: a grade (Resumo), o Excel e o laudo PDF leem estes rótulos por
 * `rotuloDaSaida` (`_rotulos.ts`), nunca o nome técnico. Só texto de tela: nome de saída,
 * fórmula e código de ficha não mudam. O teste `_rotulos_saidas.test.ts` exige um rótulo
 * para toda saída das sete fichas.
 */

import { FE09_PENEIRAS } from "./FE09_granulometria_agregados";
import { FE12_FRACOES } from "./FE12_indice_forma";

type Rotulos =Readonly<Record<string, string>>;

/** Gera uma entrada por índice (pontos, CPs, determinações). */
function porIndice(indices: readonly (number | string)[], fn: (i: number | string) => Record<string, string>): Rotulos {
  return Object.assign({}, ...indices.map(fn));
}

const PONTOS = [1, 2, 3, 4, 5] as const;
const TRES = [1, 2, 3] as const;

// ---------------------------------------------------------------------------
// FE02 — Compactação e ISC/CBR
// ---------------------------------------------------------------------------
const FE02: Rotulos = {
  ...porIndice(PONTOS, (n) => ({
    [`comp_agua_p${n}`]: `Massa de água do ponto ${n} (g)`,
    [`comp_umidade_p${n}`]: `Umidade do ponto ${n} (%)`,
    [`comp_densidade_umida_p${n}`]: `Densidade úmida do ponto ${n} (g/cm³)`,
    [`comp_densidade_seca_p${n}`]: `Densidade seca do ponto ${n} (g/cm³)`,
    [`cbr_p${n}_254`]: `ISC do ponto ${n} a 2,54 mm (%)`,
    [`cbr_p${n}_508`]: `ISC do ponto ${n} a 5,08 mm (%)`,
    [`cbr_p${n}_final`]: `ISC do ponto ${n} (%)`,
    [`exp_p${n}_delta_mm`]: `Variação do extensômetro do ponto ${n} (mm)`,
    [`exp_p${n}_pct`]: `Expansão do ponto ${n} (%)`,
    [`exp_p${n}_status`]: `Status da expansão do ponto ${n}`,
    [`isc_densidade_imersao_p${n}`]: `Densidade pós-imersão do ponto ${n} (g/cm³)`,
  })),
  comp_umidade_media: "Umidade média (%)",
  comp_umidade_min: "Umidade mínima (%)",
  comp_umidade_max: "Umidade máxima (%)",
  comp_umidade_range: "Amplitude da umidade (%)",
  comp_umidade_stddev: "Desvio-padrão da umidade (%)",
  comp_densidade_seca_media: "Densidade seca média (g/cm³)",
  comp_densidade_seca_min: "Densidade seca mínima (g/cm³)",
  comp_densidade_seca_max: "Densidade seca máxima dos pontos (g/cm³)",
  comp_densidade_seca_range: "Amplitude da densidade seca (g/cm³)",
  comp_densidade_seca_stddev: "Desvio-padrão da densidade seca (g/cm³)",
  comp_densidade_otima: "Densidade seca máxima da curva (g/cm³)",
  comp_umidade_otima: "Umidade ótima (%)",
  comp_delta_densidade_otima: "Diferença entre a densidade máxima e a média (g/cm³)",
  comp_ponto_otimo_idx: "Ponto de densidade máxima (1 a 5)",
  comp_curva_com_pico: "Curva de compactação com pico",
  comp_valida_curva: "Curva de compactação plausível",
  comp_status_otima: "Status da densidade máxima (faixa de plausibilidade)",
  isc_final: "ISC final pela curva (%)",
  isc_expansao_final: "Expansão final pela curva (%)",
  isc_cbr_max: "ISC máximo dos pontos (%)",
  isc_cbr_min: "ISC mínimo dos pontos (%)",
  isc_cbr_range: "Amplitude do ISC (%)",
  isc_cbr_stddev: "Desvio-padrão do ISC (%)",
  isc_expansao_max: "Expansão máxima dos pontos (%)",
  isc_expansao_min: "Expansão mínima dos pontos (%)",
  isc_expansao_range: "Amplitude da expansão (%)",
  isc_densidade_imersao_media: "Densidade pós-imersão média (g/cm³)",
  isc_cbr_classificacao: "Classificação do ISC (1 ótimo, 2 bom, 3 fraco)",
  isc_cbr_status_contrato: "Status do ISC (limite do contrato)",
  isc_expansao_status: "Status da expansão (limite do contrato)",
  isc_valida_global: "Curva com ramo ascendente e descendente",
};

// ---------------------------------------------------------------------------
// FE17 — CAP 50/70
// ---------------------------------------------------------------------------
const FE17: Rotulos = {
  penetracao_media: "Penetração média (dmm)",
  penetracao_desvio_abs: "Amplitude da penetração (dmm)",
  ponto_amolecimento_media: "Ponto de amolecimento médio (°C)",
  ponto_amolecimento_desvio_abs: "Diferença entre as determinações do ponto de amolecimento (°C)",
  rtfot_amolecimento_ajustado: "Aumento do ponto de amolecimento após o RTFOT (°C)",
  rtfot_delta_pa: "Variação do ponto de amolecimento no RTFOT (°C)",
  ductilidade_media: "Ductilidade média (cm)",
  rtfot_perda_massa_pct: "Variação de massa no RTFOT (%)",
  penetracao_index_PI: "Índice de susceptibilidade térmica (PI)",
  visc_135_status: "Status da viscosidade Brookfield a 135 °C",
  visc_150_status: "Status da viscosidade Brookfield a 150 °C",
  visc_177_status: "Status da viscosidade Brookfield a 177 °C",
  fulgor_status: "Status do ponto de fulgor",
  pen_rtfot_media: "Penetração média pós-RTFOT (dmm)",
  pen_retida_pct: "Penetração retida (%)",
  pen_retida_status: "Status da penetração retida",
  duct_rtfot_media: "Ductilidade média pós-RTFOT (cm)",
  duct_rtfot_status: "Status da ductilidade pós-RTFOT",
  pen_status: "Status da penetração",
  pa_status: "Status do ponto de amolecimento",
  duct_status: "Status da ductilidade",
  ist_status: "Status do índice de susceptibilidade térmica",
  perda_massa_status: "Status da variação de massa pós-RTFOT",
  delta_pa_rtfot_status: "Status da variação do ponto de amolecimento pós-RTFOT",
  fe17_avaliados: "Ensaios avaliados (quantidade)",
  fe17_status: "Status geral do CAP",
};

// ---------------------------------------------------------------------------
// FE19 — Dano por umidade induzida
// ---------------------------------------------------------------------------
const FE19: Rotulos = {
  ...porIndice(TRES, (n) => ({
    [`rt_seca_${n}_mpa`]: `RT do CP ${n} seco (MPa)`,
    [`rt_cond_${n}_mpa`]: `RT do CP ${n} condicionado (MPa)`,
    [`rt_seca_${n}_desvio_pct`]: `Desvio da RT do CP ${n} seco (%)`,
    [`rt_cond_${n}_desvio_pct`]: `Desvio da RT do CP ${n} condicionado (%)`,
    [`gmb_seco_${n}`]: `Gmb do CP ${n} seco (g/cm³)`,
    [`var_seco_${n}_pct`]: `Vazios do CP ${n} seco (%)`,
    [`var_seco_${n}_status`]: `Status dos vazios do CP ${n} seco`,
    [`vol_cond_${n}_cm3`]: `Volume do CP ${n} condicionado (cm³)`,
    [`gmb_cond_${n}`]: `Gmb do CP ${n} condicionado (g/cm³)`,
    [`var_cond_${n}_pct`]: `Vazios do CP ${n} condicionado (%)`,
    [`var_cond_${n}_status`]: `Status dos vazios do CP ${n} condicionado`,
    [`grau_saturacao_cond_${n}_pct`]: `Grau de saturação do CP ${n} condicionado (%)`,
    [`grau_saturacao_cond_${n}_status`]: `Status da saturação do CP ${n} condicionado`,
  })),
  volume_medio_cp_cm3: "Volume médio dos CPs (cm³)",
  densidade_bruta_media_seca: "Densidade aparente média do grupo seco (g/cm³)",
  absorcao_media_pct: "Absorção média (%)",
  estabilidade_seca_media: "RT média do grupo seco (MPa)",
  estabilidade_condicionada_media: "RT média do grupo condicionado (MPa)",
  dui_pct: "Razão de resistência à tração retida, RRT (%)",
  perda_resistencia_pct: "Perda de resistência (%)",
  desvio_max_seco_pct: "Desvio máximo do grupo seco (%)",
  dui_status: "Status da RRT",
  vol_vv_pct: "Volume de vazios do grupo seco (%)",
  vol_status_vv: "Status dos vazios (7 % ± 1 %)",
  rt_desvio_status: "Status do desvio das RT (± 10 % da média)",
};

// ---------------------------------------------------------------------------
// FE20 — Teor de ligante, granulometria e Marshall
// ---------------------------------------------------------------------------
const PENEIRAS_FE20: Readonly<Record<string, string>> = {
  "1": '1"',
  "3_4": '3/4"',
  "1_2": '1/2"',
  "3_8": '3/8"',
  "1_4": '1/4"',
  "4": "nº 4",
  "8": "nº 8",
  "16": "nº 16",
  "30": "nº 30",
  "50": "nº 50",
  "100": "nº 100",
  "200": "nº 200",
};

const FE20: Rotulos = {
  ...porIndice(Object.keys(PENEIRAS_FE20), (k) => ({
    [`gr_passando_${k}`]: `Passante na peneira ${PENEIRAS_FE20[k]} (%)`,
    [`gr_proj_passando_${k}`]: `Passante de projeto na peneira ${PENEIRAS_FE20[k]} (%)`,
    [`gr_ft_min_${k}`]: `Faixa de trabalho, mínimo na peneira ${PENEIRAS_FE20[k]} (%)`,
    [`gr_ft_max_${k}`]: `Faixa de trabalho, máximo na peneira ${PENEIRAS_FE20[k]} (%)`,
  })),
  ...porIndice(TRES, (n) => ({
    [`ms_cp${n}_densidade_bulk`]: `Densidade aparente (Gmb) do CP ${n} (g/cm³)`,
    [`ms_cp${n}_absorcao_pct`]: `Absorção do CP ${n} (%)`,
    [`ms_cp${n}_estabilidade_corrigida`]: `Estabilidade corrigida do CP ${n} (kN)`,
    [`ms_cp${n}_espessura_status`]: `Status da espessura do CP ${n}`,
  })),
  // Teor de ligante
  tl_teor_bruto: "Teor de ligante bruto (%)",
  tl_teor_corrigido: "Teor de ligante corrigido (%)",
  tl_delta_projeto: "Diferença para o teor de projeto (p.p.)",
  tl_status_contrato: "Status do teor (tolerância do contrato)",
  tl_teor_classificacao: "Classificação do teor de ligante",
  tl_massa_perda_pct: "Perda de massa na extração (%)",
  tl_perda_classificacao: "Classificação da perda de massa",
  tl_razao_umidade_seco: "Razão umidade/massa seca",
  tl_teor_status_global: "Status global do teor de ligante",
  tl_valida: "Ensaio de teor válido",
  tl_filer_betume_ratio: "Relação fíler/betume",
  tl_status_filer_betume: "Status da relação fíler/betume",
  vol_gse: "Gse — densidade efetiva do agregado (g/cm³)",
  vol_pba: "Pba — ligante absorvido (%)",
  vol_pbe: "Pbe — ligante efetivo (%)",
  // Granulometria
  gr_passante_max: "Passante máximo entre as peneiras (%)",
  gr_passante_min: "Passante mínimo entre as peneiras (%)",
  gr_passante_range: "Amplitude dos passantes (%)",
  gr_pct_material_fino: "Material fino, passante na nº 200 (%)",
  gr_pct_agregado_graudo: "Agregado graúdo (%)",
  gr_status_faixa: "Status da faixa de trabalho",
  // Marshall
  ms_absorcao_status: "Status da absorção",
  ms_estabilidade_media: "Estabilidade média (kN)",
  ms_estabilidade_min: "Estabilidade mínima (kN)",
  ms_estabilidade_max: "Estabilidade máxima (kN)",
  ms_estabilidade_range: "Amplitude da estabilidade (kN)",
  ms_estabilidade_desvio_pct: "Desvio da estabilidade (%)",
  ms_fluxo_media: "Fluência média (mm)",
  ms_fluxo_min: "Fluência mínima (mm)",
  ms_fluxo_max: "Fluência máxima (mm)",
  ms_fluxo_range: "Amplitude da fluência (mm)",
  ms_densidade_bulk_media: "Densidade aparente média, Gmb (g/cm³)",
  ms_densidade_bulk_min: "Densidade aparente mínima, Gmb (g/cm³)",
  ms_densidade_bulk_max: "Densidade aparente máxima, Gmb (g/cm³)",
  ms_densidade_bulk_range: "Amplitude da densidade aparente (g/cm³)",
  ms_status_gmb_grupo: "Status da densidade aparente do grupo",
  ms_status_estabilidade: "Status da estabilidade",
  ms_status_fluxo: "Status da fluência",
  ms_razao_estabilidade_fluxo: "Razão estabilidade/fluência (kN/mm)",
  ms_valida_global: "Ensaio Marshall válido",
  rt_media: "RT média (MPa)",
  rt_status: "Status da resistência à tração (RT)",
  // Rice e volumetria
  rice_densidade_maxima_kgm3: "Densidade máxima medida, Gmm (kg/m³)",
  rice_faixa_gmm_valida: "Gmm dentro da faixa plausível",
  rice_status_correlacao: "Status da correlação Gmm e Gmb",
  rice_gmm_kgm3_status: "Status da Gmm (kg/m³)",
  vol_vv: "Vazios, Vv (%)",
  vol_vam: "Vazios do agregado mineral, VAM (%)",
  vol_pbf: "Relação betume-vazios, RBV (%)",
  vol_grau_compactacao: "Grau de compactação do CP (%)",
  vol_status_vv: "Status dos vazios (Vv)",
  vol_status_vam: "Status do VAM",
  vol_status_pbf: "Status da relação betume-vazios (RBV)",
  vol_status_gc: "Status do grau de compactação",
  vol_classificacao: "Classificação da volumetria",
  vol_vv_faixa_qualitativa: "Faixa qualitativa dos vazios",
  vol_status_global: "Status global da volumetria",
  // Classificação interna e aprovação do lote
  isc_estabilidade_classificacao: "Classificação da estabilidade",
  isc_fluxo_classificacao: "Classificação da fluência",
  isc_vv_classificacao: "Classificação dos vazios (Vv)",
  isc_vam_classificacao: "Classificação do VAM",
  isc_pbf_classificacao: "Classificação da relação betume-vazios (RBV)",
  isc_teor_classificacao: "Classificação do teor (resumo interno)",
  isc_status_contrato_global: "Status contratual global (aprovação do lote)",
  isc_valida_global: "Ensaio válido (validação global)",
  isc_indice_qualidade: "Índice de qualidade (0 a 6)",
  isc_status_geral: "Classificação geral pelo índice de qualidade",
  isc_marshall_score: "Pontuação Marshall (0 a 4)",
  isc_volumetria_score: "Pontuação da volumetria",
  isc_estabilidade_especifica: "Estabilidade específica (kN por g/cm³)",
  isc_teor_proximidade_pct: "Proximidade do teor de projeto (%)",
  isc_classificacao_final: "Classificação final",
  isc_status_reprovado: "Reprovado pela validação global",
  isc_delta_estabilidade_media_pct: "Amplitude da estabilidade sobre a média (%)",
  isc_delta_fluxo_pct: "Amplitude da fluência sobre a média (%)",
  isc_delta_densidade_pct: "Amplitude da densidade sobre a média (%)",
  isc_estabilidade_amplitude: "Amplitude relativa da estabilidade (%)",
  isc_estabilidade_status_cv: "Status da variação da estabilidade",
  isc_faixa_status: "Status da faixa (Vv e VAM)",
  isc_marshall_global: "Resultado global do Marshall",
  isc_teor_global: "Resultado global do teor",
};

// ---------------------------------------------------------------------------
// FE22, FE33, FE34 — densidade de campo e Rice
// ---------------------------------------------------------------------------
const FE22: Rotulos = {
  densidade_campo_umida: "Densidade de campo úmida (g/cm³)",
  densidade_campo_seca: "Densidade de campo seca, Gmb (g/cm³)",
  gc_pct: "Grau de compactação, GC (%)",
  vazios_pct: "Vazios de campo (%)",
  vv_status: "Status dos vazios de campo",
  gc_status: "Status do grau de compactação",
  massa_material_liquida: "Massa líquida do cilindro (g)",
  espessura_desvio_pct: "Desvio da espessura (%)",
  espessura_status: "Status da espessura",
  cp_absorcao_pct: "Absorção do CP (%)",
  cp_absorcao_status: "Status da absorção do CP",
};

const FE33: Rotulos = {
  leitura_densidade_umida: "Leitura média do densímetro (g/cm³)",
  densidade_campo_umida: "Densidade de campo úmida (g/cm³)",
  densidade_campo_seca: "Densidade de campo seca, Gmb (g/cm³)",
  gc_pct: "Grau de compactação, GC (%)",
  vazios_pct: "Vazios de campo (%)",
  gc_status: "Status do grau de compactação",
  calibracao_status: "Status da calibração do traço",
  cp_absorcao_pct: "Absorção do CP (%)",
  cp_absorcao_status: "Status da absorção do CP",
  desvio_calibracao_pct: "Desvio da verificação diária (%)",
};

const FE34: Rotulos = {
  ...porIndice(TRES, (n) => ({ [`gmm_det${n}`]: `Gmm da determinação ${n}` })),
  gmm: "Gmm médio",
  gmm_desvio_max: "Desvio máximo entre as determinações e a média",
  gmm_replicas_status: "Status das determinações (± 0,020 g/cm³ da média)",
  densidade_maxima_teorica_kgm3: "Densidade máxima teórica (kg/m³)",
  volume_amostra_cm3: "Volume da amostra (cm³)",
  vv_pct: "Vazios, Vv (%)",
  faixa_gmm_valida: "Gmm dentro da faixa plausível",
  densidade_referencia_25c: "Densidade máxima referida a 25 °C (kg/m³)",
};

// ---------------------------------------------------------------------------
// Fichas que já saíam pelo gerador genérico: só os resultados que não tinham rótulo de fórmula
// ---------------------------------------------------------------------------
const FE07: Rotulos = porIndice([1, 2], (n) => ({
  [`fc_cp${n}_relacao_hd`]: `Relação altura/diâmetro do CP ${n}`,
  [`fc_cp${n}_fator_correcao`]: `Fator de correção do CP ${n}`,
  [`fc_cp${n}_area_cm2`]: `Área do CP ${n} (cm²)`,
  [`fc_cp${n}_tensao_mpa`]: `Resistência do CP ${n} (MPa)`,
  [`fc_cp${n}_tensao_corrigida_mpa`]: `Resistência corrigida do CP ${n} (MPa)`,
}));

const FE08: Rotulos = porIndice([1, 2], (n) => ({ [`tf_cp${n}_tensao_mpa`]: `Resistência à tração na flexão do CP ${n} (MPa)` }));

/** Peneira da FE09 como aparece na tabela da ficha: 3/4", nº 4. */
const FE09: Rotulos = {
  hig_agua_g: "Massa de água higroscópica (g)",
  hig_seco_g: "Massa seca da amostra higroscópica (g)",
  umidade_efetiva_pct: "Umidade efetiva (%)",
  res_entre_10_200_pct: "Passante entre as peneiras nº 10 e nº 200 (%)",
  ...porIndice(FE09_PENEIRAS.map((p) => p.row), (row) => {
    const rotulo = FE09_PENEIRAS.find((p) => p.row === row)!.rotulo;
    return {
      [`pn_pass_g_${row}`]: `Massa passante na peneira ${rotulo} (g)`,
      [`pn_pct_${row}`]: `Passante na peneira ${rotulo} (%)`,
      [`pn_st_${row}`]: `Status da peneira ${rotulo} (faixa)`,
    };
  }),
};

const FE12: Rotulos = {
  soma_fi_pct: "Soma dos Fi (%)",
  ...porIndice(FE12_FRACOES.map((x) => x.row), (row) => {
    const rotulo = FE12_FRACOES.find((x) => x.row === row)!.rotulo;
    return {
      [`fi_${row}`]: `Fi da fração ${rotulo} (%)`,
      [`ni_${row}`]: `Grãos a medir na fração ${rotulo}`,
      [`n_med_${row}`]: `Grãos medidos na fração ${rotulo}`,
      [`contagem_ok_${row}`]: `Contagem confere na fração ${rotulo}`,
    };
  }),
};

const LIGANTE_MODIFICADO: Rotulos = {
  ponto_fulgor_corrigido: "Ponto de fulgor corrigido (°C)",
  separacao_fase_delta: "Diferença de ponto de amolecimento na separação de fase (°C)",
  penetracao_rtfot_pct: "Penetração retida após o RTFOT (%)",
  variacao_pa_rtfot: "Variação do ponto de amolecimento após o RTFOT (°C)",
  recuperacao_elastica_rtfot_pct: "Recuperação elástica após o RTFOT (%)",
  variacao_massa_pct: "Variação de massa no RTFOT (%)",
  pa_rtfot_status: "Status da variação do ponto de amolecimento após o RTFOT",
  pen_status: "Status da penetração",
  fulgor_status: "Status do ponto de fulgor",
  sep_fase_status: "Status da separação de fase",
  pen_retida_status: "Status da penetração retida",
  rec_el_rtfot_status: "Status da recuperação elástica após o RTFOT",
  massa_status: "Status da variação de massa",
};

const FE14: Rotulos = { ...LIGANTE_MODIFICADO, viscosidade_175_media: "Viscosidade média a 175 °C (cP)" };

const FE15: Rotulos = {
  ...LIGANTE_MODIFICADO,
  viscosidade_135_media: "Viscosidade média a 135 °C (cP)",
  viscosidade_150_media: "Viscosidade média a 150 °C (cP)",
  viscosidade_177_media: "Viscosidade média a 177 °C (cP)",
  visc_135_status: "Status da viscosidade a 135 °C",
  visc_150_status: "Status da viscosidade a 150 °C",
  visc_177_status: "Status da viscosidade a 177 °C",
  pa_status: "Status do ponto de amolecimento",
  rec_el_status: "Status da recuperação elástica",
  rec_el_retida_status: "Status da recuperação elástica retida",
  pa_rtfot_status: "Status da variação do ponto de amolecimento após o RTFOT",
};

/** Rótulo de saída por código de ficha. Código ausente = ficha que ainda usa só o rótulo da fórmula. */
export const ROTULOS_SAIDAS_POR_FE: Readonly<Record<string, Rotulos>> = {
  FE02,
  FE07,
  FE08,
  FE09,
  FE12,
  FE14,
  FE15,
  FE17,
  FE19,
  FE20,
  FE22,
  FE33,
  FE34,
};
