import { z, msgTipo, msgTipoEnum } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";
import { lerKm, lerNumero } from "@/lib/domain/malha/numeros";
import type { CbrSubleito, NaResumo } from "@/lib/domain/sondagem/resumo";
import { CONSISTENCIAS, CRITERIOS_PARALISACAO, TIPOS_SONDAGEM, type TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import {
  FUNCOES_PAVIMENTO,
  MATERIAIS_PAVIMENTO,
  SENTIDOS_PAV,
  TIPOS_CAMADA,
  erroDefeitos,
  erroEstadosCamada,
} from "@/lib/domain/sondagem/janela_pavimento";
import { TRECHO_FAIXAS, TRECHO_PISTAS } from "@/lib/trecho/status";
import { SEGMENTO_TIPOS_PISTA } from "@/lib/segmento/schema";

/**
 * Schemas Zod do acervo de sondagens — SPECS-Pavicycle.studio.md §Sondagens §3/§4.
 * Autoridade dos nomes de coluna: supabase/migrations/0096_t193_sondagem.sql.
 *
 * Números chegam do formulário como texto pt-BR ("10,45", "485284,0024", "56+300"):
 * a leitura é `lerNumero`/`lerKm` (lib/domain/malha/numeros.ts), nunca outro parser.
 */

const vazio = (v: unknown) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");
// Texto ilegível vira NaN → o z.number() acusa a mensagem de campo; vazio vira undefined.
const lerTexto = (v: unknown) => (vazio(v) ? undefined : typeof v === "string" ? (lerNumero(v) ?? NaN) : v);
const lerTextoKm = (v: unknown) => (vazio(v) ? undefined : typeof v === "string" ? (lerKm(v) ?? NaN) : v);

const MSG_NUM = "Valor numérico inválido";
const MSG_KM = "Km inválido (ex.: 56,300 ou 56+300)";
const numero = () => z.preprocess(lerTexto, z.number({ error: msgTipo(MSG_NUM, "Campo obrigatório") }));
const numeroOpt = () => z.preprocess(lerTexto, z.number({ error: msgTipo(MSG_NUM) }).optional());
const km = () => z.preprocess(lerTextoKm, z.number({ error: msgTipo(MSG_KM, "Informe o km") }));
const kmOpt = () => z.preprocess(lerTextoKm, z.number({ error: msgTipo(MSG_KM) }).optional());
const enumOpt = <T extends [string, ...string[]]>(valores: T) =>
  z.preprocess((v) => (vazio(v) ? undefined : v), z.enum(valores).optional());
const data = () =>
  z.preprocess((v) => (vazio(v) ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida").optional());

export const LADOS = ["LD", "LE", "eixo", "canteiro"] as const;
/**
 * Local da janela de pavimento e do testemunho (migration 0224): reaproveita as listas de `trecho` (via e faixa)
 * e de `segmento` (simples/dupla). Valores = CHECK `sondagem_pav_*_check` (teste de paridade).
 */
export const PAV_PISTAS = TRECHO_PISTAS;
export const PAV_FAIXAS = TRECHO_FAIXAS.filter((f) => f !== "central");
export const PAV_TIPOS_PISTA = SEGMENTO_TIPOS_PISTA;
export const DATUNS = ["sirgas2000", "sad69", "wgs84"] as const;
/** `boletim` = cota impressa no boletim sem RN declarada (acervo DNIT, T-195). */
export const COTA_ORIGENS_INFORMADAS = ["levantamento_rn", "arbitraria", "boletim"] as const;
/** Quem gerou o dado (T-195): a concessão ou um acervo herdado. */
export const ORIGENS_DADO = ["concessao", "acervo_dnit", "acervo_terceiro"] as const;
export type OrigemDado = (typeof ORIGENS_DADO)[number];
export type Lado = (typeof LADOS)[number];
export type Datum = (typeof DATUNS)[number];

const rodovia = z.string().trim().min(1, "Informe a rodovia (ex.: BR-116/BA)").max(40);
const rodoviaOpt = optionalString(40);

// ---------------------------------------------------------------------------
// Posição (§4)
// ---------------------------------------------------------------------------

const POSICAO_SCHEMA = z.discriminatedUnion("modo", [
  z.object({
    modo: z.literal("km"),
    rodovia,
    km: km(),
    lado: enumOpt([...LADOS]),
    afastamento_m: numeroOpt().refine((v) => v === undefined || (v >= 0 && v <= 10000), "Afastamento entre 0 e 10.000 m"),
  }),
  z.object({
    modo: z.literal("utm"),
    utm_e: numero(),
    utm_n: numero(),
    utm_fuso: z.preprocess(
      lerTexto,
      z
        .number({ error: msgTipo("Fuso inválido", "Informe o fuso UTM") })
        .int("Fuso inválido")
        .min(18, "Fuso entre 18 e 25")
        .max(25, "Fuso entre 18 e 25")
    ),
    datum: z.enum(DATUNS, { error: msgTipoEnum("Informe o datum", "Informe o datum") }),
    rodovia: rodoviaOpt,
    km: kmOpt(),
    lado: enumOpt([...LADOS]),
  }),
  z.object({
    modo: z.literal("latlng"),
    lat: numero().refine((v) => v >= -90 && v <= 90, "Latitude entre -90 e 90"),
    lng: numero().refine((v) => v >= -180 && v <= 180, "Longitude entre -180 e 180"),
    rodovia: rodoviaOpt,
    km: kmOpt(),
    lado: enumOpt([...LADOS]),
  }),
]);

// ---------------------------------------------------------------------------
// Sondagem (§3.1)
// ---------------------------------------------------------------------------

const positivo = (max: number) =>
  numeroOpt().refine((v) => v === undefined || (v > 0 && v <= max), `Valor deve ser maior que 0 e até ${max}`);

/** Lista de códigos: vazio → undefined; texto solto vira lista de um item. */
const listaTexto = () =>
  z.preprocess(
    (v) => (vazio(v) ? undefined : Array.isArray(v) ? v : [v]),
    z.array(z.string().trim().min(1).max(60)).optional()
  );
/** Dimensão da janela em cm, inteiro positivo (a lista tem teto de 1000 cm = 10 m). */
const cmInteiro = () =>
  z.preprocess(
    lerTexto,
    z.number({ error: msgTipo(MSG_NUM) }).int("Número inteiro de cm").min(1, "Maior que 0").max(1000, "Até 1000 cm").optional()
  );

export const SONDAGEM_FORM_SCHEMA = z
  .object({
    // Vazio só vale para testemunho: o banco gera o código (CPA-0001...). Os outros tipos exigem (ver superRefine).
    codigo: z.preprocess(
      (v) => (vazio(v) ? undefined : v),
      z.string().trim().max(60, "Máximo 60 caracteres").optional()
    ),
    tipo: z.enum(TIPOS_SONDAGEM, { error: msgTipoEnum("Tipo inválido", "Informe o tipo") }),
    sondagem_origem_id: z.preprocess(
      (v) => (vazio(v) ? undefined : v),
      z.string().guid("Sondagem de origem inválida").optional()
    ),
    finalidade: optionalString(120),
    executora: optionalString(120),
    laboratorio: optionalString(120),
    responsavel_tecnico: optionalString(120),
    crea: optionalString(40),
    art: optionalString(60),
    sondador: optionalString(120),
    documento_numero: optionalString(60),
    documento_revisao: optionalString(20),
    os_contrato: optionalString(60),
    data_inicio: data(),
    data_fim: data(),
    prof_programada_m: positivo(1000),
    prof_final_m: numero().refine((v) => v > 0 && v <= 1000, "Profundidade final deve ser maior que 0 e até 1000 m"),
    criterio_paralisacao: enumOpt(CRITERIOS_PARALISACAO.map((c) => c.valor) as [string, ...string[]]),
    paralisacao_obs: optionalString(500),
    revestimento_diam_mm: positivo(1000),
    revestimento_comp_m: positivo(1000),
    amostrador_de_mm: positivo(1000),
    amostrador_di_mm: positivo(1000),
    martelo_kg: positivo(1000),
    queda_cm: positivo(1000),
    sistema: enumOpt(["manual", "automatico"]),
    diametro_trado_pol: positivo(100),
    posicao: POSICAO_SCHEMA,
    cota_boca_m: numeroOpt(),
    cota_origem: enumOpt([...COTA_ORIGENS_INFORMADAS]),
    // T-195 (§11): rastreabilidade com o projeto e qualidade da posição.
    estaca: optionalString(30),
    estaqueamento: optionalString(120),
    km_snv: kmOpt(),
    km_estimado: z.boolean().default(false),
    datum_inferido: z.boolean().default(false),
    origem_dado: z.preprocess((v) => (vazio(v) ? "concessao" : v), z.enum(ORIGENS_DADO, { error: msgTipoEnum("Origem inválida") })),
    origem_ref: optionalString(120),
    data_documento: data(),
    observacao: optionalString(2000),
    // Local e janela de pavimento / testemunho (migration 0224). Todos opcionais: furo antigo não é tocado.
    pav_pista: enumOpt([...TRECHO_PISTAS] as [string, ...string[]]),
    pav_tipo_pista: enumOpt([...SEGMENTO_TIPOS_PISTA]),
    pav_faixa: enumOpt(PAV_FAIXAS as unknown as [string, ...string[]]),
    pav_sentido: enumOpt([...SENTIDOS_PAV]),
    janela_comprimento_cm: cmInteiro(),
    janela_largura_cm: cmInteiro(),
    janela_defeitos: listaTexto(),
  })
  .superRefine((v, ctx) => {
    if (!v.codigo && v.tipo !== "testemunho") {
      ctx.addIssue({ code: "custom", path: ["codigo"], message: "Informe o código" });
    }
    if (v.janela_defeitos) {
      const erro = erroDefeitos(v.janela_defeitos);
      if (erro) ctx.addIssue({ code: "custom", path: ["janela_defeitos"], message: erro });
    }
    if (v.cota_boca_m !== undefined && !v.cota_origem) {
      ctx.addIssue({ code: "custom", path: ["cota_origem"], message: "Informe a origem da cota" });
    }
    if (v.cota_boca_m === undefined && v.cota_origem) {
      ctx.addIssue({ code: "custom", path: ["cota_boca_m"], message: "Informe a cota ou remova a origem" });
    }
    if (v.data_inicio && v.data_fim && v.data_fim < v.data_inicio) {
      ctx.addIssue({ code: "custom", path: ["data_fim"], message: "A data final não pode ser anterior à inicial" });
    }
    const p = v.posicao;
    if (v.origem_dado !== "concessao" && !v.data_inicio && !v.data_documento) {
      ctx.addIssue({
        code: "custom",
        path: ["data_documento"],
        message: "Furo de acervo precisa de data: a de execução ou, sem ela, a data do documento/projeto.",
      });
    }
    if (v.datum_inferido && p.modo !== "utm") {
      ctx.addIssue({ code: "custom", path: ["datum_inferido"], message: "Datum inferido só vale para coordenada UTM informada." });
    }
    if (p.modo !== "km" && p.km !== undefined && !p.rodovia) {
      ctx.addIssue({ code: "custom", path: ["posicao", "rodovia"], message: "Informe a rodovia do km" });
    }
    // Sem LD/LE não há para onde deslocar (a 0097 aplicava LE a um lado NULL; corrigido na 0102).
    if (p.modo === "km" && (p.afastamento_m ?? 0) > 0 && p.lado !== "LD" && p.lado !== "LE") {
      ctx.addIssue({ code: "custom", path: ["posicao", "lado"], message: "Informe o lado (LD ou LE) para aplicar o afastamento." });
    }
  });
export type SondagemForm = z.infer<typeof SONDAGEM_FORM_SCHEMA>;

// ---------------------------------------------------------------------------
// Filhas (§3.2–§3.5) — gravadas por substituição integral
// ---------------------------------------------------------------------------

const inteiroOpt = () =>
  z.preprocess(
    lerTexto,
    z.number({ error: msgTipo(MSG_NUM) }).int("Número inteiro").min(0, "Não pode ser negativo").optional()
  );
const pct = () => numeroOpt().refine((v) => v === undefined || (v >= 0 && v <= 100), "Entre 0 e 100");
const hora = () =>
  z.preprocess(
    (v) => (vazio(v) ? undefined : v),
    z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida (HH:MM)").optional()
  );

export const CAMADA_FORM_SCHEMA = z
  .object({
    // Camada já salva: com o id, corrigir a profundidade mantém a camada e a letra dela (testemunho).
    id: z.preprocess((v) => (vazio(v) ? undefined : v), z.string().guid("Camada inválida").optional()),
    prof_de_m: numero().refine((v) => v >= 0, "Não pode ser negativa"),
    prof_ate_m: numero(),
    descricao: z.string().trim().min(1, "Descreva a camada").max(500),
    cor: optionalString(60),
    consistencia_compacidade: enumOpt(CONSISTENCIAS.map((c) => c.valor) as [string, ...string[]]),
    origem: enumOpt(["aterro", "transportado", "residual", "saprolito", "rocha_alterada", "rocha_sa", "pavimento"]),
    funcao_pavimento: enumOpt([...FUNCOES_PAVIMENTO]),
    material_pavimento: optionalString(60),
    // Material por código, tipo (só com "outro") e estados da camada (migration 0224).
    material_pavimento_cod: enumOpt(MATERIAIS_PAVIMENTO.map((m) => m.codigo) as [string, ...string[]]),
    tipo_camada_outro: enumOpt([...TIPOS_CAMADA]),
    estados_pavimento: listaTexto(),
    estado_outro_texto: optionalString(200),
    estados_visuais: listaTexto(),
    unidade_id: z.preprocess((v) => (vazio(v) ? undefined : v), z.string().guid("Unidade inválida").optional()),
    lente: z.boolean().default(false),
    amostra_codigo: optionalString(60),
    hrb: optionalString(20),
    sucs: optionalString(20),
    mct: optionalString(20),
    umidade_pct: pct(),
    observacao: optionalString(500),
  })
  .refine((v) => v.prof_ate_m > v.prof_de_m, {
    path: ["prof_ate_m"],
    message: "Deve ser maior que a profundidade inicial",
  })
  .superRefine((v, ctx) => {
    if (v.material_pavimento_cod === "outro" && !v.tipo_camada_outro) {
      ctx.addIssue({ code: "custom", path: ["tipo_camada_outro"], message: "Informe o tipo da camada (asfáltica, granular, cimentada ou solo)." });
    }
    if (v.material_pavimento_cod !== "outro" && v.tipo_camada_outro) {
      ctx.addIssue({ code: "custom", path: ["tipo_camada_outro"], message: "O tipo só vale para material \"Outro\"." });
    }
    if (v.material_pavimento_cod === "outro" && !v.material_pavimento) {
      ctx.addIssue({ code: "custom", path: ["material_pavimento"], message: "Descreva o material \"Outro\"." });
    }
    const estados = v.estados_pavimento ?? [];
    if (estados.length === 0 && (v.estado_outro_texto || (v.estados_visuais ?? []).length > 0)) {
      ctx.addIssue({ code: "custom", path: ["estados_pavimento"], message: "Marque o estado da camada." });
      return;
    }
    if (estados.length === 0) return;
    const erro = erroEstadosCamada({
      estados,
      funcao: v.funcao_pavimento,
      materialCod: v.material_pavimento_cod,
      tipoOutro: v.tipo_camada_outro,
      estadoOutroTexto: v.estado_outro_texto,
      estadosVisuais: v.estados_visuais,
    });
    if (erro) ctx.addIssue({ code: "custom", path: ["estados_pavimento"], message: erro });
  });
export type CamadaForm = z.infer<typeof CAMADA_FORM_SCHEMA>;

const pen = () =>
  z.preprocess(
    lerTexto,
    z.number({ error: msgTipo(MSG_NUM) }).min(0, "Entre 0 e 15 cm").max(15, "Entre 0 e 15 cm").default(15)
  );

export const SPT_FORM_SCHEMA = z.object({
  prof_m: numero().refine((v) => v >= 0, "Não pode ser negativa"),
  golpes_1: inteiroOpt(),
  golpes_2: inteiroOpt(),
  golpes_3: inteiroOpt(),
  pen_1_cm: pen(),
  pen_2_cm: pen(),
  pen_3_cm: pen(),
  amostra_codigo: optionalString(60),
  metodo_avanco: enumOpt(["TC", "TH", "lavagem"]),
});
export type SptForm = z.infer<typeof SPT_FORM_SCHEMA>;

export const NA_FORM_SCHEMA = z
  .object({
    tipo: z.enum(["inicial", "24h", "outro"], { error: msgTipoEnum("Tipo inválido", "Informe o tipo") }),
    data: data(),
    hora: hora(),
    nao_encontrado: z.boolean().default(false),
    prof_na_m: numeroOpt().refine((v) => v === undefined || v >= 0, "Não pode ser negativa"),
    prof_furo_m: numeroOpt(),
  })
  .superRefine((v, ctx) => {
    if (v.nao_encontrado && v.prof_na_m !== undefined) {
      ctx.addIssue({ code: "custom", path: ["prof_na_m"], message: "NA não encontrado: deixe a profundidade em branco" });
    }
    if (!v.nao_encontrado && v.prof_na_m === undefined) {
      ctx.addIssue({ code: "custom", path: ["prof_na_m"], message: "Informe a profundidade do NA ou marque não encontrado" });
    }
  });
export type NaForm = z.infer<typeof NA_FORM_SCHEMA>;

export const MANOBRA_FORM_SCHEMA = z
  .object({
    prof_de_m: numero().refine((v) => v >= 0, "Não pode ser negativa"),
    prof_ate_m: numero(),
    diametro: enumOpt(["NX", "HX", "BX", "HQ", "NQ"]),
    recuperacao_pct: pct(),
    rqd_pct: pct(),
    grau_alteracao: enumOpt(["A1", "A2", "A3", "A4"]),
    grau_fraturamento: enumOpt(["F1", "F2", "F3", "F4", "F5"]),
    observacao: optionalString(500),
  })
  .superRefine((v, ctx) => {
    if (v.prof_ate_m <= v.prof_de_m) {
      ctx.addIssue({ code: "custom", path: ["prof_ate_m"], message: "Deve ser maior que a profundidade inicial" });
    }
    if (v.rqd_pct !== undefined && v.recuperacao_pct !== undefined && v.rqd_pct > v.recuperacao_pct) {
      ctx.addIssue({ code: "custom", path: ["rqd_pct"], message: "RQD não pode exceder a recuperação" });
    }
  });
export type ManobraForm = z.infer<typeof MANOBRA_FORM_SCHEMA>;

/** Leitura do DCP: penetração acumulada (mm) após a série de golpes (T-195, §11). */
export const DCP_FORM_SCHEMA = z.object({
  prof_mm: numero().refine((v) => v >= 0 && v <= 10000, "Penetração entre 0 e 10.000 mm"),
  golpes: z.preprocess(
    lerTexto,
    z.number({ error: msgTipo(MSG_NUM, "Informe os golpes") }).int("Número inteiro de golpes").min(1, "Ao menos 1 golpe")
  ),
});
export type DcpForm = z.infer<typeof DCP_FORM_SCHEMA>;

// ---------------------------------------------------------------------------
// Laboratório por camada (aba LAB da planilha, T-195 §11) — vira ensaios comuns (§3.7)
// ---------------------------------------------------------------------------

export const ENERGIAS_PROCTOR = ["normal", "intermediaria", "modificada"] as const;
/** Ensaio de consistência sem resultado numérico: não plástico / não líquido. */
const NP_NL = ["NP", "NL"] as const;
const DENS_MAX_G_CM3 = 5;
const MSG_DENS = `Densidade em g/cm³ (até ${DENS_MAX_G_CM3}); o valor parece estar em kg/m³: divida por 1000.`;
const densidade = () => numeroOpt().refine((v) => v === undefined || (v > 0 && v <= DENS_MAX_G_CM3), MSG_DENS);
const limite = () =>
  z.preprocess(
    (v) => (vazio(v) ? undefined : typeof v === "string" && /^n[pl]$/i.test(v.trim()) ? v.trim().toUpperCase() : lerTexto(v)),
    z.union([z.enum(NP_NL), z.number({ error: msgTipo("Use um número, NP ou NL") }).min(0, "Não pode ser negativo")]).optional()
  );
const faixa = (max: number) => numeroOpt().refine((v) => v === undefined || (v >= 0 && v <= max), `Entre 0 e ${max}`);

/** Chaves de peneira na ordem da série (rótulo exibido no metadata do ensaio). */
export const PENEIRAS = [
  ["p_2pol", "2\""], ["p_1pol", "1\""], ["p_3_4pol", "3/4\""], ["p_3_8pol", "3/8\""],
  ["p_n4", "#4"], ["p_n10", "#10"], ["p_n40", "#40"], ["p_n200", "#200"],
] as const;

export const LAB_FORM_SCHEMA = z.object({
  amostra_codigo: z.string().trim().min(1, "Informe a amostra").max(60),
  data_ensaio: data(),
  laboratorio: optionalString(120),
  p_2pol: pct(), p_1pol: pct(), p_3_4pol: pct(), p_3_8pol: pct(),
  p_n4: pct(), p_n10: pct(), p_n40: pct(), p_n200: pct(),
  ll_pct: limite(),
  ip_pct: limite(),
  ig: faixa(40),
  hrb: optionalString(20),
  energia: enumOpt([...ENERGIAS_PROCTOR]),
  dens_max_g_cm3: densidade(),
  umid_otima_pct: pct(),
  isc_pct: faixa(500),
  expansao_pct: pct(),
  dens_in_situ_g_cm3: densidade(),
  umid_in_situ_pct: pct(),
  gc_pct: faixa(150),
});
export type LabForm = z.infer<typeof LAB_FORM_SCHEMA>;

// ---------------------------------------------------------------------------
// Linhas lidas do banco (queries.ts) — numéricos já convertidos para number
// ---------------------------------------------------------------------------

export interface FiltroSondagem {
  tipo?: TipoSondagem;
  status?: "rascunho" | "conferida";
  rodovia?: string;
  kmDe?: number;
  kmAte?: number;
  /** Período sobre `data_inicio` (ISO yyyy-mm-dd, inclusivo). */
  dataDe?: string;
  dataAte?: string;
  /** Trecho do nome da executora, sem diferenciar maiúsculas. */
  executora?: string;
  origemDado?: OrigemDado;
}

export interface SondagemListRow {
  id: string;
  codigo: string;
  /** Código que o aparelho deu em campo e que pode estar escrito na peça (migration 0257). */
  codigo_provisorio?: string | null;
  tipo: TipoSondagem;
  status: "rascunho" | "conferida";
  executora: string | null;
  data_fim: string | null;
  rodovia: string | null;
  km: number | null;
  lado: Lado | null;
  prof_final_m: number;
  cota_boca_m: number | null;
  cota_origem: string | null;
  origem_dado: OrigemDado;
  longitude: number | null;
  latitude: number | null;
}

export interface SondagemDetalhe extends SondagemListRow {
  projeto_id: string;
  /** Demais colunas de `sondagem` (§3.1), numéricos já convertidos. */
  dados: Record<string, unknown>;
  camadas: Record<string, unknown>[];
  spt: Record<string, unknown>[];
  lavagem: Record<string, unknown>[];
  na: Record<string, unknown>[];
  manobras: Record<string, unknown>[];
  dcp: Record<string, unknown>[];
  anexos: Record<string, unknown>[];
}

/** Leitura do balão do furo no mapa (DECISÃO-128, T-281): ver `carregarResumoFuro`. */
export interface ResumoFuro {
  codigo: string;
  tipo: TipoSondagem;
  rodovia: string | null;
  km: number | null;
  profundidadeM: number;
  /** `data_fim`, depois `data_inicio`, depois `data_documento`. */
  data: string | null;
  executora: string | null;
  nCamadas: number;
  na: NaResumo | null;
  cbr: CbrSubleito;
  detalhe: SondagemDetalhe;
  unidades: SondagemUnidadeRow[];
}

/** Linha do catálogo de unidades geotécnicas da concessão (§3.6). */
export interface SondagemUnidadeRow {
  id: string;
  codigo: string;
  nome: string;
  ordem: number;
  grupo: string;
  cor_hex: string;
  /** Padrão de hachura do perfil (§5); null = cor sólida. */
  hachura: string | null;
}

// ---------------------------------------------------------------------------
// Anexos (§3.8) — T-193 Task 7. Constantes aqui (e não em anexo.ts, server-only)
// porque o painel client também as usa.
// ---------------------------------------------------------------------------

/** Valores = CHECK de `sondagem_anexo.tipo` (mig 0096). */
export const TIPOS_ANEXO = ["boletim_pdf", "foto", "planilha", "croqui", "outro"] as const;
export type TipoAnexo = (typeof TIPOS_ANEXO)[number];
/**
 * Valores aceitos pelo banco = CHECK `sondagem_anexo_tipo_check` (migration 0225): os do painel mais as duas fotos
 * da extração do testemunho. `TIPOS_ANEXO` segue como está: é o que o painel de anexos oferece hoje.
 */
export const TIPOS_ANEXO_BANCO = [...TIPOS_ANEXO, "foto_pista_testemunho", "foto_tapamento"] as const;
export type TipoAnexoBanco = (typeof TIPOS_ANEXO_BANCO)[number];
/** As duas fotos da extração do testemunho: só imagem, e só pela tela do testemunho. */
export const TIPOS_FOTO_TESTEMUNHO = ["foto_pista_testemunho", "foto_tapamento"] as const;
export type TipoFotoTestemunho = (typeof TIPOS_FOTO_TESTEMUNHO)[number];

/**
 * Igual ao `serverActions.bodySizeLimit: "10mb"` do next.config (ruling R14): acima disso o
 * Next recusa antes da action, com erro genérico. O bucket (mig 0096) aceita 20 MB, mas o R2
 * não aplica esse limite: a action é a trava.
 */
/** 9,5 MB: folga para o envelope multipart dentro do `serverActions.bodySizeLimit` (10 MB) do Next. */
export const ANEXO_MAX_BYTES = 9_961_472;
export const ANEXO_MAX_ROTULO = "9,5 MB";
/** Frase única do tamanho da planilha de importação (cliente e servidor). */
export const MSG_IMPORTACAO_GRANDE = "O arquivo passa de 10 MB. Divida a planilha em mais de um arquivo.";

export interface SondagemAnexoRow {
  id: string;
  tipo: TipoAnexoBanco;
  nome_arquivo: string;
  mime: string;
  tamanho_bytes: number;
  criado_em: string;
  /** URL assinada de curta duração; "" quando a assinatura falhou. */
  url: string;
}
