/**
 * Colunas da planilha-modelo de sondagens — SPECS-Pavicycle.studio.md §Sondagens §7.
 *
 * Fonte única: o parser (`planilha.ts`) e o gerador do modelo
 * (`scripts/gerar-modelo-sondagens.mjs`) leem DAQUI. Este arquivo não importa nada
 * (só tipos) para o script rodar no Node puro, sem bundler.
 *
 * Cabeçalho da planilha = `Rótulo pt-BR (CÓDIGO_AGS4)`; o parser casa pelo código
 * entre parênteses, então o rótulo pode ser editado. Os códigos LOCA_/GEOL_/ISPT_/
 * WSTG_/CORE_ seguem o AGS4 onde ele tem o campo; o resto usa o mesmo prefixo.
 */
export type AbaPlanilha = "LOCA" | "GEOL" | "ISPT" | "WSTG" | "CORE" | "DPRB" | "LAB";

export interface ColunaPlanilha {
  chave: string;
  rotulo: string;
  ags4: string;
  obrigatoria: boolean;
  /** Valores aceitos (vira lista suspensa no modelo). */
  lista?: readonly string[];
}

const c = (chave: string, rotulo: string, ags4: string, obrigatoria = false, lista?: readonly string[]): ColunaPlanilha => ({
  chave,
  rotulo,
  ags4,
  obrigatoria,
  ...(lista ? { lista } : {}),
});

const SIM_NAO = ["Sim", "Não"] as const;

export const COLUNAS: Record<AbaPlanilha, ColunaPlanilha[]> = {
  LOCA: [
    c("codigo", "Furo", "LOCA_ID", true),
    c("tipo", "Tipo", "LOCA_TYPE", true, ["SP", "TR", "PI", "PP", "RT", "MI", "DCP"]),
    c("finalidade", "Finalidade", "LOCA_PURP"),
    c("executora", "Executora", "LOCA_CONT"),
    c("laboratorio", "Laboratório", "LOCA_LAB"),
    c("responsavel_tecnico", "Responsável técnico", "LOCA_RESP"),
    c("crea", "CREA", "LOCA_CREA"),
    c("art", "ART", "LOCA_ART"),
    c("sondador", "Sondador", "LOCA_DRLR"),
    c("documento_numero", "Nº do documento", "LOCA_DOCN"),
    c("documento_revisao", "Revisão do documento", "LOCA_DOCR"),
    c("os_contrato", "Contrato / OS", "LOCA_OS"),
    c("origem_dado", "Origem do dado", "LOCA_SRCE", false, ["concessão", "acervo DNIT", "acervo de terceiro"]),
    c("origem_ref", "Lote / projeto / contrato da origem", "LOCA_SRCR"),
    c("data_documento", "Data do documento (referência)", "LOCA_DOCD"),
    c("data_inicio", "Data de início", "LOCA_STAR"),
    c("data_fim", "Data de término", "LOCA_ENDD"),
    c("prof_programada_m", "Prof. programada m", "LOCA_PDEP"),
    c("prof_final_m", "Prof. final m", "LOCA_FDEP", true),
    c("criterio_paralisacao", "Critério de paralisação", "LOCA_STOP"),
    c("paralisacao_obs", "Obs. da paralisação", "LOCA_STOO"),
    c("revestimento_diam_mm", "Revestimento diâm. mm", "LOCA_CASD"),
    c("revestimento_comp_m", "Revestimento compr. m", "LOCA_CASL"),
    c("amostrador_de_mm", "Amostrador diâm. externo mm", "LOCA_SMPE"),
    c("amostrador_di_mm", "Amostrador diâm. interno mm", "LOCA_SMPI"),
    c("martelo_kg", "Martelo kg", "LOCA_HAMW"),
    c("queda_cm", "Altura de queda cm", "LOCA_HAMH"),
    c("sistema", "Sistema de percussão", "LOCA_HAMS", false, ["manual", "automático"]),
    c("diametro_trado_pol", "Diâmetro do trado pol", "LOCA_AUGD"),
    c("rodovia", "Rodovia", "LOCA_ROAD"),
    c("km", "Km", "LOCA_CNGE"),
    c("km_snv", "Km SNV", "LOCA_CSNV"),
    c("km_estimado", "Km estimado por correlação", "LOCA_CEST", false, SIM_NAO),
    c("estaca", "Estaca de projeto", "LOCA_STAC"),
    c("estaqueamento", "Referencial do estaqueamento", "LOCA_STRF"),
    c("lado", "Lado ou faixa", "LOCA_SIDE", false, ["LD", "LE", "eixo", "canteiro"]),
    c("afastamento_m", "Afastamento m", "LOCA_OFFS"),
    c("utm_e", "UTM leste m", "LOCA_NATE"),
    c("utm_n", "UTM norte m", "LOCA_NATN"),
    c("utm_fuso", "Zona (fuso) UTM", "LOCA_ZONE"),
    c("datum", "Datum", "LOCA_DATM", false, ["SIRGAS 2000", "SAD69", "WGS84"]),
    c("datum_inferido", "Fuso/datum inferido", "LOCA_DATI", false, SIM_NAO),
    c("lat", "Latitude", "LOCA_LAT"),
    c("lng", "Longitude", "LOCA_LON"),
    // Janela de pavimento (só furo PP). Listas = rótulos das telas; o teste do leitor confere cada valor.
    c("pav_pista", "Via", "LOCA_PVRD", false, ["Pista principal", "Via marginal", "Alça de acesso"]),
    c("pav_tipo_pista", "Tipo de pista", "LOCA_PVCW", false, ["Pista simples", "Pista dupla"]),
    c("pav_faixa", "Faixa de tráfego", "LOCA_PVLN", false, ["Faixa 1", "Faixa 2", "Faixa 3", "Acostamento"]),
    c("pav_sentido", "Sentido", "LOCA_PVDR", false, ["Crescente", "Decrescente"]),
    c("janela_comprimento_cm", "Comprimento da janela cm", "LOCA_TPLN"),
    c("janela_largura_cm", "Largura da janela cm", "LOCA_TPWD"),
    c("janela_defeitos", "Defeitos da superfície", "LOCA_PDIS"),
    c("cota_boca_m", "Cota boca m", "LOCA_GL"),
    c("cota_origem", "Origem da cota", "LOCA_GLOR", false, ["levantamento RN", "arbitrária", "cota do boletim"]),
    c("observacao", "Observação", "LOCA_REM"),
  ],
  GEOL: [
    c("furo", "Furo", "LOCA_ID", true),
    c("prof_de_m", "Prof. de", "GEOL_TOP", true),
    c("prof_ate_m", "Prof. até", "GEOL_BASE", true),
    c("descricao", "Descrição", "GEOL_DESC", true),
    c("unidade", "Unidade", "GEOL_GEOL"),
    c("cor", "Cor", "GEOL_COL"),
    c("consistencia_compacidade", "Consistência / compacidade", "GEOL_CONS"),
    c("origem", "Origem", "GEOL_ORIG", false, ["aterro", "transportado", "residual", "saprolito", "rocha alterada", "rocha sã", "pavimento"]),
    c("funcao_pavimento", "Função no pavimento", "GEOL_PFUN", false, ["revestimento", "base", "sub-base", "reforço", "subleito"]),
    c("material_pavimento", "Material do pavimento", "GEOL_PMAT"),
    // Camada de pavimento (furos PP e PI): material da lista e estado visto em campo.
    c("material_pavimento_cod", "Material da lista", "GEOL_PMCD", false, [
      "Concreto asfáltico", "Tratamento superficial", "Brita graduada", "Solo-cimento", "Macadame", "Solo estabilizado",
      "Paralelepípedo", "Concreto de cimento", "Outro",
    ]),
    c("tipo_camada_outro", "Tipo do material Outro", "GEOL_PMTY", false, ["Asfáltica", "Granular", "Cimentada", "Solo"]),
    c("estados_pavimento", "Estado da camada", "GEOL_PSTA"),
    c("estado_outro_texto", "Descrição do estado Outro", "GEOL_PSTO"),
    c("estados_visuais", "Estado visto a olho, a confirmar", "GEOL_PSTV"),
    c("lente", "Lente", "GEOL_LENS", false, SIM_NAO),
    c("amostra_codigo", "Amostra", "GEOL_SAMP"),
    c("hrb", "HRB", "GEOL_HRB"),
    c("sucs", "SUCS", "GEOL_SUCS"),
    c("mct", "MCT", "GEOL_MCT"),
    c("umidade_pct", "Umidade natural %", "GEOL_MC"),
    c("observacao", "Observação", "GEOL_REM"),
  ],
  ISPT: [
    c("furo", "Furo", "LOCA_ID", true),
    c("prof_m", "Prof. m", "ISPT_TOP", true),
    c("golpes_1", "Golpes 1ª", "ISPT_INC1"),
    c("golpes_2", "Golpes 2ª", "ISPT_INC2"),
    c("golpes_3", "Golpes 3ª", "ISPT_INC3"),
    c("pen_1_cm", "Penetração 1ª cm", "ISPT_PEN1"),
    c("pen_2_cm", "Penetração 2ª cm", "ISPT_PEN2"),
    c("pen_3_cm", "Penetração 3ª cm", "ISPT_PEN3"),
    c("amostra_codigo", "Amostra", "ISPT_SAMP"),
    c("metodo_avanco", "Método de avanço", "ISPT_METH", false, ["TC", "TH", "lavagem"]),
  ],
  WSTG: [
    c("furo", "Furo", "LOCA_ID", true),
    c("tipo", "Tipo de leitura", "WSTG_TYPE", true, ["inicial", "24h", "outro"]),
    c("data", "Data", "WSTG_DATE"),
    c("hora", "Hora", "WSTG_TIME"),
    c("nao_encontrado", "NA não encontrado", "WSTG_NF", false, SIM_NAO),
    c("prof_na_m", "Prof. do NA m", "WSTG_DPTH"),
    c("prof_furo_m", "Prof. do furo na leitura m", "WSTG_BDEP"),
  ],
  CORE: [
    c("furo", "Furo", "LOCA_ID", true),
    c("prof_de_m", "Prof. de", "CORE_TOP", true),
    c("prof_ate_m", "Prof. até", "CORE_BASE", true),
    c("diametro", "Diâmetro", "CORE_DIAM", false, ["NX", "HX", "BX", "HQ", "NQ"]),
    c("recuperacao_pct", "Recuperação %", "CORE_PREC"),
    c("rqd_pct", "RQD %", "CORE_RQD"),
    c("grau_alteracao", "Grau de alteração", "CORE_WEAT", false, ["A1", "A2", "A3", "A4"]),
    c("grau_fraturamento", "Grau de fraturamento", "CORE_FRAC", false, ["F1", "F2", "F3", "F4", "F5"]),
    c("observacao", "Observação", "CORE_REM"),
  ],
  // Penetrômetro dinâmico (AGS4 DPRB): penetração acumulada após cada série de golpes.
  DPRB: [
    c("furo", "Furo", "LOCA_ID", true),
    c("prof_mm", "Penetração acumulada mm", "DPRB_DPTH", true),
    c("golpes", "Golpes da série", "DPRB_BLOW", true),
  ],
  // Laboratório por camada (T-195): cada linha vira ensaios ligados à camada da amostra.
  LAB: [
    c("furo", "Furo", "LOCA_ID", true),
    c("amostra_codigo", "Amostra", "SAMP_ID", true),
    c("data_ensaio", "Data do ensaio", "LAB_DATE"),
    c("laboratorio", "Laboratório", "LAB_LAB"),
    c("p_2pol", "Passante 2\" %", "GRAD_2"),
    c("p_1pol", "Passante 1\" %", "GRAD_1"),
    c("p_3_4pol", "Passante 3/4\" %", "GRAD_34"),
    c("p_3_8pol", "Passante 3/8\" %", "GRAD_38"),
    c("p_n4", "Passante nº 4 %", "GRAD_N4"),
    c("p_n10", "Passante nº 10 %", "GRAD_N10"),
    c("p_n40", "Passante nº 40 %", "GRAD_N40"),
    c("p_n200", "Passante nº 200 %", "GRAD_N200"),
    c("ll_pct", "LL %", "LLPL_LL"),
    c("ip_pct", "IP %", "LLPL_PI"),
    c("ig", "IG", "LAB_IG"),
    c("hrb", "HRB", "LAB_HRB"),
    c("energia", "Energia de compactação", "CMPG_ENER", false, ["normal", "intermediária", "modificada"]),
    c("dens_max_g_cm3", "Massa esp. aparente seca máx. g/cm³", "CMPG_MAXD"),
    c("umid_otima_pct", "Umidade ótima %", "CMPG_MCOP"),
    c("isc_pct", "ISC %", "CBRT_CBR"),
    c("expansao_pct", "Expansão %", "CBRT_SWEL"),
    c("dens_in_situ_g_cm3", "Massa esp. aparente seca in situ g/cm³", "IDEN_DDEN"),
    c("umid_in_situ_pct", "Umidade in situ %", "IDEN_MC"),
    c("gc_pct", "Grau de compactação %", "IDEN_GC"),
  ],
};

export const ABAS_PLANILHA: readonly AbaPlanilha[] = ["LOCA", "GEOL", "ISPT", "WSTG", "CORE", "DPRB", "LAB"];

/** Texto do cabeçalho: `Rótulo (CÓDIGO_AGS4)`. */
export const cabecalhoDaColuna = (col: ColunaPlanilha): string => `${col.rotulo} (${col.ags4})`;

/** Limites do arquivo (um erro único acima deles; nada é lido). */
export const MAX_FUROS_IMPORTACAO = 2000;
export const MAX_FILHAS_IMPORTACAO = 50000;
