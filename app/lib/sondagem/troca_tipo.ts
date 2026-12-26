import { abasPorTipo, type TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import { TIPO_ROTULO } from "./status";

/**
 * Troca de tipo × listas filhas (R17): as abas SPT, NA e Manobras dependem do
 * tipo (`abasPorTipo`). Trocar para um tipo sem a aba deixaria linhas gravadas
 * órfãs no detalhe, então a troca é recusada enquanto elas existirem. Puro:
 * serve ao servidor (autoridade) e ao formulário (aviso antecipado).
 */

export type FilhaDoTipo = "spt" | "na" | "manobras" | "dcp";
const FILHAS: FilhaDoTipo[] = ["spt", "na", "manobras", "dcp"];

const ROTULO: Record<FilhaDoTipo, (n: number) => string> = {
  spt: (n) => (n === 1 ? "1 cravação SPT gravada" : `${n} cravações SPT gravadas`),
  na: (n) => (n === 1 ? "1 leitura de nível d'água gravada" : `${n} leituras de nível d'água gravadas`),
  manobras: (n) => (n === 1 ? "1 manobra gravada" : `${n} manobras gravadas`),
  dcp: (n) => (n === 1 ? "1 leitura de DCP gravada" : `${n} leituras de DCP gravadas`),
};

/** Listas filhas que o tipo novo não tem. */
export function filhasQueSomem(novo: TipoSondagem): FilhaDoTipo[] {
  const abas = abasPorTipo(novo);
  return FILHAS.filter((f) => !abas.includes(f));
}

/** Mensagem pt-BR, ou null quando nenhuma lista com linhas some. */
export function mensagemTrocaDeTipo(novo: TipoSondagem, gravadas: Partial<Record<FilhaDoTipo, number>>): string | null {
  const itens = filhasQueSomem(novo)
    .filter((f) => (gravadas[f] ?? 0) > 0)
    .map((f) => ROTULO[f](gravadas[f]!));
  if (itens.length === 0) return null;
  const total = filhasQueSomem(novo).reduce((s, f) => s + (gravadas[f] ?? 0), 0);
  const lista = itens.length > 1 ? `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}` : itens[0];
  return `Este furo tem ${lista}. Apague-${total === 1 ? "a" : "as"} antes de mudar o tipo para ${TIPO_ROTULO[novo]}.`;
}

/**
 * Janela de pavimento e testemunho (migrations 0224/0225): dados que só fazem sentido no tipo de origem.
 * Mudar o tipo com eles gravados deixaria dado órfão (e o banco recusa janela fora de `pavimento`), então
 * a troca é barrada até apagá-los. Puro, como `mensagemTrocaDeTipo`.
 */
export interface DadosInvestigacao {
  /** Comprimento, largura ou defeitos da janela gravados (só valem em `pavimento`). */
  janela: boolean;
  /** Existe linha em `testemunho_dado` (produção, extração ou tapamento; só vale em `testemunho`). */
  testemunho: boolean;
  /** Alguma camada com material por código, tipo, estado ou marca visual. */
  camadas: boolean;
  /** Via, tipo de pista, faixa ou sentido gravados (valem em `pavimento` e `testemunho`). */
  local: boolean;
}

const PAR_PAVIMENTO = ["pavimento", "testemunho"];

export function mensagemTrocaInvestigacao(
  atual: TipoSondagem,
  novo: TipoSondagem,
  d: DadosInvestigacao
): string | null {
  if (atual === novo) return null;
  // O banco dá código próprio (CPA-…) a todo testemunho: a troca mudaria em silêncio o código do furo.
  if (novo === "testemunho") return "Esta sondagem não pode virar testemunho: o código dela mudaria. Cadastre um testemunho novo.";
  const itens: string[] = [];
  if (atual === "pavimento" && d.janela) itens.push("dados da janela de pavimento (dimensões ou defeitos)");
  if (atual === "testemunho" && d.testemunho) itens.push("dados da extração do testemunho (produção, extração ou tapamento)");
  const saiDoPar = PAR_PAVIMENTO.includes(atual) && !PAR_PAVIMENTO.includes(novo);
  if (saiDoPar && d.camadas) itens.push("material ou estado de pavimento nas camadas");
  if (saiDoPar && d.local) itens.push("local de pavimento (via, faixa ou sentido)");
  if (itens.length === 0) return null;
  const lista = itens.length > 1 ? `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}` : itens[0];
  return `Este furo tem ${lista}. Apague-os antes de mudar o tipo para ${TIPO_ROTULO[novo]}.`;
}
