import { z, msgTipo } from "@/lib/zod";
import { isOneOf } from "@/lib/domain/lista";
import { ROTULO_031, SERIE_031, TOLERANCIA_031 } from "@/lib/domain/ficha_catalogo/FE20_teor_granul_marshall";
import { FE04_CAMADAS, FE04_CAMADA_ROTULO } from "@/lib/domain/ficha_catalogo/FE04_compactacao_in_situ";

/**
 * Limites de aceite (Fase 4 do plano dos 5 módulos — §9 P2 do
 * Reorganizacao_5_Modulos): os 4 valores escalares que eram hardcoded
 * viram configuração cascata tenant→obra.
 *
 * Autoridade: supabase/migrations/0044_limite_aceite.sql + este schema
 * (defaults normativos + validação "só mais restritivo").
 *
 * Regra inegociável (§9 P2): o contrato do cliente só pode ser MAIS
 * RESTRITIVO que a norma — validar na escrita com `ehMaisRestritivo`.
 */

// ----------------------------------------------------------------------------
// Tipos e defaults normativos (a norma é o piso — o contrato aperta)
// ----------------------------------------------------------------------------

export const LIMITE_TIPOS = [
  "meta_gc",
  "tolerancia_teor",
  "faixa_temperatura",
  "tolerancia_espessura",
  "volumetria_vv",
  "volumetria_rbv",
  "volumetria_vam",
  "tolerancia_teor_contrato",
  "grau_compactacao",
  "temperatura_mistura",
  "dui_rrt",
  "isc_expansao",
  "rt_minima",
  // T-227 S3a.1 (DECISÃO-51, migration 0122)
  "umidade_mistura",
  "filer_betume",
  "marshall_cp",
  "tolerancia_densidade",
  "iri",
  // T-227 S3a.7 (DECISÃO-55, migration 0123)
  "faixa_trabalho",
  // T-227 S3b.1 (DECISÃO-57, migration 0124)
  "gc_solo",
  "umidade_compactacao",
  // T-227 S3d.1 (DECISÃO-59/60, migration 0125) — ligantes
  "cap_50_70",
  "cap_polimero_60_85",
  "asfalto_borracha",
  // T-251 (migration 0149) — CAP 30/45 como variante da FE17
  "cap_30_45",
  // T-252 (migration 0150) — Vv de campo do testemunho (FE22)
  "vv_campo",
  // T-252 (migration 0151) — umidade do agregado (FE36) e equivalente de areia (FE06)
  "umidade_agregado",
  "equivalente_areia",
  // T-252 (migration 0152) — textura do pavimento (FE38)
  "textura_pista",
  // T-232 (migration 0159) — índice de forma com paquímetro (FE12)
  "indice_forma",
] as const;
export type LimiteTipo = (typeof LIMITE_TIPOS)[number];

export const LIMITE_TIPO_LABEL: Record<LimiteTipo, string> = Object.freeze({
  meta_gc: "Meta de GC (grau de compactação)",
  tolerancia_teor: "Tolerância de teor de ligante (por %RAP)",
  faixa_temperatura: "Faixa de temperatura",
  tolerancia_espessura: "Tolerância de espessura",
  volumetria_vv: "FE20 — Vv (vazios da mistura) por camada",
  volumetria_rbv: "FE20 — RBV/PBF (relação betume/vazios)",
  volumetria_vam: "FE20 — VAM mínimo por TNM × Vv",
  tolerancia_teor_contrato: "FE20 — Tolerância de teor vs. projeto",
  grau_compactacao: "FE20 — Grau de compactação (GC sobre a Gmb de projeto)",
  temperatura_mistura: "Temperatura da mistura — tolerância sobre o projeto e piso de compactação",
  dui_rrt: "FE19 — RRT mínima do dano por umidade induzida (DUI)",
  isc_expansao: "FE02 — ISC mínimo e expansão máxima por camada",
  rt_minima: "FE20 — Resistência à tração por compressão diametral (RT) mínima",
  umidade_mistura: "FE18 — Umidade máxima da mistura",
  filer_betume: "FE20 — Relação fíler/betume",
  marshall_cp: "FE20 — Marshall: absorção, espessura do CP, estabilidade e fluência",
  tolerancia_densidade: "FE34/FE20/FE33 — Tolerâncias de densidade (Gmm réplicas, Gmb do grupo, calibração do densímetro)",
  iri: "FE24 — IRI máximo no recebimento (pavimento novo / restauração)",
  faixa_trabalho: "FE20 — Tolerância da faixa de trabalho granulométrica (por peneira)",
  gc_solo: "FE04 — GC mínimo do solo compactado por camada (frasco de areia)",
  umidade_compactacao: "FE04 — Umidade de compactação: folga abaixo e acima da ótima, por camada",
  cap_50_70: "FE17 — CAP 50/70: limites de aceitação do ligante",
  cap_30_45: "FE17 (variante CAP 30/45) — limites de aceitação do ligante",
  vv_campo: "FE22 — Vv de campo do testemunho (pela Gmm)",
  umidade_agregado: "FE36 — Umidade máxima do agregado graúdo e do miúdo",
  equivalente_areia: "FE06 — Equivalente de areia mínimo",
  textura_pista: "FE38 — Textura do pavimento: mancha de areia (HS) e pêndulo (VDR)",
  indice_forma: "FE12 — Índice de forma do agregado graúdo (paquímetro)",
  cap_polimero_60_85: "FE15 — CAP modificado por polímero 60/85: limites de aceitação do ligante",
  asfalto_borracha: "FE14 — Asfalto-borracha (AB-8 e AB-22): limites de aceitação do ligante",
});

/** ES DNIT de cada camada da FE04 (método: DNIT 458/2025-ME; umidade: DNIT 456/2025-ME). */
const FE04_NORMA_CAMADAS =
  "DNIT 108/2009-ES (aterro: corpo e camada final), DNIT 138/2010-ES (reforço do subleito), DNIT 139/2010-ES (sub-base), DNIT 141/2022-ES (base); valores provisórios, CONFERIR no texto de cada ES";

export const LIMITE_TIPO_NORMA: Record<LimiteTipo, string> = Object.freeze({
  meta_gc:
    "DNIT 031/2024-ES §7.3.1 e Anexo E (GC 97 % a 100 % da Gmb de projeto); política do cliente, asfalto 14",
  tolerancia_teor: "Regra de teor por %RAP (R4 do ensaio de campo)",
  faixa_temperatura: "DNIT 031/2024-ES §4 c), §5.4.11 e §7.3.1",
  tolerancia_espessura: "DNIT 031/2024-ES §7.3.2 e Anexo E",
  volumetria_vv: "DNIT 031/2024-ES Tab. 4 (Vv 3 a 5 %)",
  volumetria_rbv: "DNIT 031/2024-ES Tab. 4 (RBV 65 a 75 %)",
  volumetria_vam: "DNIT 031/2024-ES Tab. 5 (VAM mínimo por TNM × Vv)",
  tolerancia_teor_contrato: "DNIT 031/2024-ES §7.2.2 (±0,3 %)",
  grau_compactacao:
    "DNIT 031/2024-ES §7.3.1 (97–100 % da Gmb de projeto); 92–100 % sobre Gmm é indicador interno",
  temperatura_mistura:
    // DECISÃO-497: 145 °C, 177 °C e ±5 °C ficam, mas nenhum foi conferido no texto da norma.
    "Padrão do sistema, sem fonte confirmada",
  dui_rrt: "DNIT 031/2024-ES Tab. 4 (RRT ≥ 70 %); método DNIT 180/2018-ME",
  isc_expansao:
    "DNIT 108/2009-ES §4.1/§4.2 (aterro), DNIT 138/2010-ES §5.1 c (reforço), DNIT 139/2010-ES §5.1 c (sub-base), DNIT 141/2022-ES §5.1 (base: 60 % para N ≤ 5·10⁶, 80 % acima); política do cliente, solos 01/03/05/07/08",
  rt_minima: "DNIT 031/2024-ES Tab. 4 (RT ≥ 0,65 MPa)",
  umidade_mistura: "DNIT 031/2024-ES §7.2.4 b) e Anexo E (umidade < 0,3 %)",
  filer_betume: "DNIT 031/2024-ES Tab. 4 (relação fíler/betume 0,6 a 1,6)",
  marshall_cp:
    "DNIT 428/2022-ME §6.1.4 (absorção ≤ 2 %); DNIT 447/2024-ME §7 (CP 63,5 ± 2,5 mm); DNIT 031/2024-ES Tab. 4 e Anexo E (estabilidade ≥ 500 kgf = 4,903 kN); fluência 2 a 4 mm (indicador interno)",
  tolerancia_densidade:
    "DNIT 427/2020-ME §8 a (réplicas do Gmm ≤ 0,020 g/cm³); SPECS §Qualidade-Formulas-R3 §5 (Gmb do grupo < 0,020 g/cm³)",
  iri: "DNIT 442/2023-PRO (IRI ≤ 1,9 m/km pavimento novo; ≤ 2,4 m/km restauração)",
  faixa_trabalho: "DNIT 031/2024-ES Tab. 3",
  gc_solo: FE04_NORMA_CAMADAS,
  umidade_compactacao: FE04_NORMA_CAMADAS,
  cap_50_70: "DNIT 095/2006-EM Tab. 1 (CAP 50/70); método de penetração DNIT 155/2010-ME",
  cap_30_45: "DNIT 095/2006-EM Tab. 1 (CAP 30/45); método de penetração DNIT 155/2010-ME",
  umidade_agregado: "política do cliente, asfalto 04 (graúdo ≤ 3 %, miúdo ≤ 4 %); a norma não fixa o limite — CONFERIR DNIT 456/2025-ME",
  indice_forma: "DNIT 425/2020-ME (método, sem limite); DNIT 031/2024-ES p. 6 item c e Tabela da p. 31 (I ≤ 2,0 pelo paquímetro, na dosagem, individual)",
  textura_pista: "DNIT 031/2024-ES (VDR ≥ 47; HS definido em projeto, Anexo D); política do cliente, asfalto 20 (HS de 0,6 a 1,2 mm, piso 0,4 mm)",
  equivalente_areia: "DNIT 450/2024-ME; política do cliente, asfalto 02 e asfalto 04 (EA ≥ 55 %) — CONFERIR",
  vv_campo: "DNIT 428/2022-ME §7.4 (cálculo do Vv); a norma não fixa limite de campo — 3 a 8 % é da política do cliente (asfalto 14)",
  cap_polimero_60_85: "DNIT 129/2011-EM Tab. 1 (CAP modificado por polímero elastomérico 60/85)",
  asfalto_borracha: "DNIT 111/2009-EM Tab. 1 (cimento asfáltico modificado por borracha de pneus, AB-8 e AB-22)",
});

/** Meta de GC — default 97% (DNIT 031/2024-ES §7.3.1 e Anexo E: GC 97 % a 100 %
 * da Gmb de projeto; política do cliente, asfalto 14; motor em lib/ensaio_campo/regras.ts).
 * Mais restritivo = maior. */
export const META_GC_NORMATIVO = { min_percent: 97 } as const;

/** Teor por %RAP (R4, toleranciaTeorR4). Mais restritivo = menor. */
export const TOLERANCIA_TEOR_NORMATIVO = {
  pp_ate_20_rap: 0.7,
  pp_20_30_rap: 0.4,
  pp_acima_30_rap: 0.3,
} as const;

/** Temperatura — DNIT 031/2024-ES: aplicação ±5 °C do projeto (§7.3.1);
 * superfície da pista > 10 °C (§4 c); tráfego só abaixo do ponto de
 * amolecimento do CAP (§5.4.11) — 46 °C = PA mínimo do CAP 50/70
 * (DNIT 095/2006-EM Tab. 1); ajustar por obra para outro ligante.
 * Aplicação ±tol (menor = mais restritivo); superfície mínima (maior = mais
 * restritivo); tráfego máxima (menor = +). Antes (regra anterior): tráfego 60 °C. */
export const FAIXA_TEMPERATURA_NORMATIVO = {
  aplicacao_tol_c: 5,
  ambiente_min_c: 10,
  trafego_max_c: 46,
  // T-227 S3a.1 — DNIT 031/2024-ES §4 c): camada com espessura < 3 cm exige superfície > 15 °C.
  // Maior = mais restritivo (mais camadas caem no piso de 15 °C).
  ambiente_min_fino_c: 15,
  espessura_fina_cm: 3,
} as const;

/** Espessura — DNIT 031/2024-ES §7.3.2 e Anexo E: ±5 % da espessura de
 * projeto, no mínimo a cada 100 m. Mais restritivo = menores.
 * Antes (regra anterior): janela de 500 m. */
export const TOLERANCIA_ESPESSURA_NORMATIVO = {
  tol_percent: 5,
  janela_m: 100,
  // T-227 S4 (DECISÃO-64): tolerância da MÉDIA do lote; default = individual, o cliente aperta (S5).
  tol_media_percent: 5,
} as const;

/** FE20 Vv — DNIT 031/2024-ES Tab. 4: 3 a 5 % para todas as camadas (o binder
 * 4–6 % da regra anterior só vale se o projeto da obra o fixar). Mais restritivo =
 * faixa mais estreita. */
export const VOLUMETRIA_VV_NORMATIVO = {
  rolamento_min: 3,
  rolamento_max: 5,
  binder_min: 3,
  binder_max: 5,
} as const;

/** FE20 RBV/PBF — DNIT 031/2024-ES Tab. 4 (RBV 65 a 75 %). Mais restritivo = faixa mais estreita. */
export const VOLUMETRIA_RBV_NORMATIVO = {
  min: 65,
  max: 75,
} as const;

/** FE20 VAM mínimo por TNM (mm) × Vv de dosagem (%) — DNIT 031/2024-ES Tab. 5
 * (cresce com o Vv; interpolar Vv não inteiro). Mais restritivo = mínimo maior
 * (todos os 12 campos direção 'min'). Antes (regra anterior): ordem invertida. */
export const VOLUMETRIA_VAM_NORMATIVO = {
  tnm_9_5_vv3: 14,
  tnm_9_5_vv4: 15,
  tnm_9_5_vv5: 16,
  tnm_12_5_vv3: 13,
  tnm_12_5_vv4: 14,
  tnm_12_5_vv5: 15,
  tnm_19_vv3: 12,
  tnm_19_vv4: 13,
  tnm_19_vv5: 14,
  tnm_25_vv3: 11,
  tnm_25_vv4: 12,
  tnm_25_vv5: 13,
} as const;

/** FE20 tolerância de teor vs. projeto — DNIT 031/2024-ES §7.2.2 (±0,3 %).
 * Mais restritivo = tolerância menor. */
export const TOLERANCIA_TEOR_CONTRATO_NORMATIVO = {
  tolerancia_pct: 0.3,
  // T-227 S4 (DECISÃO-64): tolerância da MÉDIA do lote; default = individual, o cliente aperta (±0,2, S5).
  tolerancia_media_pct: 0.3,
} as const;

/** FE20 Grau de Compactação — DNIT 031/2024-ES §7.3.1 (97–100 % da Gmb de
 * projeto); os 92–100 % sobre Gmm deste default são indicador interno.
 * Mais restritivo = mínimo maior / máximo menor.
 * Nomes `gc_*` (não `min_percent`/`max_percent`) — evita colidir com o
 * campo homônimo de `meta_gc` em `LIMITE_CAMPOS_LABEL` (dicionário flat
 * compartilhado entre todos os tipos). */
export const GRAU_COMPACTACAO_NORMATIVO = {
  gc_min_percent: 92,
  gc_max_percent: 100,
} as const;

/** Temperatura da MISTURA — T-227 S3a.1 (substitui a faixa 140–170 °C da T-105; a
 * migration 0122 converte as linhas antigas). `tol_c`: ± °C sobre a temperatura de
 * projeto (DNIT 031/2024-ES §5.4.4/§7.2.1 e Anexo E; menor = mais restritivo).
 * `compactacao_min_c`: piso antes de iniciar a compactação (145 °C, tooltip da FE21;
 * DNIT 031/2024-ES §7.3.1, recomendação; maior = mais restritivo).
 * `teto_sem_alvo_c`: teto usado só quando o traço não tem temperatura de projeto (DECISÃO-54).
 * Distinto de `faixa_temperatura` (fase de APLICAÇÃO em campo). */
export const TEMPERATURA_MISTURA_NORMATIVO = {
  tol_c: 5,
  compactacao_min_c: 145,
  // CONFERIR contra DNIT 031/2024-ES (a tela diz "sem fonte confirmada", DECISÃO-497): 177 °C (limite de temperatura do ligante) veio do
  // orquestrador (DECISÃO-54), não do usuário. Só vale para lote cujo traço não tem
  // temperatura de projeto; menor = mais restritivo.
  teto_sem_alvo_c: 177,
} as const;

/** FE19 RRT mínima — DNIT 031/2024-ES Tab. 4: ≥ 70 % (método DNIT 180/2018-ME;
 * a norma DNIT continua 70 %; o cliente pode apertar o valor no nível do cliente — DECISÃO-70).
 * Mais restritivo = maior. */
export const DUI_RRT_NORMATIVO = { rrt_min_percent: 70 } as const;

/** FE02 ISC mínimo / expansão máxima por camada (T-187, SPECS §Qualidade-Formulas-R3 §4).
 * Aterro: DNIT 108/2009-ES §4.1 (corpo) e §4.2 (camada final); reforço: DNIT 138/2010-ES §5.1 c
 * (piso de 20 % pela política do cliente, solos 03); sub-base: DNIT 139/2010-ES §5.1 c; base: DNIT 141/2022-ES
 * §5.1 (60 % para N ≤ 5·10⁶, 80 % para N > 5·10⁶ — o piso é 60, a obra sobe para 80).
 * ISC: maior = mais restritivo; expansão: menor = mais restritivo. */
export const ISC_EXPANSAO_NORMATIVO = {
  aterro_corpo_isc_min: 2,
  aterro_corpo_exp_max: 4,
  aterro_camada_final_isc_min: 2,
  aterro_camada_final_exp_max: 2,
  reforco_isc_min: 20,
  reforco_exp_max: 1,
  sub_base_isc_min: 20,
  sub_base_exp_max: 1,
  base_isc_min: 60,
  base_exp_max: 0.5,
} as const;

/** FE20 RT mínima — DNIT 031/2024-ES Tab. 4 (≥ 0,65 MPa). O 0,80 MPa da política do cliente, asfalto 10 é do cliente (corporativo, T-187).
 * Mais restritivo = maior. */
export const RT_MIN_NORMATIVO = { rt_min_mpa: 0.65 } as const;

/** FE22 — Vv de campo pela Gmm. A DNIT 031/2024-ES só fixa o Vv de projeto (3–5 %, Tab. 4); a norma não limita o de
 * campo, então o default é "sem limite" (0 a 100 %). O corporativo do cliente aperta para 3–8 % (asfalto 14). CONFERIR. */
/** FE36 — umidade do agregado. A norma não fixa limite (default "sem limite", 100 %); o corporativo do cliente grava
 * graúdo 3 % e miúdo 4 % (asfalto 04). CONFERIR contra a DNIT 456/2025-ME. */
export const UMIDADE_AGREGADO_NORMATIVO = { graudo_max_pct: 100, miudo_max_pct: 100 } as const;

/** FE06 — equivalente de areia mínimo, 55 % (asfalto 02 e asfalto 04; DNIT 450/2024-ME). */
export const EQUIVALENTE_AREIA_NORMATIVO = { ea_min_pct: 55 } as const;

/** FE38 — textura. A DNIT 031/2024-ES exige VDR ≥ 47 e deixa o HS "definido em projeto" (Anexo D): HS sem limite
 * na norma (0 a 100 mm). O corporativo do cliente grava HS de 0,6 a 1,2 mm e piso de 0,4 mm (asfalto 20). */
export const INDICE_FORMA_NORMATIVO = { forma_max: 2 } as const;
export const TEXTURA_PISTA_NORMATIVO = { hs_min_mm: 0, hs_max_mm: 100, hs_abs_min_mm: 0, vrd_min: 47 } as const;

export const VV_CAMPO_NORMATIVO = { vv_min_pct: 0, vv_max_pct: 100 } as const;

/** FE18 umidade da mistura — DNIT 031/2024-ES §7.2.4 b) e Anexo E (< 0,3 %). Menor = mais restritivo.
 * `max_pct_basaltico`: limite usado quando a ficha informa agregado basáltico (S5.1, DECISÃO-72);
 * na norma é igual ao comum — só o corporativo do cliente o sobe (0,5 %, política do cliente, asfalto 09). */
export const UMIDADE_MISTURA_NORMATIVO = { max_pct: 0.3, max_pct_basaltico: 0.3 } as const;

/** FE20 relação fíler/betume — DNIT 031/2024-ES Tab. 4 (0,6 a 1,6). Faixa mais estreita = mais restritivo.
 * Nomes `filer_*` (não `min`/`max`): o dicionário de rótulos é flat e `min`/`max` já são do RBV. */
export const FILER_BETUME_NORMATIVO = { filer_min: 0.6, filer_max: 1.6 } as const;

/** FE20 Marshall — absorção do CP (DNIT 428/2022-ME §6.1.4), espessura do CP 63,5 ± 2,5 mm
 * (DNIT 447/2024-ME §7), estabilidade mínima 500 kgf = 4,903 kN (DNIT 031/2024-ES Tab. 4 e Anexo E),
 * fluência 2 a 4 mm (indicador interno hoje). */
export const MARSHALL_CP_NORMATIVO = {
  absorcao_max_pct: 2,
  espessura_min_mm: 61,
  espessura_max_mm: 66,
  estab_min_kn: 4.903,
  fluxo_min_mm: 2,
  fluxo_max_mm: 4,
} as const;

/** Tolerâncias de densidade (g/cm³): desvio máximo das réplicas do Gmm na FE34 (DNIT 427/2020-ME §8 a)
 * e dispersão da Gmb do grupo de CPs na FE20 (SPECS §Qualidade-Formulas-R3 §5). Menor = mais restritivo. */
export const TOLERANCIA_DENSIDADE_NORMATIVO = {
  gmm_replicas_max: 0.02,
  gmb_grupo_max: 0.02,
  // FE33: desvio-padrão máx. da calibração do densímetro por traço (DNIT 431/2020-ME §7.5.2–7.5.3)
  calibracao_densimetro_max: 0.04,
} as const;

/** FE24 IRI máximo no recebimento (m/km) — DNIT 442/2023-PRO, citado na `nota` da FE24
 * (1,9 pavimento novo; 2,4 restauração). Menor = mais restritivo. */
export const IRI_NORMATIVO = { novo_max_m_km: 1.9, restauracao_max_m_km: 2.4 } as const;

/** FE20 — tolerância da faixa de trabalho (p.p.) por peneira, DNIT 031/2024-ES Tab. 3. A lista mora
 * no catálogo da FE20 (TOLERANCIA_031); aqui só ganha o prefixo `tol_`. Menor = mais restritivo. */
export const FAIXA_TRABALHO_NORMATIVO: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(SERIE_031.map((p) => [`tol_${p}`, TOLERANCIA_031[p]]))
);


/** FE04 GC mínimo do solo (%) por camada — GC = ρ_seca / ρ_seca_máx_ref × 100. Maior = mais restritivo.
 * CONFERIR: DNIT 108/2009-ES, 138/2010-ES, 139/2010-ES, 141/2022-ES — valor provisório (100 % em todas;
 * o texto de cada ES não está no repositório). O 100 % da política do cliente (solos 02/04/06/08) não é default de norma. */
export const GC_SOLO_NORMATIVO: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(FE04_CAMADAS.map((c) => [`${c}_min_pct`, 100]))
);

/** FE04 umidade de compactação: folga (pp, em módulo) abaixo e acima da umidade ótima. Aceito: ótima − abaixo
 * ≤ w ≤ ótima + acima. Menor folga = faixa mais estreita = mais restritivo.
 * CONFERIR: DNIT 108/2009-ES, 138/2010-ES, 139/2010-ES, 141/2022-ES — valor provisório (2 e 2 em todas).
 * A política do cliente (−1,5/+1 no reforço; −2/+1 em sub-base e base) é mais estreita e entra só no corporativo. */
export const UMIDADE_COMPACTACAO_NORMATIVO: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(FE04_CAMADAS.flatMap((c) => [[`${c}_abaixo_pp`, 2], [`${c}_acima_pp`, 2]]))
);

/** FE17 — CAP 50/70, DNIT 095/2006-EM Tab. 1. Campo `_min` = maior é mais restritivo; `_max` = menor.
 * `pa_max_c` (teto do PA): a DNIT 095 só fixa o mínimo de 46 °C; o default é o sentinela
 * `SEM_TETO_PA_C` (DECISÃO-62/63). O corporativo do cliente (S5) pode configurar 54 °C. */
export const SEM_TETO_PA_C = 1000;

export const CAP_50_70_NORMATIVO = {
  visc_135_min_cp: 274,
  visc_150_min_cp: 112,
  visc_177_min_cp: 57,
  visc_177_max_cp: 285,
  fulgor_min_c: 235,
  pen_retida_min_pct: 55,
  duct_rtfot_min_cm: 20,
  pen_min_dmm: 50,
  pen_max_dmm: 70,
  duct_min_cm: 60,
  pa_min_c: 46,
  pa_max_c: SEM_TETO_PA_C,
  ist_min: -1.5,
  ist_max: 0.7,
  perda_massa_max_pct: 0.5,
  delta_pa_rtfot_max_c: 8,
} as const;

/** FE17, variante CAP 30/45 — DNIT 095/2006-EM Tab. 1, coluna 30/45. Mesmos campos do 50/70; só mudam os valores.
 * Brookfield (NBR 15184, SP21, 20 rpm): 135 °C ≥ 374, 150 °C ≥ 203, 177 °C 76–285 cP. CONFERIR contra a ANP 897/2022,
 * que pode ter atualizado a especificação do ligante. */
export const CAP_30_45_NORMATIVO = {
  visc_135_min_cp: 374,
  visc_150_min_cp: 203,
  visc_177_min_cp: 76,
  visc_177_max_cp: 285,
  fulgor_min_c: 235,
  pen_retida_min_pct: 60,
  duct_rtfot_min_cm: 10,
  pen_min_dmm: 30,
  pen_max_dmm: 45,
  duct_min_cm: 60,
  pa_min_c: 52,
  pa_max_c: SEM_TETO_PA_C,
  ist_min: -1.5,
  ist_max: 0.7,
  perda_massa_max_pct: 0.5,
  delta_pa_rtfot_max_c: 8,
} as const;

/** FE15 — CAP polímero 60/85, DNIT 129/2011-EM Tab. 1. `pa_min_c` 60 °C vem da dica do campo da FE15
 * (CONFERIR: não estava na lista da DECISÃO-59). */
export const CAP_POLIMERO_60_85_NORMATIVO = {
  visc_135_max_cp: 3000,
  visc_150_max_cp: 2000,
  visc_177_max_cp: 1000,
  pen_min_dmm: 40,
  pen_max_dmm: 70,
  pa_min_c: 60,
  rec_elastica_min_pct: 85,
  fulgor_min_c: 235,
  separacao_fase_max_c: 5,
  pen_retida_min_pct: 60,
  delta_pa_rtfot_min_c: -5,
  delta_pa_rtfot_max_c: 7,
  rec_elastica_retida_min_pct: 80,
  perda_massa_max_pct: 1,
} as const;

/** FE14 — asfalto-borracha, DNIT 111/2009-EM Tab. 1. Sufixo `_ab8`/`_ab22` onde o limite muda por tipo. */
export const ASFALTO_BORRACHA_NORMATIVO = {
  visc_175_min_cp_ab8: 800,
  visc_175_max_cp_ab8: 2000,
  visc_175_min_cp_ab22: 2200,
  visc_175_max_cp_ab22: 4000,
  pa_min_c_ab8: 55,
  pa_min_c_ab22: 57,
  rec_elastica_min_pct_ab8: 50,
  rec_elastica_min_pct_ab22: 55,
  delta_pa_rtfot_max_c: 10,
  fulgor_min_c: 235,
  separacao_fase_max_c: 9,
  pen_retida_min_pct: 55,
  rec_elastica_rtfot_min_pct: 100,
  perda_massa_max_pct: 1,
  pen_min_dmm: 30,
  pen_max_dmm: 70,
} as const;

/** Direção pelo nome do campo: `_min` (no meio ou no fim) = "min"; o resto (`_max`) = "max". */
function direcaoDoNome(campos: readonly string[]): Record<string, "min" | "max"> {
  return Object.fromEntries(campos.map((c) => [c, /_min(_|$)/.test(c) ? ("min" as const) : ("max" as const)]));
}

export const LIMITE_NORMATIVO_DEFAULTS: Record<LimiteTipo, Record<string, number>> =
  Object.freeze({
    meta_gc: { ...META_GC_NORMATIVO },
    tolerancia_teor: { ...TOLERANCIA_TEOR_NORMATIVO },
    faixa_temperatura: { ...FAIXA_TEMPERATURA_NORMATIVO },
    tolerancia_espessura: { ...TOLERANCIA_ESPESSURA_NORMATIVO },
    volumetria_vv: { ...VOLUMETRIA_VV_NORMATIVO },
    volumetria_rbv: { ...VOLUMETRIA_RBV_NORMATIVO },
    volumetria_vam: { ...VOLUMETRIA_VAM_NORMATIVO },
    tolerancia_teor_contrato: { ...TOLERANCIA_TEOR_CONTRATO_NORMATIVO },
    grau_compactacao: { ...GRAU_COMPACTACAO_NORMATIVO },
    temperatura_mistura: { ...TEMPERATURA_MISTURA_NORMATIVO },
    dui_rrt: { ...DUI_RRT_NORMATIVO },
    isc_expansao: { ...ISC_EXPANSAO_NORMATIVO },
    rt_minima: { ...RT_MIN_NORMATIVO },
    umidade_mistura: { ...UMIDADE_MISTURA_NORMATIVO },
    filer_betume: { ...FILER_BETUME_NORMATIVO },
    marshall_cp: { ...MARSHALL_CP_NORMATIVO },
    tolerancia_densidade: { ...TOLERANCIA_DENSIDADE_NORMATIVO },
    iri: { ...IRI_NORMATIVO },
    faixa_trabalho: { ...FAIXA_TRABALHO_NORMATIVO },
    gc_solo: { ...GC_SOLO_NORMATIVO },
    umidade_compactacao: { ...UMIDADE_COMPACTACAO_NORMATIVO },
    cap_50_70: { ...CAP_50_70_NORMATIVO },
    cap_30_45: { ...CAP_30_45_NORMATIVO },
    vv_campo: { ...VV_CAMPO_NORMATIVO },
    umidade_agregado: { ...UMIDADE_AGREGADO_NORMATIVO },
    equivalente_areia: { ...EQUIVALENTE_AREIA_NORMATIVO },
    textura_pista: { ...TEXTURA_PISTA_NORMATIVO },
    indice_forma: { ...INDICE_FORMA_NORMATIVO },
    cap_polimero_60_85: { ...CAP_POLIMERO_60_85_NORMATIVO },
    asfalto_borracha: { ...ASFALTO_BORRACHA_NORMATIVO },
  });

/** Direção de restrição por campo: 'min' = valor maior é mais restritivo;
 * 'max' = valor menor é mais restritivo. */
export const CAMPO_DIRECAO: Record<LimiteTipo, Record<string, "min" | "max">> =
  Object.freeze({
    meta_gc: { min_percent: "min" },
    tolerancia_teor: {
      pp_ate_20_rap: "max",
      pp_20_30_rap: "max",
      pp_acima_30_rap: "max",
    },
    faixa_temperatura: {
      aplicacao_tol_c: "max",
      ambiente_min_c: "min",
      trafego_max_c: "max",
      ambiente_min_fino_c: "min",
      espessura_fina_cm: "min",
    },
    tolerancia_espessura: { tol_percent: "max", janela_m: "max", tol_media_percent: "max" },
    volumetria_vv: {
      rolamento_min: "min",
      rolamento_max: "max",
      binder_min: "min",
      binder_max: "max",
    },
    volumetria_rbv: { min: "min", max: "max" },
    volumetria_vam: {
      tnm_9_5_vv3: "min",
      tnm_9_5_vv4: "min",
      tnm_9_5_vv5: "min",
      tnm_12_5_vv3: "min",
      tnm_12_5_vv4: "min",
      tnm_12_5_vv5: "min",
      tnm_19_vv3: "min",
      tnm_19_vv4: "min",
      tnm_19_vv5: "min",
      tnm_25_vv3: "min",
      tnm_25_vv4: "min",
      tnm_25_vv5: "min",
    },
    tolerancia_teor_contrato: { tolerancia_pct: "max", tolerancia_media_pct: "max" },
    grau_compactacao: { gc_min_percent: "min", gc_max_percent: "max" },
    temperatura_mistura: { tol_c: "max", compactacao_min_c: "min", teto_sem_alvo_c: "max" },
    dui_rrt: { rrt_min_percent: "min" },
    isc_expansao: {
      aterro_corpo_isc_min: "min",
      aterro_corpo_exp_max: "max",
      aterro_camada_final_isc_min: "min",
      aterro_camada_final_exp_max: "max",
      reforco_isc_min: "min",
      reforco_exp_max: "max",
      sub_base_isc_min: "min",
      sub_base_exp_max: "max",
      base_isc_min: "min",
      base_exp_max: "max",
    },
    rt_minima: { rt_min_mpa: "min" },
    umidade_mistura: { max_pct: "max", max_pct_basaltico: "max" },
    filer_betume: { filer_min: "min", filer_max: "max" },
    marshall_cp: {
      absorcao_max_pct: "max",
      espessura_min_mm: "min",
      espessura_max_mm: "max",
      estab_min_kn: "min",
      fluxo_min_mm: "min",
      fluxo_max_mm: "max",
    },
    tolerancia_densidade: { gmm_replicas_max: "max", gmb_grupo_max: "max", calibracao_densimetro_max: "max" },
    iri: { novo_max_m_km: "max", restauracao_max_m_km: "max" },
    faixa_trabalho: Object.fromEntries(SERIE_031.map((p) => [`tol_${p}`, "max" as const])),
    gc_solo: Object.fromEntries(FE04_CAMADAS.map((c) => [`${c}_min_pct`, "min" as const])),
    // "abaixo" e "acima" são folgas em módulo: folga menor = faixa mais estreita = mais exigente (max).
    umidade_compactacao: Object.fromEntries(
      FE04_CAMADAS.flatMap((c) => [[`${c}_abaixo_pp`, "max" as const], [`${c}_acima_pp`, "max" as const]])
    ),
    cap_50_70: direcaoDoNome(Object.keys(CAP_50_70_NORMATIVO)),
    cap_30_45: direcaoDoNome(Object.keys(CAP_30_45_NORMATIVO)),
    vv_campo: direcaoDoNome(Object.keys(VV_CAMPO_NORMATIVO)),
    umidade_agregado: direcaoDoNome(Object.keys(UMIDADE_AGREGADO_NORMATIVO)),
    equivalente_areia: direcaoDoNome(Object.keys(EQUIVALENTE_AREIA_NORMATIVO)),
    textura_pista: direcaoDoNome(Object.keys(TEXTURA_PISTA_NORMATIVO)),
    indice_forma: direcaoDoNome(Object.keys(INDICE_FORMA_NORMATIVO)),
    cap_polimero_60_85: direcaoDoNome(Object.keys(CAP_POLIMERO_60_85_NORMATIVO)),
    asfalto_borracha: direcaoDoNome(Object.keys(ASFALTO_BORRACHA_NORMATIVO)),
  });

// ----------------------------------------------------------------------------
// Schemas zod (discriminated por tipo)
// ----------------------------------------------------------------------------

const numeroPositivo = (msg: string) =>
  z.number({ error: msgTipo(msg) }).positive(msg);

const numeroNaoNegativo = (msg: string) =>
  z.number({ error: msgTipo(msg) }).min(0, msg);

export const META_GC_SCHEMA = z.object({
  min_percent: numeroPositivo("Meta GC deve ser um percentual positivo").max(
    100,
    "Meta GC não passa de 100%"
  ),
});

export const TOLERANCIA_TEOR_SCHEMA = z.object({
  pp_ate_20_rap: numeroPositivo("Valor inválido").max(5),
  pp_20_30_rap: numeroPositivo("Valor inválido").max(5),
  pp_acima_30_rap: numeroPositivo("Valor inválido").max(5),
});

export const FAIXA_TEMPERATURA_SCHEMA = z.object({
  aplicacao_tol_c: numeroPositivo("Valor inválido").max(50),
  ambiente_min_c: numeroPositivo("Valor inválido").max(50),
  trafego_max_c: numeroPositivo("Valor inválido").max(200),
  // T-187 (SPECS §Qualidade-Formulas-R3 §6): PA do ligante realmente aplicado. Optional e FORA de
  // LIMITE_NORMATIVO_DEFAULTS de propósito: camposFrouxos itera os defaults, e o PA é escolha de
  // ligante (DNIT 031/2024-ES §5.4.11: tráfego só abaixo do PA), não tolerância.
  pa_ligante_c: z.number().min(46).max(90).optional(),
  // T-227 S3a.1: opcionais para aceitar linha gravada antes da 0122 (o leitor cai no default de norma).
  ambiente_min_fino_c: numeroPositivo("Valor inválido").max(50).optional(),
  espessura_fina_cm: numeroPositivo("Valor inválido").max(30).optional(),
});

/** Pares [média, individual]: a média do lote nunca é mais frouxa que a individual (S4.6; clamp na leitura, S5.7). */
export const PAR_MEDIA_INDIVIDUAL: Partial<Record<LimiteTipo, readonly [string, string]>> = {
  tolerancia_teor_contrato: ["tolerancia_media_pct", "tolerancia_pct"],
  tolerancia_espessura: ["tol_media_percent", "tol_percent"],
};

/** T-227 S4.6: a tolerância da média do lote nunca é mais frouxa que a individual. */
function mediaNaoMaiorQueIndividual(media: number, individual: number, campo: string, ctx: z.RefinementCtx): void {
  if (media > individual) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [campo],
      message: "A tolerância da média não pode ser maior que a individual",
    });
  }
}

export const TOLERANCIA_ESPESSURA_SCHEMA = z.object({
  tol_percent: numeroPositivo("Valor inválido").max(50),
  janela_m: numeroPositivo("Valor inválido").max(10000),
  tol_media_percent: numeroPositivo("Valor inválido").max(50),
}).superRefine((v, ctx) => mediaNaoMaiorQueIndividual(v.tol_media_percent, v.tol_percent, "tol_media_percent", ctx));

export const VOLUMETRIA_VV_SCHEMA = z.object({
  rolamento_min: numeroPositivo("Valor inválido").max(100),
  rolamento_max: numeroPositivo("Valor inválido").max(100),
  binder_min: numeroPositivo("Valor inválido").max(100),
  binder_max: numeroPositivo("Valor inválido").max(100),
});

export const VOLUMETRIA_RBV_SCHEMA = z.object({
  min: numeroPositivo("Valor inválido").max(100),
  max: numeroPositivo("Valor inválido").max(100),
});

export const VOLUMETRIA_VAM_SCHEMA = z.object({
  tnm_9_5_vv3: numeroPositivo("Valor inválido").max(100),
  tnm_9_5_vv4: numeroPositivo("Valor inválido").max(100),
  tnm_9_5_vv5: numeroPositivo("Valor inválido").max(100),
  tnm_12_5_vv3: numeroPositivo("Valor inválido").max(100),
  tnm_12_5_vv4: numeroPositivo("Valor inválido").max(100),
  tnm_12_5_vv5: numeroPositivo("Valor inválido").max(100),
  tnm_19_vv3: numeroPositivo("Valor inválido").max(100),
  tnm_19_vv4: numeroPositivo("Valor inválido").max(100),
  tnm_19_vv5: numeroPositivo("Valor inválido").max(100),
  tnm_25_vv3: numeroPositivo("Valor inválido").max(100),
  tnm_25_vv4: numeroPositivo("Valor inválido").max(100),
  tnm_25_vv5: numeroPositivo("Valor inválido").max(100),
});

export const TOLERANCIA_TEOR_CONTRATO_SCHEMA = z.object({
  tolerancia_pct: numeroPositivo("Valor inválido").max(5),
  tolerancia_media_pct: numeroPositivo("Valor inválido").max(5),
}).superRefine((v, ctx) => mediaNaoMaiorQueIndividual(v.tolerancia_media_pct, v.tolerancia_pct, "tolerancia_media_pct", ctx));

export const GRAU_COMPACTACAO_SCHEMA = z.object({
  gc_min_percent: numeroPositivo("Valor inválido").max(100),
  gc_max_percent: numeroPositivo("Valor inválido").max(150),
});

export const TEMPERATURA_MISTURA_SCHEMA = z.object({
  tol_c: numeroPositivo("Tolerância de temperatura inválida").max(50),
  compactacao_min_c: numeroPositivo("Temperatura mínima de compactação inválida").max(300),
  teto_sem_alvo_c: numeroPositivo("Temperatura máxima sem alvo inválida").max(300),
});

export const UMIDADE_MISTURA_SCHEMA = z.object({
  max_pct: numeroPositivo("Umidade máxima inválida").max(5),
  max_pct_basaltico: numeroPositivo("Umidade máxima (agregado basáltico) inválida").max(5),
});

export const FILER_BETUME_SCHEMA = z.object({
  filer_min: numeroPositivo("Valor inválido").max(5),
  filer_max: numeroPositivo("Valor inválido").max(5),
});

export const MARSHALL_CP_SCHEMA = z.object({
  absorcao_max_pct: numeroPositivo("Absorção inválida").max(10),
  espessura_min_mm: numeroPositivo("Espessura inválida").max(200),
  espessura_max_mm: numeroPositivo("Espessura inválida").max(200),
  estab_min_kn: numeroPositivo("Estabilidade inválida").max(50),
  fluxo_min_mm: numeroPositivo("Fluência inválida").max(20),
  fluxo_max_mm: numeroPositivo("Fluência inválida").max(20),
});

export const TOLERANCIA_DENSIDADE_SCHEMA = z.object({
  gmm_replicas_max: numeroPositivo("Tolerância inválida").max(0.5),
  gmb_grupo_max: numeroPositivo("Tolerância inválida").max(0.5),
  calibracao_densimetro_max: numeroPositivo("Tolerância inválida").max(0.5),
});

export const FAIXA_TRABALHO_SCHEMA = z.object(
  Object.fromEntries(
    SERIE_031.map((p) => [`tol_${p}`, numeroPositivo("Tolerância inválida").max(20)])
  ) as Record<`tol_${(typeof SERIE_031)[number]}`, z.ZodNumber>
);

export const GC_SOLO_SCHEMA = z.object(
  Object.fromEntries(
    FE04_CAMADAS.map((c) => [`${c}_min_pct`, numeroPositivo("GC mínimo inválido").max(110, "GC mínimo não passa de 110%")])
  ) as Record<`${(typeof FE04_CAMADAS)[number]}_min_pct`, z.ZodNumber>
);

export const UMIDADE_COMPACTACAO_SCHEMA = z.object(
  Object.fromEntries(
    FE04_CAMADAS.flatMap((c) => [
      [`${c}_abaixo_pp`, numeroNaoNegativo("Folga de umidade inválida").max(10)],
      [`${c}_acima_pp`, numeroNaoNegativo("Folga de umidade inválida").max(10)],
    ])
  ) as Record<`${(typeof FE04_CAMADAS)[number]}_${"abaixo" | "acima"}_pp`, z.ZodNumber>
);

const viscosidade = numeroPositivo("Viscosidade inválida").max(20000);
const temperaturaC = numeroPositivo("Temperatura inválida").max(400);
const percentual = numeroPositivo("Percentual inválido").max(200);
const penetracao = numeroPositivo("Penetração inválida").max(500);
const ductilidade = numeroPositivo("Ductilidade inválida").max(300);
const variacaoC = z.number({ error: msgTipo("Variação inválida") }).min(-50, "Variação inválida").max(50, "Variação inválida");

/** Par `<x>_min<y>` / `<x>_max<y>`: o mínimo não passa do máximo (faixa invertida reprovaria tudo). */
function faixasCoerentes(v: Record<string, number>, ctx: z.RefinementCtx): void {
  for (const k of Object.keys(v)) {
    if (!k.includes("_min")) continue;
    const kMax = k.replace("_min", "_max");
    if (kMax in v && v[k] > v[kMax]) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [k], message: "Mínimo maior que o máximo" });
    }
  }
}

export const CAP_50_70_SCHEMA = z.object({
  visc_135_min_cp: viscosidade,
  visc_150_min_cp: viscosidade,
  visc_177_min_cp: viscosidade,
  visc_177_max_cp: viscosidade,
  fulgor_min_c: temperaturaC,
  pen_retida_min_pct: percentual,
  duct_rtfot_min_cm: ductilidade,
  pen_min_dmm: penetracao,
  pen_max_dmm: penetracao,
  duct_min_cm: ductilidade,
  pa_min_c: temperaturaC,
  // Temperatura real (até 400 °C) ou exatamente o sentinela "sem teto": 540 por engano não passa.
  pa_max_c: temperaturaC.or(z.literal(SEM_TETO_PA_C)),
  ist_min: z.number({ error: msgTipo("IST inválido") }).min(-10, "IST inválido").max(10, "IST inválido"),
  ist_max: z.number({ error: msgTipo("IST inválido") }).min(-10, "IST inválido").max(10, "IST inválido"),
  perda_massa_max_pct: numeroPositivo("Perda de massa inválida").max(10),
  delta_pa_rtfot_max_c: numeroPositivo("Variação inválida").max(50),
}).superRefine(faixasCoerentes);

export const CAP_POLIMERO_60_85_SCHEMA = z.object({
  visc_135_max_cp: viscosidade,
  visc_150_max_cp: viscosidade,
  visc_177_max_cp: viscosidade,
  pen_min_dmm: penetracao,
  pen_max_dmm: penetracao,
  pa_min_c: temperaturaC,
  rec_elastica_min_pct: percentual,
  fulgor_min_c: temperaturaC,
  separacao_fase_max_c: numeroPositivo("Separação de fase inválida").max(50),
  pen_retida_min_pct: percentual,
  delta_pa_rtfot_min_c: variacaoC,
  delta_pa_rtfot_max_c: variacaoC,
  rec_elastica_retida_min_pct: percentual,
  perda_massa_max_pct: numeroPositivo("Perda de massa inválida").max(10),
}).superRefine(faixasCoerentes);

export const ASFALTO_BORRACHA_SCHEMA = z.object({
  visc_175_min_cp_ab8: viscosidade,
  visc_175_max_cp_ab8: viscosidade,
  visc_175_min_cp_ab22: viscosidade,
  visc_175_max_cp_ab22: viscosidade,
  pa_min_c_ab8: temperaturaC,
  pa_min_c_ab22: temperaturaC,
  rec_elastica_min_pct_ab8: percentual,
  rec_elastica_min_pct_ab22: percentual,
  delta_pa_rtfot_max_c: numeroPositivo("Variação inválida").max(50),
  fulgor_min_c: temperaturaC,
  separacao_fase_max_c: numeroPositivo("Separação de fase inválida").max(50),
  pen_retida_min_pct: percentual,
  rec_elastica_rtfot_min_pct: percentual,
  perda_massa_max_pct: numeroPositivo("Perda de massa inválida").max(10),
  pen_min_dmm: penetracao,
  pen_max_dmm: penetracao,
}).superRefine(faixasCoerentes);

export const IRI_SCHEMA = z.object({
  novo_max_m_km: numeroPositivo("IRI inválido").max(10),
  restauracao_max_m_km: numeroPositivo("IRI inválido").max(10),
});

export const DUI_RRT_SCHEMA = z.object({
  rrt_min_percent: numeroPositivo("RRT mínima inválida").max(100, "RRT não passa de 100%"),
});

export const ISC_EXPANSAO_SCHEMA = z.object({
  aterro_corpo_isc_min: numeroNaoNegativo("ISC inválido").max(100),
  aterro_corpo_exp_max: numeroNaoNegativo("Expansão inválida").max(20),
  aterro_camada_final_isc_min: numeroNaoNegativo("ISC inválido").max(100),
  aterro_camada_final_exp_max: numeroNaoNegativo("Expansão inválida").max(20),
  reforco_isc_min: numeroNaoNegativo("ISC inválido").max(100),
  reforco_exp_max: numeroNaoNegativo("Expansão inválida").max(20),
  sub_base_isc_min: numeroNaoNegativo("ISC inválido").max(100),
  sub_base_exp_max: numeroNaoNegativo("Expansão inválida").max(20),
  base_isc_min: numeroNaoNegativo("ISC inválido").max(100),
  base_exp_max: numeroNaoNegativo("Expansão inválida").max(20),
});

export const VV_CAMPO_SCHEMA = z
  .object({
    vv_min_pct: numeroNaoNegativo("Vv mínimo inválido").max(100, "Vv não passa de 100 %"),
    vv_max_pct: numeroNaoNegativo("Vv máximo inválido").max(100, "Vv não passa de 100 %"),
  })
  .superRefine(faixasCoerentes);

export const UMIDADE_AGREGADO_SCHEMA = z.object({
  graudo_max_pct: numeroNaoNegativo("Umidade do graúdo inválida").max(100, "Umidade não passa de 100 %"),
  miudo_max_pct: numeroNaoNegativo("Umidade do miúdo inválida").max(100, "Umidade não passa de 100 %"),
});

export const TEXTURA_PISTA_SCHEMA = z
  .object({
    hs_min_mm: numeroNaoNegativo("HS mínimo inválido").max(100, "HS não passa de 100 mm"),
    hs_max_mm: numeroNaoNegativo("HS máximo inválido").max(100, "HS não passa de 100 mm"),
    hs_abs_min_mm: numeroNaoNegativo("Piso do HS inválido").max(100, "HS não passa de 100 mm"),
    vrd_min: numeroNaoNegativo("VDR mínimo inválido").max(100, "VDR não passa de 100"),
  })
  .superRefine(faixasCoerentes);

export const INDICE_FORMA_SCHEMA = z.object({
  forma_max: z
    .number({ error: msgTipo("Índice de forma inválido") })
    .positive("Índice de forma deve ser maior que zero")
    .max(10, "Índice de forma não passa de 10"),
});

export const EQUIVALENTE_AREIA_SCHEMA = z.object({
  ea_min_pct: numeroNaoNegativo("Equivalente de areia inválido").max(100, "Equivalente de areia não passa de 100 %"),
});

export const RT_MIN_SCHEMA = z.object({
  rt_min_mpa: numeroNaoNegativo("RT mínima inválida").max(5, "RT não passa de 5 MPa"),
});

export const LIMITE_VALORES_SCHEMA_BY_TIPO = {
  meta_gc: META_GC_SCHEMA,
  tolerancia_teor: TOLERANCIA_TEOR_SCHEMA,
  faixa_temperatura: FAIXA_TEMPERATURA_SCHEMA,
  tolerancia_espessura: TOLERANCIA_ESPESSURA_SCHEMA,
  volumetria_vv: VOLUMETRIA_VV_SCHEMA,
  volumetria_rbv: VOLUMETRIA_RBV_SCHEMA,
  volumetria_vam: VOLUMETRIA_VAM_SCHEMA,
  tolerancia_teor_contrato: TOLERANCIA_TEOR_CONTRATO_SCHEMA,
  grau_compactacao: GRAU_COMPACTACAO_SCHEMA,
  temperatura_mistura: TEMPERATURA_MISTURA_SCHEMA,
  dui_rrt: DUI_RRT_SCHEMA,
  isc_expansao: ISC_EXPANSAO_SCHEMA,
  rt_minima: RT_MIN_SCHEMA,
  umidade_mistura: UMIDADE_MISTURA_SCHEMA,
  filer_betume: FILER_BETUME_SCHEMA,
  marshall_cp: MARSHALL_CP_SCHEMA,
  tolerancia_densidade: TOLERANCIA_DENSIDADE_SCHEMA,
  iri: IRI_SCHEMA,
  faixa_trabalho: FAIXA_TRABALHO_SCHEMA,
  gc_solo: GC_SOLO_SCHEMA,
  umidade_compactacao: UMIDADE_COMPACTACAO_SCHEMA,
  cap_50_70: CAP_50_70_SCHEMA,
  cap_30_45: CAP_50_70_SCHEMA, // mesmos campos e faixas de validade do 50/70
  vv_campo: VV_CAMPO_SCHEMA,
  umidade_agregado: UMIDADE_AGREGADO_SCHEMA,
  equivalente_areia: EQUIVALENTE_AREIA_SCHEMA,
  textura_pista: TEXTURA_PISTA_SCHEMA,
  indice_forma: INDICE_FORMA_SCHEMA,
  cap_polimero_60_85: CAP_POLIMERO_60_85_SCHEMA,
  asfalto_borracha: ASFALTO_BORRACHA_SCHEMA,
} as const;

export type LimiteValores = { [K in LimiteTipo]: z.infer<(typeof LIMITE_VALORES_SCHEMA_BY_TIPO)[K]> };

export type MetaGcValores = LimiteValores["meta_gc"];
export type ToleranciaTeorValores = LimiteValores["tolerancia_teor"];
export type FaixaTemperaturaValores = LimiteValores["faixa_temperatura"];
export type ToleranciaEspessuraValores = LimiteValores["tolerancia_espessura"];

// ----------------------------------------------------------------------------
// Validação "só mais restritivo que a norma" (regra §9 P2 — na escrita)
// ----------------------------------------------------------------------------

/**
 * Compara valores configurados contra o default normativo, campo a campo.
 * Retorna a lista de campos que FROUXARAM o limite (violação da regra) —
 * vazia = ok. Float-safe via epsilon.
 */
export function camposFrouxos(
  tipo: LimiteTipo,
  valores: Record<string, number>,
  // T-227: nível de cima (efetivo do tenant); default = norma.
  referencia: Record<string, number> = LIMITE_NORMATIVO_DEFAULTS[tipo]
): string[] {
  const normativo = LIMITE_NORMATIVO_DEFAULTS[tipo];
  const direcao = CAMPO_DIRECAO[tipo];
  const EPS = 1e-9;
  const violados: string[] = [];
  for (const campo of Object.keys(normativo)) {
    const v = valores[campo];
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    const n = referencia[campo] ?? normativo[campo];
    const frouxou =
      direcao[campo] === "min" ? v < n - EPS : v > n + EPS;
    if (frouxou) violados.push(campo);
  }
  return violados;
}

// ----------------------------------------------------------------------------
// Rows e resolução de cascata
// ----------------------------------------------------------------------------

export interface LimiteAceiteRow {
  id: string;
  tenant_id: string;
  obra_id: string | null;
  tipo: LimiteTipo;
  valores: Record<string, number>;
  contrato_ref: string | null;
  criado_em: string;
  atualizado_em: string;
}

export const LIMITE_CAMPOS_LABEL: Record<string, string> = Object.freeze({
  min_percent: "Meta mínima (%)",
  // T-227 S2: campos do RBV/PBF (volumetria_rbv) — sem rótulo, a tabela mostrava "min"/"max".
  min: "RBV mín. (%)",
  max: "RBV máx. (%)",
  pp_ate_20_rap: "± p.p. até 20% RAP",
  pp_20_30_rap: "± p.p. 20–30% RAP",
  pp_acima_30_rap: "± p.p. acima de 30% RAP",
  aplicacao_tol_c: "Aplicação ±(°C)",
  ambiente_min_c: "Superfície da pista mín. (°C)",
  trafego_max_c: "Tráfego máx. (°C)",
  tol_percent: "Tolerância (%)",
  janela_m: "Janela (m)",
  rolamento_min: "Vv mín. rolamento (%)",
  rolamento_max: "Vv máx. rolamento (%)",
  binder_min: "Vv mín. binder (%)",
  binder_max: "Vv máx. binder (%)",
  tnm_9_5_vv3: "VAM mín. TNM 9,5mm @ Vv 3% (%)",
  tnm_9_5_vv4: "VAM mín. TNM 9,5mm @ Vv 4% (%)",
  tnm_9_5_vv5: "VAM mín. TNM 9,5mm @ Vv 5% (%)",
  tnm_12_5_vv3: "VAM mín. TNM 12,5mm @ Vv 3% (%)",
  tnm_12_5_vv4: "VAM mín. TNM 12,5mm @ Vv 4% (%)",
  tnm_12_5_vv5: "VAM mín. TNM 12,5mm @ Vv 5% (%)",
  tnm_19_vv3: "VAM mín. TNM 19mm @ Vv 3% (%)",
  tnm_19_vv4: "VAM mín. TNM 19mm @ Vv 4% (%)",
  tnm_19_vv5: "VAM mín. TNM 19mm @ Vv 5% (%)",
  tnm_25_vv3: "VAM mín. TNM 25mm @ Vv 3% (%)",
  tnm_25_vv4: "VAM mín. TNM 25mm @ Vv 4% (%)",
  tnm_25_vv5: "VAM mín. TNM 25mm @ Vv 5% (%)",
  tolerancia_pct: "Tolerância de teor vs. projeto (p.p.)",
  tolerancia_media_pct: "Tolerância da média do lote — teor (p.p.)",
  tol_media_percent: "Tolerância da média do lote — espessura (%)",
  gc_min_percent: "GC mín. (%)",
  gc_max_percent: "GC máx. (%)",
  pa_ligante_c: "PA do ligante aplicado (°C) — substitui o tráfego máx.",
  tol_c: "Temperatura da mistura ± do projeto (°C)",
  compactacao_min_c: "Temperatura mín. para iniciar a compactação (°C)",
  teto_sem_alvo_c: "Temperatura máx. da mistura quando o traço não tem temperatura de projeto (°C)",
  ambiente_min_fino_c: "Superfície da pista mín., camada fina (°C)",
  espessura_fina_cm: "Espessura que define camada fina (cm)",
  max_pct: "Umidade máx. da mistura (%)",
  max_pct_basaltico: "Umidade máx. da mistura com agregado basáltico (%)",
  filer_min: "Fíler/betume mín.",
  filer_max: "Fíler/betume máx.",
  absorcao_max_pct: "Absorção máx. do CP (%)",
  espessura_min_mm: "Espessura mín. do CP (mm)",
  espessura_max_mm: "Espessura máx. do CP (mm)",
  estab_min_kn: "Estabilidade Marshall mín. (kN)",
  fluxo_min_mm: "Fluência mín. (mm)",
  fluxo_max_mm: "Fluência máx. (mm)",
  gmm_replicas_max: "Gmm — desvio máx. entre réplicas (g/cm³)",
  gmb_grupo_max: "Gmb — dispersão máx. do grupo (g/cm³)",
  calibracao_densimetro_max: "Densímetro — desvio-padrão máx. da calibração (g/cm³)",
  novo_max_m_km: "IRI máx. — pavimento novo (m/km)",
  restauracao_max_m_km: "IRI máx. — restauração (m/km)",
  rrt_min_percent: "RRT mínima (%)",
  aterro_corpo_isc_min: "Aterro (corpo) — ISC mín. (%)",
  aterro_corpo_exp_max: "Aterro (corpo) — expansão máx. (%)",
  aterro_camada_final_isc_min: "Aterro (camada final) — ISC mín. (%)",
  aterro_camada_final_exp_max: "Aterro (camada final) — expansão máx. (%)",
  reforco_isc_min: "Reforço do subleito — ISC mín. (%)",
  reforco_exp_max: "Reforço do subleito — expansão máx. (%)",
  sub_base_isc_min: "Sub-base — ISC mín. (%)",
  sub_base_exp_max: "Sub-base — expansão máx. (%)",
  base_isc_min: "Base — ISC mín. (%)",
  base_exp_max: "Base — expansão máx. (%)",
  rt_min_mpa: "RT mínima (MPa)",
  graudo_max_pct: "Umidade do agregado graúdo máx. (%)",
  miudo_max_pct: "Umidade do agregado miúdo máx. (%)",
  ea_min_pct: "Equivalente de areia mín. (%)",
  hs_min_mm: "HS mínimo (mm)",
  hs_max_mm: "HS máximo (mm)",
  hs_abs_min_mm: "HS piso absoluto (mm)",
  vrd_min: "VDR mínimo",
  vv_min_pct: "Vv de campo mín. (%)",
  vv_max_pct: "Vv de campo máx. (%)",
  // T-227 S3d.1 — ligantes
  visc_135_min_cp: "Viscosidade Brookfield 135 °C mín. (cP)",
  visc_150_min_cp: "Viscosidade Brookfield 150 °C mín. (cP)",
  visc_177_min_cp: "Viscosidade Brookfield 177 °C mín. (cP)",
  visc_177_max_cp: "Viscosidade Brookfield 177 °C máx. (cP)",
  visc_135_max_cp: "Viscosidade Brookfield 135 °C máx. (cP)",
  visc_150_max_cp: "Viscosidade Brookfield 150 °C máx. (cP)",
  visc_175_min_cp_ab8: "AB-8 — viscosidade Brookfield 175 °C mín. (cP)",
  visc_175_max_cp_ab8: "AB-8 — viscosidade Brookfield 175 °C máx. (cP)",
  visc_175_min_cp_ab22: "AB-22 — viscosidade Brookfield 175 °C mín. (cP)",
  visc_175_max_cp_ab22: "AB-22 — viscosidade Brookfield 175 °C máx. (cP)",
  fulgor_min_c: "Ponto de fulgor mín. (°C)",
  pen_retida_min_pct: "Penetração retida pós-RTFOT mín. (%)",
  duct_rtfot_min_cm: "Ductilidade pós-RTFOT mín. (cm)",
  duct_min_cm: "Ductilidade mín. (cm)",
  pen_min_dmm: "Penetração mín. (0,1 mm)",
  pen_max_dmm: "Penetração máx. (0,1 mm)",
  pa_min_c: "Ponto de amolecimento mín. (°C)",
  pa_max_c: "Ponto de amolecimento máx. (°C)",
  pa_min_c_ab8: "AB-8 — ponto de amolecimento mín. (°C)",
  pa_min_c_ab22: "AB-22 — ponto de amolecimento mín. (°C)",
  ist_min: "IST mín.",
  ist_max: "IST máx.",
  perda_massa_max_pct: "Perda de massa pós-RTFOT máx. (%)",
  delta_pa_rtfot_max_c: "Variação do PA pós-RTFOT máx. (°C)",
  delta_pa_rtfot_min_c: "Variação do PA pós-RTFOT mín. (°C)",
  rec_elastica_min_pct: "Recuperação elástica mín. (%)",
  rec_elastica_min_pct_ab8: "AB-8 — recuperação elástica mín. (%)",
  rec_elastica_min_pct_ab22: "AB-22 — recuperação elástica mín. (%)",
  rec_elastica_retida_min_pct: "Recuperação elástica retida pós-RTFOT mín. (%)",
  rec_elastica_rtfot_min_pct: "Recuperação elástica pós-RTFOT (sobre a original) mín. (%)",
  separacao_fase_max_c: "Separação de fase máx. (°C)",
  ...Object.fromEntries(
    SERIE_031.map((p) => [`tol_${p}`, `Tolerância da faixa de trabalho — ${ROTULO_031[p]} (p.p.)`])
  ),
  ...Object.fromEntries(
    FE04_CAMADAS.flatMap((c) => [
      [`${c}_min_pct`, `${FE04_CAMADA_ROTULO[c]} — GC mín. (%)`],
      [`${c}_abaixo_pp`, `${FE04_CAMADA_ROTULO[c]} — umidade: folga abaixo da ótima (p.p.)`],
      [`${c}_acima_pp`, `${FE04_CAMADA_ROTULO[c]} — umidade: folga acima da ótima (p.p.)`],
    ])
  ),
});

export function isLimiteTipo(v: string): v is LimiteTipo {
  return isOneOf(LIMITE_TIPOS, v);
}

// ----------------------------------------------------------------------------
// Metadados dos parâmetros de aceitação (T-227 S1.1, SPECS §Calibracao-Fichas C4/C15)
// ----------------------------------------------------------------------------

export type TipoCriterio = "minimo" | "maximo" | "faixa" | "alvo_abs" | "alvo_pct";
export type AmbitoEnsaio = "campo" | "laboratorio";

export interface LimiteParametro {
  tipo: LimiteTipo;
  campo: string;
  fe_code: string;
  ensaio: string;
  norma: string;
  ambito: AmbitoEnsaio;
  unidade: string;
  tipo_criterio: TipoCriterio;
  /** Variável `lim_*` lida pela fórmula da ficha; null = nenhuma fórmula lê hoje. */
  lim: string | null;
}

type ParametroBase = Omit<LimiteParametro, "tipo" | "norma">;

function parametro(tipo: LimiteTipo, base: ParametroBase): LimiteParametro {
  return { tipo, norma: LIMITE_TIPO_NORMA[tipo], ...base };
}

const VAM_TNMS = ["9_5", "12_5", "19", "25"] as const;
const VAM_VVS = ["3", "4", "5"] as const;

/** Campos do ligante CAP 50/70 e 30/45 (mesma ficha FE17, mesmos parâmetros). */
const LINHAS_CAP_ASFALTO: readonly LinhaLigante[] = [
    ["visc_135_min_cp", "Viscosidade Brookfield 135 °C", "cP", "minimo"],
    ["visc_150_min_cp", "Viscosidade Brookfield 150 °C", "cP", "minimo"],
    ["visc_177_min_cp", "Viscosidade Brookfield 177 °C", "cP", "faixa"],
    ["visc_177_max_cp", "Viscosidade Brookfield 177 °C", "cP", "faixa"],
    ["fulgor_min_c", "Ponto de fulgor", "°C", "minimo"],
    ["pen_retida_min_pct", "Penetração retida pós-RTFOT", "%", "minimo"],
    ["duct_rtfot_min_cm", "Ductilidade pós-RTFOT", "cm", "minimo"],
    ["pen_min_dmm", "Penetração", "0,1 mm", "faixa"],
    ["pen_max_dmm", "Penetração", "0,1 mm", "faixa"],
    ["duct_min_cm", "Ductilidade a 25 °C", "cm", "minimo"],
    ["pa_min_c", "Ponto de amolecimento", "°C", "faixa"],
    ["pa_max_c", "Ponto de amolecimento", "°C", "faixa"],
    ["ist_min", "Índice de susceptibilidade térmica (IST)", "adim.", "faixa"],
    ["ist_max", "Índice de susceptibilidade térmica (IST)", "adim.", "faixa"],
    ["perda_massa_max_pct", "Perda de massa pós-RTFOT", "%", "maximo"],
    ["delta_pa_rtfot_max_c", "Variação do PA pós-RTFOT", "°C", "maximo"],
];

export const LIMITE_PARAMETROS: readonly LimiteParametro[] = Object.freeze([
  parametro("meta_gc", { campo: "min_percent", fe_code: "FE22", ensaio: "Grau de compactação em pista", ambito: "campo", unidade: "%", tipo_criterio: "minimo", lim: "lim_meta_gc_min" }),
  ...(["pp_ate_20_rap", "pp_20_30_rap", "pp_acima_30_rap"] as const).map((campo) =>
    parametro("tolerancia_teor", { campo, fe_code: "FE20", ensaio: "Teor de ligante por %RAP", ambito: "laboratorio", unidade: "pp", tipo_criterio: "alvo_abs", lim: null })
  ),
  parametro("faixa_temperatura", { campo: "aplicacao_tol_c", fe_code: "FE22", ensaio: "Temperatura de aplicação", ambito: "campo", unidade: "°C", tipo_criterio: "alvo_abs", lim: null }),
  parametro("faixa_temperatura", { campo: "ambiente_min_c", fe_code: "FE21", ensaio: "Temperatura da superfície da pista", ambito: "campo", unidade: "°C", tipo_criterio: "minimo", lim: "lim_temp_superficie_min_c" }),
  parametro("faixa_temperatura", { campo: "ambiente_min_fino_c", fe_code: "FE21", ensaio: "Temperatura da superfície da pista (camada fina)", ambito: "campo", unidade: "°C", tipo_criterio: "minimo", lim: "lim_temp_superficie_min_fino_c" }),
  parametro("faixa_temperatura", { campo: "espessura_fina_cm", fe_code: "FE21", ensaio: "Espessura que define camada fina", ambito: "campo", unidade: "cm", tipo_criterio: "minimo", lim: "lim_temp_superficie_espessura_fina_cm" }),
  parametro("faixa_temperatura", { campo: "trafego_max_c", fe_code: "FE22", ensaio: "Temperatura para liberação ao tráfego", ambito: "campo", unidade: "°C", tipo_criterio: "maximo", lim: null }),
  parametro("tolerancia_espessura", { campo: "tol_percent", fe_code: "FE22", ensaio: "Espessura da camada", ambito: "campo", unidade: "%", tipo_criterio: "alvo_pct", lim: "lim_tol_espessura_pct" }),
  parametro("tolerancia_espessura", { campo: "tol_media_percent", fe_code: "FE22", ensaio: "Espessura — média do lote", ambito: "campo", unidade: "%", tipo_criterio: "alvo_pct", lim: null }),
  parametro("tolerancia_espessura", { campo: "janela_m", fe_code: "FE22", ensaio: "Frequência de medição da espessura", ambito: "campo", unidade: "m", tipo_criterio: "maximo", lim: null }),
  parametro("volumetria_vv", { campo: "rolamento_min", fe_code: "FE20", ensaio: "Vv da camada de rolamento", ambito: "laboratorio", unidade: "%", tipo_criterio: "faixa", lim: "lim_vol_vv_rolamento_min" }),
  parametro("volumetria_vv", { campo: "rolamento_max", fe_code: "FE20", ensaio: "Vv da camada de rolamento", ambito: "laboratorio", unidade: "%", tipo_criterio: "faixa", lim: "lim_vol_vv_rolamento_max" }),
  parametro("volumetria_vv", { campo: "binder_min", fe_code: "FE20", ensaio: "Vv da camada binder", ambito: "laboratorio", unidade: "%", tipo_criterio: "faixa", lim: "lim_vol_vv_binder_min" }),
  parametro("volumetria_vv", { campo: "binder_max", fe_code: "FE20", ensaio: "Vv da camada binder", ambito: "laboratorio", unidade: "%", tipo_criterio: "faixa", lim: "lim_vol_vv_binder_max" }),
  parametro("volumetria_rbv", { campo: "min", fe_code: "FE20", ensaio: "RBV/PBF", ambito: "laboratorio", unidade: "%", tipo_criterio: "faixa", lim: "lim_vol_pbf_min" }),
  parametro("volumetria_rbv", { campo: "max", fe_code: "FE20", ensaio: "RBV/PBF", ambito: "laboratorio", unidade: "%", tipo_criterio: "faixa", lim: "lim_vol_pbf_max" }),
  ...VAM_TNMS.flatMap((tnm) =>
    VAM_VVS.map((vv) =>
      parametro("volumetria_vam", { campo: `tnm_${tnm}_vv${vv}`, fe_code: "FE20", ensaio: "VAM mínimo", ambito: "laboratorio", unidade: "%", tipo_criterio: "minimo", lim: `lim_vol_vam_tnm_${tnm}_vv${vv}` })
    )
  ),
  parametro("tolerancia_teor_contrato", { campo: "tolerancia_pct", fe_code: "FE20", ensaio: "Teor de ligante vs. projeto", ambito: "laboratorio", unidade: "pp", tipo_criterio: "alvo_abs", lim: "lim_tl_tolerancia_pct" }),
  parametro("tolerancia_teor_contrato", { campo: "tolerancia_media_pct", fe_code: "FE20", ensaio: "Teor de ligante vs. projeto — média do lote", ambito: "laboratorio", unidade: "pp", tipo_criterio: "alvo_abs", lim: null }),
  parametro("grau_compactacao", { campo: "gc_min_percent", fe_code: "FE20", ensaio: "Grau de compactação (Marshall)", ambito: "laboratorio", unidade: "%", tipo_criterio: "faixa", lim: "lim_vol_gc_min" }),
  parametro("grau_compactacao", { campo: "gc_max_percent", fe_code: "FE20", ensaio: "Grau de compactação (Marshall)", ambito: "laboratorio", unidade: "%", tipo_criterio: "faixa", lim: "lim_vol_gc_max" }),
  parametro("temperatura_mistura", { campo: "tol_c", fe_code: "FE18", ensaio: "Temperatura da mistura vs. projeto", ambito: "campo", unidade: "°C", tipo_criterio: "alvo_abs", lim: "lim_temp_mistura_tol_c" }),
  parametro("temperatura_mistura", { campo: "compactacao_min_c", fe_code: "FE21", ensaio: "Temperatura mínima para iniciar a compactação", ambito: "campo", unidade: "°C", tipo_criterio: "minimo", lim: "lim_temp_mistura_min_c" }),
  parametro("temperatura_mistura", { campo: "teto_sem_alvo_c", fe_code: "FE18", ensaio: "Temperatura máxima da mistura (traço sem temperatura de projeto)", ambito: "campo", unidade: "°C", tipo_criterio: "maximo", lim: "lim_temp_mistura_teto_sem_alvo_c" }),
  parametro("dui_rrt", { campo: "rrt_min_percent", fe_code: "FE19", ensaio: "Dano por umidade induzida (RRT)", ambito: "laboratorio", unidade: "%", tipo_criterio: "minimo", lim: "lim_dui_rrt_min" }),
  ...(
    [
      ["aterro_corpo", "Aterro (corpo)", "aterro_corpo"],
      ["aterro_camada_final", "Aterro (camada final)", "aterro_camada_final"],
      ["reforco", "Reforço do subleito", "reforco"],
      ["sub_base", "Sub-base", "sub_base"],
      ["base", "Base", "base"],
    ] as const
  ).flatMap(([camada, rotulo]) => [
    parametro("isc_expansao", { campo: `${camada}_isc_min`, fe_code: "FE02", ensaio: `ISC — ${rotulo}`, ambito: "laboratorio", unidade: "%", tipo_criterio: "minimo", lim: `lim_isc_${camada}_min` }),
    parametro("isc_expansao", { campo: `${camada}_exp_max`, fe_code: "FE02", ensaio: `Expansão — ${rotulo}`, ambito: "laboratorio", unidade: "%", tipo_criterio: "maximo", lim: `lim_exp_${camada}_max` }),
  ]),
  parametro("umidade_agregado", { campo: "graudo_max_pct", fe_code: "FE36", ensaio: "Umidade do agregado graúdo", ambito: "laboratorio", unidade: "%", tipo_criterio: "maximo", lim: "lim_umid_agr_graudo_max_pct" }),
  parametro("umidade_agregado", { campo: "miudo_max_pct", fe_code: "FE36", ensaio: "Umidade do agregado miúdo", ambito: "laboratorio", unidade: "%", tipo_criterio: "maximo", lim: "lim_umid_agr_miudo_max_pct" }),
  parametro("equivalente_areia", { campo: "ea_min_pct", fe_code: "FE06", ensaio: "Equivalente de areia", ambito: "laboratorio", unidade: "%", tipo_criterio: "minimo", lim: "lim_ea_min_pct" }),
  parametro("textura_pista", { campo: "hs_min_mm", fe_code: "FE38", ensaio: "Macrotextura — HS (mancha de areia)", ambito: "campo", unidade: "mm", tipo_criterio: "faixa", lim: "lim_tex_hs_min_mm" }),
  parametro("textura_pista", { campo: "hs_max_mm", fe_code: "FE38", ensaio: "Macrotextura — HS (mancha de areia)", ambito: "campo", unidade: "mm", tipo_criterio: "faixa", lim: "lim_tex_hs_max_mm" }),
  parametro("textura_pista", { campo: "hs_abs_min_mm", fe_code: "FE38", ensaio: "Macrotextura — piso absoluto do HS", ambito: "campo", unidade: "mm", tipo_criterio: "minimo", lim: "lim_tex_hs_abs_min_mm" }),
  parametro("indice_forma", { campo: "forma_max", fe_code: "FE12", ensaio: "Índice de forma — paquímetro (c/e)", ambito: "laboratorio", unidade: "adim.", tipo_criterio: "maximo", lim: "lim_forma_max" }),
  parametro("textura_pista", { campo: "vrd_min", fe_code: "FE38", ensaio: "Microtextura — VDR (pêndulo)", ambito: "campo", unidade: "adim.", tipo_criterio: "minimo", lim: "lim_tex_vrd_min" }),
  parametro("vv_campo", { campo: "vv_min_pct", fe_code: "FE22", ensaio: "Vv de campo do testemunho (pela Gmm)", ambito: "campo", unidade: "%", tipo_criterio: "faixa", lim: "lim_vvcampo_min_pct" }),
  parametro("vv_campo", { campo: "vv_max_pct", fe_code: "FE22", ensaio: "Vv de campo do testemunho (pela Gmm)", ambito: "campo", unidade: "%", tipo_criterio: "faixa", lim: "lim_vvcampo_max_pct" }),
  parametro("rt_minima", { campo: "rt_min_mpa", fe_code: "FE20", ensaio: "Resistência à tração (RT)", ambito: "laboratorio", unidade: "MPa", tipo_criterio: "minimo", lim: "lim_rt_min_mpa" }),
  // T-227 S3a.1 — asfalto
  parametro("umidade_mistura", { campo: "max_pct", fe_code: "FE18", ensaio: "Umidade da mistura", ambito: "laboratorio", unidade: "%", tipo_criterio: "maximo", lim: "lim_umid_mistura_max_pct" }),
  parametro("umidade_mistura", { campo: "max_pct_basaltico", fe_code: "FE18", ensaio: "Umidade da mistura (agregado basáltico)", ambito: "laboratorio", unidade: "%", tipo_criterio: "maximo", lim: "lim_umid_mistura_max_pct_basaltico" }),
  parametro("filer_betume", { campo: "filer_min", fe_code: "FE20", ensaio: "Relação fíler/betume", ambito: "laboratorio", unidade: "adim.", tipo_criterio: "faixa", lim: "lim_filer_betume_min" }),
  parametro("filer_betume", { campo: "filer_max", fe_code: "FE20", ensaio: "Relação fíler/betume", ambito: "laboratorio", unidade: "adim.", tipo_criterio: "faixa", lim: "lim_filer_betume_max" }),
  parametro("marshall_cp", { campo: "absorcao_max_pct", fe_code: "FE20", ensaio: "Absorção do CP Marshall", ambito: "laboratorio", unidade: "%", tipo_criterio: "maximo", lim: "lim_ms_absorcao_max_pct" }),
  parametro("marshall_cp", { campo: "espessura_min_mm", fe_code: "FE20", ensaio: "Espessura do CP Marshall", ambito: "laboratorio", unidade: "mm", tipo_criterio: "faixa", lim: "lim_ms_espessura_min_mm" }),
  parametro("marshall_cp", { campo: "espessura_max_mm", fe_code: "FE20", ensaio: "Espessura do CP Marshall", ambito: "laboratorio", unidade: "mm", tipo_criterio: "faixa", lim: "lim_ms_espessura_max_mm" }),
  parametro("marshall_cp", { campo: "estab_min_kn", fe_code: "FE20", ensaio: "Estabilidade Marshall", ambito: "laboratorio", unidade: "kN", tipo_criterio: "minimo", lim: "lim_ms_estab_min_kn" }),
  parametro("marshall_cp", { campo: "fluxo_min_mm", fe_code: "FE20", ensaio: "Fluência Marshall", ambito: "laboratorio", unidade: "mm", tipo_criterio: "faixa", lim: "lim_ms_fluxo_min_mm" }),
  parametro("marshall_cp", { campo: "fluxo_max_mm", fe_code: "FE20", ensaio: "Fluência Marshall", ambito: "laboratorio", unidade: "mm", tipo_criterio: "faixa", lim: "lim_ms_fluxo_max_mm" }),
  parametro("tolerancia_densidade", { campo: "gmm_replicas_max", fe_code: "FE34", ensaio: "Gmm — réplicas (Rice)", ambito: "laboratorio", unidade: "g/cm³", tipo_criterio: "maximo", lim: "lim_gmm_replicas_max" }),
  parametro("tolerancia_densidade", { campo: "calibracao_densimetro_max", fe_code: "FE33", ensaio: "Calibração do densímetro não nuclear", ambito: "campo", unidade: "g/cm³", tipo_criterio: "maximo", lim: "lim_calib_densimetro_max_gcm3" }),
  parametro("tolerancia_densidade", { campo: "gmb_grupo_max", fe_code: "FE20", ensaio: "Gmb — dispersão do grupo de CPs", ambito: "laboratorio", unidade: "g/cm³", tipo_criterio: "maximo", lim: "lim_gmb_grupo_max" }),
  parametro("iri", { campo: "novo_max_m_km", fe_code: "FE24", ensaio: "IRI — pavimento novo", ambito: "campo", unidade: "m/km", tipo_criterio: "maximo", lim: "lim_iri_novo_max_m_km" }),
  parametro("iri", { campo: "restauracao_max_m_km", fe_code: "FE24", ensaio: "IRI — restauração", ambito: "campo", unidade: "m/km", tipo_criterio: "maximo", lim: "lim_iri_restauracao_max_m_km" }),
  // T-227 S3a.7 — faixa de trabalho granulométrica da FE20
  ...SERIE_031.map((p) =>
    parametro("faixa_trabalho", { campo: `tol_${p}`, fe_code: "FE20", ensaio: "Faixa de trabalho granulométrica", ambito: "laboratorio", unidade: "pp", tipo_criterio: "alvo_abs", lim: `lim_gr_ft_tol_${p}` })
  ),
  // T-227 S3b.1 — FE04, compactação in situ (frasco de areia), por camada
  ...FE04_CAMADAS.flatMap((c) => [
    parametro("gc_solo", { campo: `${c}_min_pct`, fe_code: "FE04", ensaio: `GC — ${FE04_CAMADA_ROTULO[c]}`, ambito: "campo", unidade: "%", tipo_criterio: "minimo", lim: `lim_gc_solo_${c}_min_pct` }),
    parametro("umidade_compactacao", { campo: `${c}_abaixo_pp`, fe_code: "FE04", ensaio: `Umidade abaixo da ótima — ${FE04_CAMADA_ROTULO[c]}`, ambito: "campo", unidade: "pp", tipo_criterio: "faixa", lim: `lim_umid_comp_${c}_abaixo_pp` }),
    parametro("umidade_compactacao", { campo: `${c}_acima_pp`, fe_code: "FE04", ensaio: `Umidade acima da ótima — ${FE04_CAMADA_ROTULO[c]}`, ambito: "campo", unidade: "pp", tipo_criterio: "faixa", lim: `lim_umid_comp_${c}_acima_pp` }),
  ]),
  // T-227 S3d.1 — ligantes (DECISÃO-60: prefixos lim_cap5070_, lim_cap6085_, lim_ab_). Todos de laboratório.
  ...ligante("cap_50_70", "FE17", "lim_cap5070_", LINHAS_CAP_ASFALTO),
  ...ligante("cap_30_45", "FE17", "lim_cap3045_", LINHAS_CAP_ASFALTO),
  ...ligante("cap_polimero_60_85", "FE15", "lim_cap6085_", [
    ["visc_135_max_cp", "Viscosidade Brookfield 135 °C", "cP", "maximo"],
    ["visc_150_max_cp", "Viscosidade Brookfield 150 °C", "cP", "maximo"],
    ["visc_177_max_cp", "Viscosidade Brookfield 177 °C", "cP", "maximo"],
    ["pen_min_dmm", "Penetração", "0,1 mm", "faixa"],
    ["pen_max_dmm", "Penetração", "0,1 mm", "faixa"],
    ["pa_min_c", "Ponto de amolecimento", "°C", "minimo"],
    ["rec_elastica_min_pct", "Recuperação elástica", "%", "minimo"],
    ["fulgor_min_c", "Ponto de fulgor", "°C", "minimo"],
    ["separacao_fase_max_c", "Separação de fase", "°C", "maximo"],
    ["pen_retida_min_pct", "Penetração retida pós-RTFOT", "%", "minimo"],
    ["delta_pa_rtfot_min_c", "Variação do PA pós-RTFOT", "°C", "faixa"],
    ["delta_pa_rtfot_max_c", "Variação do PA pós-RTFOT", "°C", "faixa"],
    ["rec_elastica_retida_min_pct", "Recuperação elástica retida pós-RTFOT", "%", "minimo"],
    ["perda_massa_max_pct", "Perda de massa pós-RTFOT", "%", "maximo"],
  ]),
  ...ligante("asfalto_borracha", "FE14", "lim_ab_", [
    ["visc_175_min_cp_ab8", "Viscosidade Brookfield 175 °C — AB-8", "cP", "faixa"],
    ["visc_175_max_cp_ab8", "Viscosidade Brookfield 175 °C — AB-8", "cP", "faixa"],
    ["visc_175_min_cp_ab22", "Viscosidade Brookfield 175 °C — AB-22", "cP", "faixa"],
    ["visc_175_max_cp_ab22", "Viscosidade Brookfield 175 °C — AB-22", "cP", "faixa"],
    ["pa_min_c_ab8", "Ponto de amolecimento — AB-8", "°C", "minimo"],
    ["pa_min_c_ab22", "Ponto de amolecimento — AB-22", "°C", "minimo"],
    ["rec_elastica_min_pct_ab8", "Recuperação elástica — AB-8", "%", "minimo"],
    ["rec_elastica_min_pct_ab22", "Recuperação elástica — AB-22", "%", "minimo"],
    ["delta_pa_rtfot_max_c", "Variação do PA pós-RTFOT", "°C", "maximo"],
    ["fulgor_min_c", "Ponto de fulgor", "°C", "minimo"],
    ["separacao_fase_max_c", "Separação de fase", "°C", "maximo"],
    ["pen_retida_min_pct", "Penetração retida pós-RTFOT", "%", "minimo"],
    ["rec_elastica_rtfot_min_pct", "Recuperação elástica pós-RTFOT (sobre a original)", "%", "minimo"],
    ["perda_massa_max_pct", "Variação de massa pós-RTFOT", "%", "maximo"],
    ["pen_min_dmm", "Penetração", "0,1 mm", "faixa"],
    ["pen_max_dmm", "Penetração", "0,1 mm", "faixa"],
  ]),
]);

type LinhaLigante = readonly [campo: string, ensaio: string, unidade: string, tipo_criterio: TipoCriterio];

/** Linhas de um ligante: uma por campo; `lim` = prefixo + campo. Declarada como function para içar acima do uso. */
function ligante(tipo: LimiteTipo, fe_code: string, prefixoLim: string, linhas: readonly LinhaLigante[]): LimiteParametro[] {
  return linhas.map(([campo, ensaio, unidade, tipo_criterio]) =>
    parametro(tipo, { campo, fe_code, ensaio, ambito: "laboratorio", unidade, tipo_criterio, lim: `${prefixoLim}${campo}` })
  );
}
