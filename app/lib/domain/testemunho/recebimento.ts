/**
 * Recebimento de testemunhos no laboratório (migration 0245): regras puras, sem banco e sem tela.
 *
 * A peça conferida é o testemunho inteiro, com todas as camadas. A lista de situações é a do banco (paridade em
 * `lib/__tests__/testemunho_recebimento_paridade_sql.test.ts`).
 */

export const SITUACOES_PECA = ["integra", "trincada", "quebrada", "desagregada", "nao_chegou"] as const;
export type SituacaoPeca = (typeof SITUACOES_PECA)[number];

export const SITUACAO_PECA_ROTULO: Record<SituacaoPeca, string> = {
  integra: "Íntegra",
  trincada: "Trincada",
  quebrada: "Quebrada",
  desagregada: "Desagregada",
  nao_chegou: "Não chegou",
};

/** Peça que chegou danificada: a foto é obrigatória. */
export function exigeFoto(s: SituacaoPeca): boolean {
  return s !== "integra" && s !== "nao_chegou";
}

/** A peça chegou e foi conferida. A que não chegou ainda pode ser recebida. */
export function foiConferida(s: SituacaoPeca | undefined): boolean {
  return s !== undefined && s !== "nao_chegou";
}

export interface ContagemRecebimento {
  total: number;
  conferidos: number;
  naoChegaram: number;
}

/** Uma situação por testemunho do envio; `undefined` = ainda sem registro. */
export function contagemDoRecebimento(situacoes: readonly (SituacaoPeca | undefined)[]): ContagemRecebimento {
  return {
    total: situacoes.length,
    conferidos: situacoes.filter(foiConferida).length,
    naoChegaram: situacoes.filter((s) => s === "nao_chegou").length,
  };
}

export type SituacaoDoEnvio = "cancelado" | "despachado" | "em_recebimento" | "recebido" | "recebido_com_falta" | "nao_chegou";

export function situacaoDoEnvio(cancelado: boolean, c: ContagemRecebimento): SituacaoDoEnvio {
  if (cancelado) return "cancelado";
  const marcados = c.conferidos + c.naoChegaram;
  if (marcados === 0) return "despachado";
  if (marcados < c.total) return "em_recebimento";
  if (c.naoChegaram === 0) return "recebido";
  return c.conferidos === 0 ? "nao_chegou" : "recebido_com_falta";
}

/**
 * O QR da etiqueta traz o código do testemunho ou, na etiqueta impressa em campo sem sinal, o código do celular. Só vale o código
 * inteiro de uma peça deste envio. O definitivo vence: um provisório digitado igual a ele não desvia a leitura.
 */
export function pecaDoQr<T extends { codigo: string; codigoProvisorio: string | null }>(texto: string, pecas: readonly T[]): T | null {
  const lido = texto.trim().toUpperCase();
  return pecas.find((p) => p.codigo.toUpperCase() === lido) ?? pecas.find((p) => p.codigoProvisorio?.toUpperCase() === lido) ?? null;
}
