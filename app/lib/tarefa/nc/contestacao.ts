/**
 * Contestação e pedido de reabertura de NC (0242, decisão do dono): puro, sem `server-only`, para a tela e as
 * actions usarem as mesmas regras. Quem só acompanha a obra (papel leitor) contesta por escrito; o gestor da obra
 * ou o administrador responde. Nada disso muda a etapa da NC. A regra de verdade mora no banco.
 */
import { mensagemErroBanco, type ErroBancoEntrada } from "@/lib/db/erro";
import { ETAPAS_NC_ATIVAS, ETAPA_NC_LABEL, type EtapaNc } from "./status";

export type DecisaoContestacaoNc = "pendente" | "aceita" | "recusada";

export interface ContestacaoNc {
  id: string;
  tarefa_id: string;
  etapa_no_pedido: EtapaNc;
  texto: string;
  feito_por: string | null;
  feito_por_nome: string | null;
  feito_em: string;
  /** Último dia para responder (AAAA-MM-DD), gravado pelo banco com o prazo do cliente. */
  prazo: string;
  decisao: DecisaoContestacaoNc;
  respondido_por_nome: string | null;
  respondido_em: string | null;
  resposta: string | null;
  nc_nova_id: string | null;
  nc_nova_numero: string | null;
}

/** Uma linha da função `nc_linha_do_tempo`. Em `abertura`, `nc_id` é a NC anterior; em `nc_nova`, a seguinte. */
export interface EventoNc {
  ordem: number;
  evento: "abertura" | "etapa" | "nc_nova";
  quando: string;
  quem_nome: string | null;
  de_etapa: EtapaNc | null;
  para_etapa: EtapaNc | null;
  motivo: string | null;
  nc_id: string | null;
  nc_numero: string | null;
}

export type LinhaDoTempoResultado = { ok: true; itens: EventoNc[] } | { ok: false };

/** NC encerrada ou cancelada não muda mais. */
export function ncTerminada(etapa: EtapaNc): boolean {
  return etapa === "encerrada" || etapa === "cancelada";
}

export function rotuloContestacao(etapa: EtapaNc): string {
  return ncTerminada(etapa) ? "Pedido de reabertura" : "Contestação";
}

export function respostaVencida(c: Pick<ContestacaoNc, "decisao" | "prazo">, hoje: string): boolean {
  return c.decisao === "pendente" && c.prazo < hoje;
}

/** Aviso do cartão: o pedido sem resposta de prazo mais curto. */
export function avisoContestacao(itens: ContestacaoNc[], hoje: string): { texto: string; vencida: boolean } | null {
  const [primeiro] = itens.filter((c) => c.decisao === "pendente").sort((a, b) => a.prazo.localeCompare(b.prazo));
  if (!primeiro) return null;
  const vencida = respostaVencida(primeiro, hoje);
  return { texto: `${rotuloContestacao(primeiro.etapa_no_pedido)} ${vencida ? "com resposta vencida" : "sem resposta"}`, vencida };
}

export function descreverEventoNc(e: EventoNc): string {
  if (e.evento === "abertura") return "Aberta";
  if (e.evento === "nc_nova") return "Outra NC foi aberta depois desta";
  if (e.para_etapa === "encerrada") return "Encerrada";
  if (e.para_etapa === "cancelada") return "Cancelada";
  if (!e.para_etapa) return "Mudou de etapa";
  const voltou = e.de_etapa !== null && ETAPAS_NC_ATIVAS.indexOf(e.para_etapa) < ETAPAS_NC_ATIVAS.indexOf(e.de_etapa);
  return `${voltou ? "Voltou" : "Avançou"} para ${ETAPA_NC_LABEL[e.para_etapa]}`;
}

export const SEM_PERMISSAO_CONTESTACAO_NC = {
  contestar: "Só quem acompanha a obra sem lançar dados nela contesta uma NC ou pede a reabertura.",
  responder: "Só o gestor da obra ou o administrador respondem, e nunca a própria contestação.",
} as const;

/** Texto do Postgres nunca vai à tela. A frase das funções do banco é nossa e passa. */
const TEXTO_DO_POSTGRES = /violates|new row for relation|constraint/i;

export function mensagemErroContestacaoNc(
  err: ErroBancoEntrada | null | undefined,
  fallback: string,
  comando: keyof typeof SEM_PERMISSAO_CONTESTACAO_NC
): string {
  return mensagemErroBanco(err, {
    rls: SEM_PERMISSAO_CONTESTACAO_NC[comando],
    duplicado: "Você já tem um pedido sem resposta nesta NC.",
    checagem:
      err?.message && !TEXTO_DO_POSTGRES.test(err.message)
        ? err.message
        : "O banco não aceitou o texto. Revise (até 2000 caracteres) e tente de novo.",
    funcao_inexistente: "O banco ainda não recebeu a atualização da contestação de NC. Avise o administrador da plataforma.",
    padrao: fallback,
  });
}
