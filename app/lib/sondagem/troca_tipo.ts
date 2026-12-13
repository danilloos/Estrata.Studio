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
