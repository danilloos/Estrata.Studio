/**
 * Assinatura eletrônica do laudo (0259, DECISÃO-519, 520 e 522): só o laboratorista responsável, marcado no cadastro do
 * laboratório, assina, com a ficha em ensaio e antes da validação. Aqui ficam os tipos, os textos e a regra do PDF; a
 * leitura está em `assinatura_leitura.ts` e a gravação em `queries.ts` (`assinarFicha`).
 */
import { NOME_PRODUTO } from "@/lib/brand";
import { mensagemErroBanco, type ErroBancoEntrada } from "@/lib/db/erro";
import { dataHoraDaDecisao } from "./decisao";

export interface Assinatura {
  nome: string;
  funcao: string;
  laboratorio: string;
  em: string;
}

/** O que falta cadastrar para a ficha poder ser assinada. */
export type FaltaParaAssinar = "sem_laboratorio" | "sem_responsavel";

/** Retorno de `ficha_assinatura_situacao`. */
export interface SituacaoAssinatura {
  assinatura: Assinatura | null;
  /** Já houve assinatura nesta ficha e uma correção a anulou. */
  anulada: boolean;
  /** Quem está na tela é laboratorista responsável de um laboratório desta obra. */
  pode_assinar: boolean;
  falta: FaltaParaAssinar | null;
  laboratorios: { id: string; nome: string }[];
  /** Quem assina. */
  responsaveis: string[];
  /** Quem cadastra o que falta. */
  resolvem: string[];
}

/** Uma linha de `ficha_assinatura`, para o histórico da ficha. */
export interface FichaAssinaturaRow {
  id: string;
  assinado_nome: string;
  funcao: string;
  laboratorio_nome: string;
  assinado_em: string;
  anulada_em: string | null;
}

export const PDF_SEM_ASSINATURA = "O PDF só sai depois da assinatura do laboratorista responsável.";
export const SEM_LEITURA_ASSINATURA = "Não foi possível ler a assinatura desta ficha. Atualize a página.";
export const MSG_MUDOU_DEPOIS_DE_ASSINADA =
  "O resultado da ficha mudou depois da assinatura, e a assinatura foi anulada. Peça ao laboratorista responsável que assine de novo.";

const SITUACOES_ANTERIORES: Readonly<Record<string, string>> = {
  validado: "Validada antes da assinatura eletrônica",
  reprovado: "Reprovada antes da assinatura eletrônica",
};

/** Ficha decidida antes de existir a assinatura: nunca teve uma. O PDF continua saindo, e diz isso. */
export function decididaAntesDaAssinatura(status: string, s: Pick<SituacaoAssinatura, "assinatura" | "anulada">): string | null {
  return s.assinatura || s.anulada ? null : (SITUACOES_ANTERIORES[status] ?? null);
}

/** O PDF só sai assinado (DECISÃO-520), menos o da ficha decidida antes (DECISÃO-522). Botão e rota usam esta função. */
export function pdfLiberado(status: string, s: Pick<SituacaoAssinatura, "assinatura" | "anulada"> | null): boolean {
  return Boolean(s && (s.assinatura || decididaAntesDaAssinatura(status, s)));
}

/** Bloco do fim do laudo. */
export interface BlocoAssinatura {
  pares: { rotulo: string; valor: string }[];
  nota: string;
}

export function blocoDaAssinatura(status: string, s: Pick<SituacaoAssinatura, "assinatura" | "anulada">): BlocoAssinatura | null {
  const a = s.assinatura;
  if (!a) {
    const nota = decididaAntesDaAssinatura(status, s);
    return nota ? { pares: [], nota: `${nota}.` } : null;
  }
  return {
    pares: [
      { rotulo: "Assinado por", valor: a.nome },
      { rotulo: "Função", valor: a.funcao },
      { rotulo: "Laboratório", valor: a.laboratorio },
      { rotulo: "Data e hora", valor: `${dataHoraDaDecisao(a.em)} (horário de Brasília)` },
    ],
    nota: `Assinado eletronicamente no ${NOME_PRODUTO}, com o login pessoal de quem assina.`,
  };
}

/** Recusas que o banco já escreve para a tela (paridade em `lib/__tests__/assinatura_paridade_sql.test.ts`). */
export const FRASES_ASSINATURA = [
  "Só o laboratorista responsável assina o laudo.",
  "A ficha só se assina quando está Em ensaio.",
  "Ligue a ficha à amostra ensaiada antes de assinar.",
  "Esta ficha já está assinada.",
] as const;
export const RECUSA_SEM_ASSINATURA = "Assinatura: a ficha precisa da assinatura do laboratorista responsável antes da decisão.";
export const RECUSA_MUDOU_DEPOIS = "Assinatura: a ficha mudou depois de assinada.";

export function recusaDaAssinatura(erro: ErroBancoEntrada | null | undefined): string {
  const msg = erro?.message ?? "";
  if ((FRASES_ASSINATURA as readonly string[]).includes(msg)) return msg;
  if (erro?.code === "P0002") return "Ficha não encontrada. Atualize a página e confira.";
  return mensagemErroBanco(erro, {
    repetir: "A ficha mudou depois que você a abriu. Recarregue a página, confira os dados e assine.",
    sessao: "Entre de novo no sistema para continuar.",
    funcao_inexistente: "A assinatura ainda não está disponível neste banco. Peça a atualização do banco.",
    padrao: "Não foi possível assinar. Atualize a página e confira antes de tentar de novo.",
  });
}
