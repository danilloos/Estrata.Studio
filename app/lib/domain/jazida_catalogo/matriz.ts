/**
 * Catálogo da matriz de evidências de jazidas (T-119 / Frente CLJ).
 *
 * Spec — SPECS-Pavicycle.studio.md §Jazidas §3 (`jazida_evidencia.item_key`
 * sem FK: catálogo fechado code-as-config, mesmo padrão do `fe_code` da mig
 * 0060 / ENSAIO_CATALOGO) e §1 (fontes normativas BD GPV).
 *
 * **Superconjunto normativo de 31 itens — decisão 2026-09-03:**
 *   - 27 itens verbatim de INSTRUCOES_ANALISE_VIABILIDADE_JAZIDAS.md §6
 *     (item "Ambiental" removido — substituído pelos 3 ambientais v103);
 *   - +3 itens ambientais do desdobramento v103 (APP · cavernas · corpos
 *     d'água) + "Limpeza e decapagem" (v103) = estrata_v103;
 *   - +1 "Estudo de mistura (solo-brita-cimento)" (v108) = estrata_v108.
 * A composição exata dos 29 itens da Planilha Mestra real (2958 linhas no
 * acervo) vive no banco da plataforma Estrata e NÃO é reproduzível das
 * fontes locais (IN lista 27; o gerador de laudos local usa matriz de 17).
 * O importador (T-121) mapeará alias do acervo → `item_key` deste
 * superconjunto e reportará drift — um superset nunca fica sem chave.
 *
 * `STATUS_EVIDENCIA` espelha o CHECK da mig 0063 (6 valores).
 *
 * Obrigatoriedade + pesos 3:2:1 (ORIENTACOES Estrata §Nota): OBRIGATORIO=3 ·
 * RECOMENDADO=2 · OPCIONAL=1. Nuance: item exigível só a partir de certa
 * etapa fica RECOMENDADO abaixo dela (a IN não diz que é dispensável).
 */

// ----------------------------------------------------------------------------
// Tipos
// ----------------------------------------------------------------------------

/** Etapa de investigação de jazidas (pesquisa→preliminar→qualificação→guarda). */
export type EtapaInvestigacao = 1 | 2 | 3 | 4;

/** Origem do depósito: jazida própria ou área de empréstimo (IN §6 Anexos 2A/2B). */
export type OrigemJazida = "jazida" | "emprestimo";

/** Destino do material que condiciona itens da matriz (IN §6 colunas "Misturas"/"Pavimentação"). */
export type UsoPretendido = "misturas" | "pavimentacao";

/** Grupos da matriz (alinhados à taxonomia v103 do Estrata). */
export type GrupoEvidencia =
  | "identificacao"
  | "documentacao"
  | "sondagem"
  | "geotecnia"
  | "pavimentacao"
  | "volume"
  | "restricoes";

/** De onde o item entrou no superconjunto (rastreabilidade da decisão 31 vs 29). */
export type ProvenienciaItem = "in_secao_6" | "estrata_v103" | "estrata_v108";

/**
 * Quando o item é exigível. Espelha a coluna "Obrigatório" da IN §6:
 * "Sim" → sempre · "Etapa N" → a partir da etapa N · "Jazida"/"Empréstimo" →
 * origem · "Misturas"/"Pavimentação" → uso pretendido.
 */
export type Aplicabilidade =
  | { readonly kind: "sempre" }
  | { readonly kind: "etapas"; readonly etapas: readonly EtapaInvestigacao[] }
  | { readonly kind: "origem"; readonly origem: OrigemJazida }
  | { readonly kind: "uso"; readonly uso: UsoPretendido };

/** Nível de exigibilidade resolvido para um contexto. NAO_APLICAVEL não pontua. */
export type Obrigatoriedade = "OBRIGATORIO" | "RECOMENDADO" | "OPCIONAL" | "NAO_APLICAVEL";

/** Contexto necessário para resolver a obrigatoriedade de um item. */
export interface ContextoAplicabilidade {
  readonly etapaAtual: EtapaInvestigacao;
  readonly origem: OrigemJazida;
  /** Ausente = destino ainda não declarado: itens por uso ficam RECOMENDADO. */
  readonly usosPretendidos?: readonly UsoPretendido[];
}

/** Entry da matriz — um item de evidência por jazida (`jazida_evidencia.item_key`). */
export interface ItemMatriz {
  readonly item_key: JazidaItemKey;
  readonly label: string;
  readonly grupo: GrupoEvidencia;
  /** Onde a evidência costuma estar (coluna "Fonte esperada" da IN §6). */
  readonly fonteEsperada: string;
  readonly aplicabilidade: Aplicabilidade;
  readonly proveniencia: ProvenienciaItem;
}

// ----------------------------------------------------------------------------
// Chaves (31) — união manual; a matriz abaixo é validada contra ela em teste
// ----------------------------------------------------------------------------

export type JazidaItemKey =
  // --- IN §6 (1-24, 26-27 na ordem do doc; "Ambiental" (25) desdobrado abaixo)
  | "codigo_da_jazida"
  | "etapa_analisada"
  | "status_documental"
  | "relatorio_tecnico"
  | "anexo_1"
  | "anexo_2a"
  | "anexo_2b"
  | "anexo_2c"
  | "anexo_3"
  | "anexo_5"
  | "kmz"
  | "topografia"
  | "boletins_sondagem"
  | "coordenadas"
  | "cotas"
  | "pocos"
  | "horizontes_camadas"
  | "ensaios_caracterizacao"
  | "isc_cbr"
  | "proctor_intermediario"
  | "proctor_modificado"
  | "hrb"
  | "mct"
  | "volumes"
  | "amostras_lacres"
  | "conclusao_original"
  // --- Estrata v103 (substitui "Ambiental" do IN §6 + acréscimos)
  | "ambiental_app"
  | "ambiental_cavernas"
  | "ambiental_corpos_agua"
  | "limpeza_decapagem"
  // --- Estrata v108
  | "estudo_mistura";

// ----------------------------------------------------------------------------
// Matriz (ORDEM IMPORTA: preserva a ordem da IN §6; v103/v108 ao final)
// ----------------------------------------------------------------------------

export const MATRIZ_EVIDENCIAS: readonly ItemMatriz[] = [
  {
    item_key: "codigo_da_jazida",
    label: "Código da jazida",
    grupo: "identificacao",
    fonteEsperada: "Pasta, relatório, anexos, mapas",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "etapa_analisada",
    label: "Etapa analisada",
    grupo: "identificacao",
    fonteEsperada: "Pasta e relatório",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "status_documental",
    label: "Status documental",
    grupo: "identificacao",
    fonteEsperada: "Pasta e nome dos arquivos",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "relatorio_tecnico",
    label: "Relatório técnico",
    grupo: "documentacao",
    fonteEsperada: "CT_ESTUDO ou equivalente",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "anexo_1",
    label: "Anexo 1",
    grupo: "documentacao",
    fonteEsperada: "Planilha de anexos",
    aplicabilidade: { kind: "etapas", etapas: [1] },
    proveniencia: "in_secao_6",
  },
  // Anexo 2A = jazida própria · 2B = área de empréstimo (mútua exclusão por
  // origem). Hoje o schema do cadastro não tem origem EMPRESTIMO — 2B resolve
  // NAO_APLICAVEL para todas as jazidas até isso existir (ORIENTACOES §escopo).
  {
    item_key: "anexo_2a",
    label: "Anexo 2A",
    grupo: "documentacao",
    fonteEsperada: "Planilha de anexos",
    aplicabilidade: { kind: "origem", origem: "jazida" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "anexo_2b",
    label: "Anexo 2B",
    grupo: "documentacao",
    fonteEsperada: "Planilha de anexos",
    aplicabilidade: { kind: "origem", origem: "emprestimo" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "anexo_2c",
    label: "Anexo 2C",
    grupo: "documentacao",
    fonteEsperada: "Planilha de anexos",
    aplicabilidade: { kind: "uso", uso: "misturas" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "anexo_3",
    label: "Anexo 3",
    grupo: "documentacao",
    fonteEsperada: "Planilha de anexos",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "anexo_5",
    label: "Anexo 5",
    grupo: "documentacao",
    fonteEsperada: "Planilha de anexos",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "kmz",
    label: "KMZ",
    grupo: "identificacao",
    fonteEsperada: "Arquivo .kmz",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "topografia",
    label: "Topografia",
    grupo: "sondagem",
    fonteEsperada: "ECA, A1, .dwg, .pdf, zip topográfico",
    aplicabilidade: { kind: "etapas", etapas: [3] },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "boletins_sondagem",
    label: "Boletins de sondagem",
    grupo: "sondagem",
    fonteEsperada: "PDF, planilha ou relatório",
    aplicabilidade: { kind: "etapas", etapas: [2, 3] },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "coordenadas",
    label: "Coordenadas",
    grupo: "identificacao",
    fonteEsperada: "Anexos, topografia, KMZ",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "cotas",
    label: "Cotas",
    grupo: "sondagem",
    fonteEsperada: "Anexos ou topografia",
    aplicabilidade: { kind: "etapas", etapas: [3] },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "pocos",
    label: "Poços",
    grupo: "sondagem",
    fonteEsperada: "Anexo 2A/2B, boletins, relatório",
    aplicabilidade: { kind: "etapas", etapas: [2, 3] },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "horizontes_camadas",
    label: "Horizontes/camadas",
    grupo: "geotecnia",
    fonteEsperada: "Anexo 2A/2B, boletins",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "ensaios_caracterizacao",
    label: "Ensaios de caracterização",
    grupo: "geotecnia",
    fonteEsperada: "Anexo 2A/2B, relatório",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "isc_cbr",
    label: "ISC/CBR",
    grupo: "geotecnia",
    fonteEsperada: "Anexo 2A/2B, mapas CBR",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "proctor_intermediario",
    label: "Proctor Intermediário",
    grupo: "pavimentacao",
    fonteEsperada: "Anexo 2A/2B",
    aplicabilidade: { kind: "uso", uso: "pavimentacao" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "proctor_modificado",
    label: "Proctor Modificado",
    grupo: "pavimentacao",
    fonteEsperada: "Anexo 2A/2B",
    aplicabilidade: { kind: "uso", uso: "pavimentacao" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "hrb",
    label: "HRB",
    grupo: "pavimentacao",
    fonteEsperada: "Anexo 2A/relatório",
    aplicabilidade: { kind: "etapas", etapas: [3] },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "mct",
    label: "MCT",
    grupo: "pavimentacao",
    fonteEsperada: "Anexo 2A/relatório",
    aplicabilidade: { kind: "etapas", etapas: [3] },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "volumes",
    label: "Volumes",
    grupo: "volume",
    fonteEsperada: "Anexo 3, relatório, topografia",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "amostras_lacres",
    label: "Amostras e lacres",
    grupo: "geotecnia",
    fonteEsperada: "Relatório, fotos, anexos",
    aplicabilidade: { kind: "etapas", etapas: [2, 4] },
    proveniencia: "in_secao_6",
  },
  {
    item_key: "conclusao_original",
    label: "Conclusão original",
    grupo: "documentacao",
    fonteEsperada: "Relatório técnico",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "in_secao_6",
  },
  // v103 desdobrou o item "Ambiental" (IN §6 item 25: "Relatório, ficha de
  // campo", sempre) em 3 itens específicos — proveniencia estrata_v103.
  {
    item_key: "ambiental_app",
    label: "Ambiental — APP",
    grupo: "restricoes",
    fonteEsperada: "Relatório, ficha de campo",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "estrata_v103",
  },
  {
    item_key: "ambiental_cavernas",
    label: "Ambiental — Cavernas",
    grupo: "restricoes",
    fonteEsperada: "Relatório, ficha de campo",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "estrata_v103",
  },
  {
    item_key: "ambiental_corpos_agua",
    label: "Ambiental — Corpos d'água",
    grupo: "restricoes",
    fonteEsperada: "Relatório, ficha de campo",
    aplicabilidade: { kind: "sempre" },
    proveniencia: "estrata_v103",
  },
  // v103 acrescentou (grupo VOLUME); exigível a partir da Etapa 3, onde a IN
  // o lista no checklist ("Limpeza e decapagem quantificadas" — §5.3).
  {
    item_key: "limpeza_decapagem",
    label: "Limpeza e decapagem",
    grupo: "volume",
    fonteEsperada: "Anexo 3, relatório",
    aplicabilidade: { kind: "etapas", etapas: [3] },
    proveniencia: "estrata_v103",
  },
  // v108. Nota do acervo: 46 jazidas CBR≥20 = NAO_APLICAVEL (solo basta só),
  // 56 = NAO_AVALIADO — essa decisão lê RESULTADO de ensaio e é do motor
  // T-120, não da aplicabilidade estrutural (uso=misturas) daqui.
  {
    item_key: "estudo_mistura",
    label: "Estudo de mistura (solo-brita-cimento)",
    grupo: "pavimentacao",
    fonteEsperada: "Relatório de dosagem",
    aplicabilidade: { kind: "uso", uso: "misturas" },
    proveniencia: "estrata_v108",
  },
];

// ----------------------------------------------------------------------------
// Status documental da evidência (espelha CHECK `jazida_evidencia.status`
// mig 0063 — manter os dois sincronizados)
// ----------------------------------------------------------------------------

export type StatusEvidencia =
  | "ok"
  | "parcial"
  | "ausente"
  | "conflitante"
  | "nao_aplicavel"
  | "nao_avaliado";

export const STATUS_EVIDENCIA: readonly StatusEvidencia[] = [
  "ok",
  "parcial",
  "ausente",
  "conflitante",
  "nao_aplicavel",
  "nao_avaliado",
];

export const STATUS_EVIDENCIA_LABEL: Record<StatusEvidencia, string> = {
  ok: "OK",
  parcial: "Parcial",
  ausente: "Ausente",
  conflitante: "Conflitante",
  nao_aplicavel: "Não aplicável",
  // Silêncio documental ≠ ausente — nunca presumir ausência (mig 0063 §2).
  nao_avaliado: "Não avaliado",
};

// ----------------------------------------------------------------------------
// Rótulos
// ----------------------------------------------------------------------------

export const GRUPO_LABEL: Record<GrupoEvidencia, string> = {
  identificacao: "Identificação",
  documentacao: "Documentação",
  sondagem: "Sondagem",
  geotecnia: "Geotecnia",
  pavimentacao: "Pavimentação",
  volume: "Volume",
  restricoes: "Restrições",
};

export const PROVENIENCIA_LABEL: Record<ProvenienciaItem, string> = {
  in_secao_6: "IN §6 (2026)",
  estrata_v103: "Estrata v103",
  estrata_v108: "Estrata v108",
};

// ----------------------------------------------------------------------------
// Pesos 3:2:1 (ORIENTACOES Estrata — OBRIGATORIO/RECOMENDADO/OPCIONAL)
// ----------------------------------------------------------------------------

export type ObrigatoriedadePonderavel = Exclude<Obrigatoriedade, "NAO_APLICAVEL">;

export const PESO_OBRIGATORIEDADE: Record<ObrigatoriedadePonderavel, number> = {
  OBRIGATORIO: 3,
  RECOMENDADO: 2,
  // Nenhum item da IN nasce OPCIONAL — peso documentado para completude do
  // esquema 3:2:1 (ORIENTACOES) e uso futuro pelo motor T-120.
  OPCIONAL: 1,
};

// ----------------------------------------------------------------------------
// Resolver de obrigatoriedade
// ----------------------------------------------------------------------------

/**
 * Resolve a exigibilidade de um item no contexto da jazida:
 * - `origem` incompatível → NAO_APLICAVEL (sai do numerador e do denominador);
 * - `etapas`: exigível (OBRIGATORIO) a partir da menor etapa listada; antes
 *   dela → RECOMENDADO (a IN não dispensa, apenas não exige ainda);
 * - `uso`: OBRIGATORIO quando o destino pretendido casa; sem destino
 *   declarado → RECOMENDADO;
 * - `sempre` → OBRIGATORIO.
 */
export function resolverObrigatoriedade(
  item: ItemMatriz,
  ctx: ContextoAplicabilidade,
): Obrigatoriedade {
  const ap = item.aplicabilidade;
  switch (ap.kind) {
    case "origem":
      return ap.origem === ctx.origem ? "OBRIGATORIO" : "NAO_APLICAVEL";
    case "etapas": {
      const etapaMinima = Math.min(...ap.etapas);
      return ctx.etapaAtual >= etapaMinima ? "OBRIGATORIO" : "RECOMENDADO";
    }
    case "uso": {
      const usos = ctx.usosPretendidos ?? [];
      return usos.includes(ap.uso) ? "OBRIGATORIO" : "RECOMENDADO";
    }
    case "sempre":
      return "OBRIGATORIO";
  }
}

// ----------------------------------------------------------------------------
// Lookups
// ----------------------------------------------------------------------------

export function getItem(key: JazidaItemKey): ItemMatriz | undefined {
  return MATRIZ_EVIDENCIAS.find((i) => i.item_key === key);
}

/** Validação de chave para o importador T-121 (`item_key` não tem FK no DB). */
export function isItemKey(key: string): key is JazidaItemKey {
  return MATRIZ_EVIDENCIAS.some((i) => i.item_key === key);
}
