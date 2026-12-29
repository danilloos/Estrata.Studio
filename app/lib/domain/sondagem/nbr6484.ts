/** Enumerações da NBR 6484:2020 usadas no boletim — SPECS §Sondagens §3. */
/** `dcp` = penetrômetro dinâmico de cone (DCP/PDL), acervo DNIT e RFP 26-22 (T-195). */
export const TIPOS_SONDAGEM = ["spt", "trado", "poco_inspecao", "pavimento", "testemunho", "rotativa", "mista", "dcp"] as const;
export type TipoSondagem = (typeof TIPOS_SONDAGEM)[number];
export const CRITERIOS_PARALISACAO = [
  { valor: "profundidade_programada", rotulo: "Profundidade programada atingida" },
  { valor: "nspt_limite", rotulo: "Limite de N-SPT (NBR 6484)" },
  { valor: "impenetravel_lavagem", rotulo: "Impenetrável à lavagem" },
  { valor: "impenetravel_trado", rotulo: "Impenetrável ao trado" },
  { valor: "matacao", rotulo: "Matacão" },
  { valor: "rocha", rotulo: "Topo rochoso" },
  { valor: "sem_condicao", rotulo: "Sem condição de prosseguir" },
  { valor: "outro", rotulo: "Outro (descrever)" },
] as const;

// Estados de consistência (argilas e siltes argilosos) e compacidade (areias e siltes arenosos) por N-SPT.
// ABNT NBR 6484:2020, Anexo A (informativo). A tabela usa o N-SPT medido, sem correção de energia.
// Conferida em três fontes secundárias que transcrevem a edição 2020; falta conferir no texto oficial da norma.
// A edição 2001 chamava de "dura" tudo acima de 19; a 2020 separa "muito rija" (20 a 30) de "dura" (> 30).
// Lista única: o zod, a planilha-modelo e o select do formulário leem daqui; o CHECK do banco é conferido no teste.
// `nsptMax` é o maior N-SPT da classe, em ordem crescente dentro de cada solo.
export const CONSISTENCIAS = [
  { valor: "muito_mole", rotulo: "Muito mole", solo: "argila", nsptMax: 2 },
  { valor: "mole", rotulo: "Mole", solo: "argila", nsptMax: 5 },
  { valor: "media", rotulo: "Média", solo: "argila", nsptMax: 10 },
  { valor: "rija", rotulo: "Rija", solo: "argila", nsptMax: 19 },
  { valor: "muito_rija", rotulo: "Muito rija", solo: "argila", nsptMax: 30 },
  { valor: "dura", rotulo: "Dura", solo: "argila", nsptMax: Infinity },
  { valor: "fofa", rotulo: "Fofa", solo: "areia", nsptMax: 4 },
  { valor: "pouco_compacta", rotulo: "Pouco compacta", solo: "areia", nsptMax: 8 },
  { valor: "medianamente_compacta", rotulo: "Med. compacta", solo: "areia", nsptMax: 18 },
  { valor: "compacta", rotulo: "Compacta", solo: "areia", nsptMax: 40 },
  { valor: "muito_compacta", rotulo: "Muito compacta", solo: "areia", nsptMax: Infinity },
] as const;

type Aba = "localizacao" | "execucao" | "camadas" | "spt" | "na" | "manobras" | "dcp" | "janela" | "anexos";
const ABAS: Record<TipoSondagem, Aba[]> = {
  spt: ["localizacao", "execucao", "camadas", "spt", "na", "anexos"],
  trado: ["localizacao", "execucao", "camadas", "na", "anexos"],
  poco_inspecao: ["localizacao", "execucao", "camadas", "na", "anexos"],
  pavimento: ["localizacao", "execucao", "camadas", "janela", "anexos"],
  testemunho: ["localizacao", "execucao", "camadas", "anexos"],
  rotativa: ["localizacao", "execucao", "camadas", "manobras", "na", "anexos"],
  mista: ["localizacao", "execucao", "camadas", "spt", "manobras", "na", "anexos"],
  dcp: ["localizacao", "execucao", "camadas", "dcp", "anexos"],
};
export function abasPorTipo(tipo: TipoSondagem): Aba[] { return ABAS[tipo]; }
