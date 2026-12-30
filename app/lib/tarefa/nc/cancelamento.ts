/**
 * Pedido de cancelamento de NC (0230, decisão do dono): puro, sem `server-only`, para a tela e as actions
 * usarem as mesmas regras. Quem pode pedir ou decidir continua em `podeGerirNc` (`lib/auth.ts`); aqui só
 * entra o que depende do dado: quem pediu não confere o próprio pedido.
 */
import { mensagemErroBanco, type ErroBancoEntrada } from "@/lib/db/erro";
import type { CategoriaCancelamentoNc } from "./status";

export type DecisaoPedidoNc = "pendente" | "aceito" | "recusado" | "retirado";

export interface PedidoCancelamentoNc {
  id: string;
  tarefa_id: string;
  categoria: CategoriaCancelamentoNc;
  motivo: string;
  evidencia: string;
  nc_duplicada_id: string | null;
  /** Número da NC que esta duplica, quando a pessoa enxerga essa NC. */
  nc_duplicada_numero: string | null;
  solicitado_por: string | null;
  solicitado_por_nome: string | null;
  solicitado_em: string;
  decisao: DecisaoPedidoNc;
  decidido_por_nome: string | null;
  decidido_em: string | null;
  nota_decisao: string | null;
}

export type EstadoPedidoParaUsuario =
  | { tipo: "nenhum" }
  /** Quem pediu: só retira; `haOutroDecisor` false = ninguém mais pode conferir (a tela diz isso). */
  | { tipo: "solicitante"; haOutroDecisor: boolean }
  /** Gestor ou administrador que não pediu: confirma ou recusa. */
  | { tipo: "decisor" }
  /** Sem direito de gerir NC: só lê. */
  | { tipo: "leitor" };

export function estadoPedidoParaUsuario(
  pedido: PedidoCancelamentoNc | null,
  userId: string | null,
  podeGerir: boolean,
  outrosDecisores: number
): EstadoPedidoParaUsuario {
  if (!pedido || pedido.decisao !== "pendente") return { tipo: "nenhum" };
  if (!podeGerir) return { tipo: "leitor" };
  if (userId && pedido.solicitado_por === userId) return { tipo: "solicitante", haOutroDecisor: outrosDecisores > 0 };
  return { tipo: "decisor" };
}

/**
 * Frase para o erro das funções `nc_cancelamento_*`. Classe pelo SQLSTATE (`classificarErroBanco`), nunca pelo texto:
 * 42501 = sem direito ou quem pediu tentou conferir; 23505 = já há pedido pendente; 23514 = regra violada, e a
 * função do banco já escreve a frase em português.
 */
/** Com pedido de cancelamento esperando conferência a NC não encerra: primeiro alguém confirma ou recusa o pedido. */
export const ENCERRAR_COM_PEDIDO_NC =
  "Há um pedido de cancelamento esperando conferência. Confirme ou recuse o pedido antes de encerrar a NC.";

export type ComandoCancelamentoNc = "pedir" | "decidir" | "retirar";

const SEM_PERMISSAO_POR_COMANDO: Record<ComandoCancelamentoNc, string> = {
  pedir: "Você não tem permissão para pedir o cancelamento de NC nesta obra.",
  decidir:
    "Não foi possível decidir este pedido: ou você está sem permissão nesta obra, ou foi você quem pediu. Quem pediu o cancelamento não o confirma; outra pessoa precisa conferir.",
  retirar: "Só quem pediu o cancelamento pode retirar o pedido.",
};

/** Erro de CHECK de tabela (texto do Postgres): nunca vai à tela. A frase das funções do pedido é nossa e passa. */
const TEXTO_DO_POSTGRES = /violates check constraint|new row for relation|violates|constraint/i;
const FRASE_CHECAGEM = "O banco não aceitou os dados do pedido. Revise categoria, motivo e evidência (até 2000 caracteres cada) e tente de novo.";

export function mensagemErroCancelamentoNc(
  err: ErroBancoEntrada | null | undefined,
  fallback: string,
  comando: ComandoCancelamentoNc = "pedir"
): string {
  return mensagemErroBanco(err, {
    rls: SEM_PERMISSAO_POR_COMANDO[comando],
    duplicado: "Já existe um pedido de cancelamento esperando conferência para esta NC.",
    checagem: err?.message && !TEXTO_DO_POSTGRES.test(err.message) ? err.message : FRASE_CHECAGEM,
    funcao_inexistente: "O banco ainda não recebeu a atualização do cancelamento de NC. Avise o administrador da plataforma.",
    padrao: fallback,
  });
}
