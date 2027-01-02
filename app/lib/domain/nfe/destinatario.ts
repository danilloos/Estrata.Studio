// Conferência do destinatário da nota contra a lista de CNPJ aceitos do cliente. Cálculo puro.
// Ordem das situações: lista vazia, sem CNPJ na nota, CNPJ fora da lista, razão social diferente, aceito.

import { semAcento } from "../format";
import type { DestinatarioLido } from "./tipos";

export interface CnpjAceito {
  cnpj: string;
  razao_social: string;
}

export const SITUACOES_DESTINATARIO = ["aceito", "nome_diferente", "fora_da_lista", "lista_vazia", "sem_cnpj"] as const;
export type SituacaoDestinatario = (typeof SITUACOES_DESTINATARIO)[number];

/** Situações em que a nota é recusada; `nome_diferente` só pede a confirmação da pessoa. */
export const DESTINATARIO_RECUSA: readonly SituacaoDestinatario[] = ["fora_da_lista", "lista_vazia", "sem_cnpj"];

export interface ConferenciaDestinatario {
  situacao: SituacaoDestinatario;
  cnpj: string | null;
  nomeNaNota: string | null;
  nomeNaLista: string | null;
}

const soDigitos = (s: string): string => s.replace(/\D/g, "");

function normalizarNome(s: string): string {
  return semAcento(s)
    .toLowerCase()
    .replace(/[.,\-/&()]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Mesma razão social, sem acento, sem diferença de caixa, sem `. , - / & ( )` e com espaços juntados. */
export function mesmaRazaoSocial(a: string, b: string): boolean {
  return normalizarNome(a) === normalizarNome(b);
}

export function conferirDestinatario(lido: DestinatarioLido, aceitos: readonly CnpjAceito[]): ConferenciaDestinatario {
  const nomeNaNota = lido.destinatario_nome?.trim() || null;
  const base = { cnpj: lido.destinatario_cnpj, nomeNaNota, nomeNaLista: null };
  if (aceitos.length === 0) return { ...base, situacao: "lista_vazia" };
  if (!lido.destinatario_cnpj) return { ...base, situacao: "sem_cnpj" };
  const cnpj = soDigitos(lido.destinatario_cnpj);
  const achado = aceitos.find((a) => soDigitos(a.cnpj) === cnpj);
  if (!achado) return { ...base, situacao: "fora_da_lista" };
  const nomeNaLista = achado.razao_social;
  if (nomeNaNota !== null && !mesmaRazaoSocial(nomeNaNota, nomeNaLista)) return { ...base, nomeNaLista, situacao: "nome_diferente" };
  return { ...base, nomeNaLista, situacao: "aceito" };
}
