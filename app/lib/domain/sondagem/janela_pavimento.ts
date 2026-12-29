/**
 * Janela de pavimento e testemunho: listas de valores e regras puras (sem SQL, sem tela).
 *
 * Cada lista tem restrição CHECK espelhada nas migrations 0224/0225; o teste
 * `lib/__tests__/janela_pavimento_paridade_sql.test.ts` compara as duas.
 * `lib/domain` é cálculo puro (SEC-5 item 1): este arquivo não importa outro módulo de `lib/`.
 */

/** Função da camada no pavimento (mesma lista da restrição da camada, desde a migration 0001). */
export const FUNCOES_PAVIMENTO = ["revestimento", "base", "sub_base", "reforco", "subleito"] as const;
export type FuncaoPavimento = (typeof FUNCOES_PAVIMENTO)[number];

export const FUNCAO_PAVIMENTO_ROTULO: Record<string, string> = {
  revestimento: "Revestimento",
  base: "Base",
  sub_base: "Sub-base",
  reforco: "Reforço",
  subleito: "Subleito",
} satisfies Record<FuncaoPavimento, string>;

/** Espessura total do pavimento = revestimento + base + sub-base + reforço (subleito fora). */
export const FUNCOES_NA_ESPESSURA: readonly FuncaoPavimento[] = ["revestimento", "base", "sub_base", "reforco"];

/** Sentido da via: só crescente e decrescente (o texto "ambos" do trecho não vale para um ponto). */
export const SENTIDOS_PAV = ["crescente", "decrescente"] as const;
export type SentidoPav = (typeof SENTIDOS_PAV)[number];

// ---------------------------------------------------------------------------------------------
// Defeitos de superfície (uma lista só, junto com a patologia)
// ---------------------------------------------------------------------------------------------

export type GrupoDefeito = "fendas" | "outros";

export interface DefeitoSuperficie {
  codigo: string;
  nome: string;
  grupo: GrupoDefeito;
}

/**
 * lista a conferir contra o PDF da norma antes de publicar.
 * Fonte: DNIT 005/2003-TER, Anexo A (quadro resumo) e item 3. Os nomes vêm das células do quadro e das
 * cláusulas 3.1.2.x; a norma não expande as siglas por extenso.
 */
export const DEFEITOS_SUPERFICIE: readonly DefeitoSuperficie[] = [
  { codigo: "FI", nome: "Fissuras", grupo: "fendas" },
  { codigo: "TTC", nome: "Trincas isoladas transversais curtas", grupo: "fendas" },
  { codigo: "TTL", nome: "Trincas isoladas transversais longas", grupo: "fendas" },
  { codigo: "TLC", nome: "Trincas isoladas longitudinais curtas", grupo: "fendas" },
  { codigo: "TLL", nome: "Trincas isoladas longitudinais longas", grupo: "fendas" },
  { codigo: "J", nome: "Trincas interligadas tipo jacaré, sem erosão acentuada nas bordas", grupo: "fendas" },
  { codigo: "JE", nome: "Trincas interligadas tipo jacaré, com erosão acentuada nas bordas", grupo: "fendas" },
  { codigo: "TRR", nome: "Trincas devidas à retração térmica ou dissecação", grupo: "fendas" },
  { codigo: "TB", nome: "Trincas interligadas tipo bloco, sem erosão acentuada nas bordas", grupo: "fendas" },
  { codigo: "TBE", nome: "Trincas interligadas tipo bloco, com erosão acentuada nas bordas", grupo: "fendas" },
  { codigo: "ALP", nome: "Afundamento plástico local", grupo: "outros" },
  { codigo: "ATP", nome: "Afundamento plástico da trilha", grupo: "outros" },
  { codigo: "ALC", nome: "Afundamento de consolidação local", grupo: "outros" },
  { codigo: "ATC", nome: "Afundamento de consolidação da trilha", grupo: "outros" },
  { codigo: "O", nome: "Ondulação ou corrugação", grupo: "outros" },
  { codigo: "E", nome: "Escorregamento", grupo: "outros" },
  { codigo: "EX", nome: "Exsudação", grupo: "outros" },
  { codigo: "D", nome: "Desgaste", grupo: "outros" },
  { codigo: "P", nome: "Panelas ou buracos", grupo: "outros" },
  { codigo: "RS", nome: "Remendo superficial", grupo: "outros" },
  { codigo: "RP", nome: "Remendo profundo", grupo: "outros" },
];

/** Marca exclusiva: o técnico olhou a janela e não achou defeito. Não combina com nenhum código. */
export const SEM_DEFEITO = "sem_defeito";

export const DEFEITOS_CODIGOS: readonly string[] = [...DEFEITOS_SUPERFICIE.map((d) => d.codigo), SEM_DEFEITO];

/** Nome para exibição de um código da lista (null se desconhecido). */
export function nomeDoDefeito(codigo: string): string | null {
  if (codigo === SEM_DEFEITO) return "Sem defeito";
  return DEFEITOS_SUPERFICIE.find((d) => d.codigo === codigo)?.nome ?? null;
}

/** Erro da lista de defeitos de uma janela, ou null se está válida. */
export function erroDefeitos(defeitos: readonly string[]): string | null {
  if (new Set(defeitos).size !== defeitos.length) return "Defeito repetido na lista.";
  for (const d of defeitos) if (!DEFEITOS_CODIGOS.includes(d)) return `Defeito desconhecido: ${d}.`;
  if (defeitos.includes(SEM_DEFEITO) && defeitos.length > 1) return "\"Sem defeito\" não combina com outro defeito.";
  return null;
}

// ---------------------------------------------------------------------------------------------
// Material e tipo da camada
// ---------------------------------------------------------------------------------------------

export const TIPOS_CAMADA = ["asfaltica", "granular", "cimentada", "solo"] as const;
export type TipoCamada = (typeof TIPOS_CAMADA)[number];

export const MATERIAL_OUTRO = "outro";

export interface MaterialPavimento {
  codigo: string;
  rotulo: string;
  /** Tipo da camada que o material define; null em "outro" (o técnico escolhe o tipo). */
  tipo: TipoCamada | null;
  /** Paralelepípedo e concreto de cimento só mostram os estados comuns. */
  soEstadosComuns?: boolean;
}

export const MATERIAIS_PAVIMENTO: readonly MaterialPavimento[] = [
  { codigo: "concreto_asfaltico", rotulo: "Concreto asfáltico", tipo: "asfaltica" },
  { codigo: "tratamento_superficial", rotulo: "Tratamento superficial", tipo: "asfaltica" },
  { codigo: "brita_graduada", rotulo: "Brita graduada", tipo: "granular" },
  { codigo: "solo_cimento", rotulo: "Solo-cimento", tipo: "cimentada" },
  { codigo: "macadame", rotulo: "Macadame", tipo: "granular" },
  { codigo: "solo_estabilizado", rotulo: "Solo estabilizado", tipo: "solo" },
  { codigo: "paralelepipedo", rotulo: "Paralelepípedo", tipo: null, soEstadosComuns: true },
  { codigo: "concreto_cimento", rotulo: "Concreto de cimento", tipo: null, soEstadosComuns: true },
  { codigo: MATERIAL_OUTRO, rotulo: "Outro", tipo: null },
];

/** Nome do material para a tela: o da lista, ou o texto livre quando é Outro ou registro antigo (null se não há nenhum). */
export function rotuloMaterial(materialCod: string | null | undefined, texto: string | null | undefined): string | null {
  if (!materialCod || materialCod === MATERIAL_OUTRO) return texto?.trim() || null;
  return MATERIAIS_PAVIMENTO.find((m) => m.codigo === materialCod)?.rotulo ?? materialCod;
}

/** Tipo efetivo da camada: o do material, ou o escolhido quando o material é Outro (null se faltar). */
export function tipoDaCamada(materialCod: string | null | undefined, tipoOutro?: string | null): TipoCamada | null {
  if (!materialCod) return null;
  if (materialCod === MATERIAL_OUTRO) return (TIPOS_CAMADA as readonly string[]).includes(tipoOutro ?? "") ? (tipoOutro as TipoCamada) : null;
  return MATERIAIS_PAVIMENTO.find((m) => m.codigo === materialCod)?.tipo ?? null;
}

// ---------------------------------------------------------------------------------------------
// Estado da camada
// ---------------------------------------------------------------------------------------------

export type GrupoEstado = "comum" | "asfaltica" | "granular" | "cimentada" | "subleito";

export interface EstadoCamada {
  codigo: string;
  rotulo: string;
  grupo: GrupoEstado;
  /** Pode ser marcado a olho, com a marca "visual, a confirmar". */
  visual?: boolean;
  /** Vale também para o subleito, além do grupo próprio. */
  subleito?: boolean;
}

export const ESTADO_SEM_ALTERACAO = "sem_alteracao_visivel";
export const ESTADO_OUTRO = "outro";

export const ESTADOS_CAMADA: readonly EstadoCamada[] = [
  { codigo: ESTADO_SEM_ALTERACAO, rotulo: "Sem alteração visível", grupo: "comum" },
  { codigo: "umida_ou_saturada", rotulo: "Úmida ou saturada", grupo: "comum" },
  { codigo: "deformada", rotulo: "Deformada", grupo: "comum" },
  { codigo: "trincada_toda_espessura", rotulo: "Trincada em toda a espessura", grupo: "asfaltica" },
  { codigo: "desagregada", rotulo: "Desagregada", grupo: "asfaltica", visual: true },
  { codigo: "descolada_camada_inferior", rotulo: "Descolada da camada inferior", grupo: "asfaltica" },
  { codigo: "contaminada_por_finos", rotulo: "Contaminada por finos", grupo: "granular", visual: true },
  { codigo: "com_bombeamento", rotulo: "Com bombeamento", grupo: "granular", subleito: true },
  { codigo: "mal_compactada", rotulo: "Mal compactada", grupo: "granular", visual: true },
  { codigo: "trincada_por_retracao", rotulo: "Trincada por retração", grupo: "cimentada" },
  { codigo: "expansiva", rotulo: "Expansiva", grupo: "subleito" },
];

export const ESTADOS_CAMADA_CODIGOS: readonly string[] = [...ESTADOS_CAMADA.map((e) => e.codigo), ESTADO_OUTRO];

/** Estados que o técnico pode marcar a olho (ficam guardados em `estados_visuais`). */
export const ESTADOS_VISUAIS: readonly string[] = ESTADOS_CAMADA.filter((e) => e.visual).map((e) => e.codigo);

/**
 * Estados oferecidos para uma camada, conforme a função e o material.
 * - Subleito: comuns + expansiva + com_bombeamento.
 * - Paralelepípedo e concreto de cimento: só os comuns.
 * - Asfáltica / granular / cimentada: comuns + os do grupo.
 * - Tipo `solo` (Outro com tipo solo): comuns + expansiva + com_bombeamento (premissa: tratado como o subleito).
 * - Material ainda não escolhido: só os comuns.
 * "Outro" sempre é oferecido além destes (ver `ESTADO_OUTRO`).
 */
export function estadosDaCamada(
  funcao: string | null | undefined,
  materialCod: string | null | undefined,
  tipoOutro?: string | null,
): readonly EstadoCamada[] {
  const comuns = ESTADOS_CAMADA.filter((e) => e.grupo === "comum");
  const doSubleito = ESTADOS_CAMADA.filter((e) => e.grupo === "comum" || e.grupo === "subleito" || e.subleito);
  if (funcao === "subleito") return doSubleito;
  if (MATERIAIS_PAVIMENTO.find((m) => m.codigo === materialCod)?.soEstadosComuns) return comuns;
  const tipo = tipoDaCamada(materialCod, tipoOutro);
  if (tipo === "solo") return doSubleito;
  if (!tipo) return comuns;
  return ESTADOS_CAMADA.filter((e) => e.grupo === "comum" || e.grupo === tipo);
}

/** Estados da camada por extenso. O visto a olho pede confirmação; com ensaio concluído ligado, pede para conferir o resultado. */
export function rotuloEstados(
  c: { estados: readonly string[]; outroTexto?: string | null; visuais?: readonly string[] },
  comEnsaio: boolean,
): string[] {
  const marca = comEnsaio ? "visual, com ensaio ligado: confira o resultado" : "visual, a confirmar";
  return c.estados.map((e) => {
    const nome = e === ESTADO_OUTRO ? c.outroTexto?.trim() || "Outro" : (ESTADOS_CAMADA.find((x) => x.codigo === e)?.rotulo ?? e);
    return c.visuais?.includes(e) ? `${nome} (${marca})` : nome;
  });
}

export interface EstadoCamadaInput {
  funcao?: string | null;
  materialCod?: string | null;
  tipoOutro?: string | null;
  estados: readonly string[];
  estadoOutroTexto?: string | null;
  estadosVisuais?: readonly string[];
}

/** Erro dos estados de uma camada, ou null se válidos. */
export function erroEstadosCamada(c: EstadoCamadaInput): string | null {
  const { estados } = c;
  if (new Set(estados).size !== estados.length) return "Estado repetido na camada.";
  const permitidos = new Set([...estadosDaCamada(c.funcao, c.materialCod, c.tipoOutro).map((e) => e.codigo), ESTADO_OUTRO]);
  for (const e of estados) if (!permitidos.has(e)) return `Estado não vale para esta camada: ${e}.`;
  if (estados.includes(ESTADO_SEM_ALTERACAO) && estados.length > 1) return "\"Sem alteração visível\" não combina com outro estado.";
  const temTexto = !!c.estadoOutroTexto && c.estadoOutroTexto.trim() !== "";
  if (estados.includes(ESTADO_OUTRO) && !temTexto) return "Estado \"Outro\" pede o texto descrevendo.";
  if (!estados.includes(ESTADO_OUTRO) && temTexto) return "Texto de estado \"Outro\" sem o estado marcado.";
  for (const v of c.estadosVisuais ?? []) {
    if (!ESTADOS_VISUAIS.includes(v)) return `Estado não pode ser marcado a olho: ${v}.`;
    if (!estados.includes(v)) return `Marca visual sem o estado marcado: ${v}.`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Espessura, código e pendências
// ---------------------------------------------------------------------------------------------

export interface CamadaEspessura {
  funcao: string | null | undefined;
  espessuraCm: number | null | undefined;
}

/** Espessura total em cm: soma revestimento, base, sub-base e reforço; o subleito não entra. */
export function espessuraTotalCm(camadas: readonly CamadaEspessura[]): number {
  let total = 0;
  for (const c of camadas) {
    if (c.funcao && (FUNCOES_NA_ESPESSURA as readonly string[]).includes(c.funcao) && c.espessuraCm != null) total += c.espessuraCm;
  }
  return Math.round(total * 100) / 100;
}

/** Código de uma camada do testemunho: `CPA-0001` + `-A` (as antigas `CP-0001-A` seguem válidas). */
export function codigoCamadaTestemunho(codigo: string, sufixo: string | null | undefined): string {
  return sufixo ? `${codigo}-${sufixo}` : codigo;
}
