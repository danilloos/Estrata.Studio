/**
 * Conta de ligante, pedido e chegada (migration 0249). Esquemas dos formulários e tipos que a tela recebe.
 * Toneladas e hora vêm como texto da tela (vírgula decimal, horário de Brasília) e saem como número e instante.
 */
import { z } from "@/lib/zod";
import { isIsoDate } from "@/lib/domain/format";
import { erroInstante, instanteDeBrasilia } from "@/lib/domain/testemunho/extracao";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import type { SituacaoEntrega, SituacaoPedido } from "@/lib/domain/ligante/pedido";

export const MOTIVO_MAX = 500;
export const NOTA_MAX = 60;
const T_LIMITE = 10_000_000;

const id = (msg: string) => z.string().trim().guid(msg);

const motivo = (msg: string) => z.string(msg).trim().min(1, msg).max(MOTIVO_MAX, `O motivo pode ter até ${MOTIVO_MAX} caracteres.`);

/** Toneladas em texto pt-BR → número com até 3 casas, maior que zero (ou zero também, com `zeroVale`). */
const toneladas = (msg: string, zeroVale = false) =>
  z.string(msg).transform((s, ctx) => {
    const n = parseNumeroPtBr(s);
    if (n === null || Number.isNaN(n) || (zeroVale ? n < 0 : n <= 0)) {
      ctx.addIssue({ code: "custom", message: msg });
      return z.NEVER;
    }
    if (Math.round(n * 1000) / 1000 !== n) {
      ctx.addIssue({ code: "custom", message: "Use no máximo 3 casas depois da vírgula." });
      return z.NEVER;
    }
    if (n >= T_LIMITE) {
      ctx.addIssue({ code: "custom", message: "Quantidade acima do limite." });
      return z.NEVER;
    }
    return n;
  });

const MSG_PESO = "Informe o peso da balança, maior que zero.";
const MSG_HORA = "Informe a data e a hora da chegada.";

const chegouEm = z.string(MSG_HORA).transform((s, ctx) => {
  const instante = instanteDeBrasilia(s.trim());
  if (!instante) {
    ctx.addIssue({ code: "custom", message: MSG_HORA });
    return z.NEVER;
  }
  const futuro = erroInstante(instante);
  if (futuro) {
    ctx.addIssue({ code: "custom", message: futuro });
    return z.NEVER;
  }
  return instante;
});

const notaNumero = z
  .string("Informe o número da nota fiscal.")
  .trim()
  .min(1, "Informe o número da nota fiscal.")
  .max(NOTA_MAX, `O número da nota pode ter até ${NOTA_MAX} caracteres.`);

const tanque = z
  .string()
  .trim()
  .transform((s) => s || null)
  .pipe(z.string().guid("Tanque não identificado.").nullable());

const dadosDaChegada = { peso: toneladas(MSG_PESO), notaNumero, tanqueId: tanque, chegouEm };

export const PEDIDO_SCHEMA = z.object({
  usinaId: id("Escolha a usina."),
  liganteId: id("Escolha o ligante."),
  obraId: id("Escolha a obra que pede."),
  fornecedorId: id("Escolha o fornecedor."),
  toneladas: toneladas("Informe a quantidade pedida, maior que zero."),
  previstoPara: z
    .string()
    .trim()
    .transform((s) => s || null)
    .refine((s) => s === null || isIsoDate(s), "Informe uma data válida."),
  observacao: z
    .string()
    .trim()
    .max(500, "A observação pode ter até 500 caracteres.")
    .transform((s) => s || null),
});
export type PedidoValores = z.infer<typeof PEDIDO_SCHEMA>;

export const A_CAMINHO_SCHEMA = z.object({
  pedidoId: id("Pedido não identificado."),
  toneladas: toneladas("Informe as toneladas que vêm no caminhão, maior que zero."),
});

export const CHEGADA_SCHEMA = z.object({
  alvo: z.enum(["entrega", "pedido"], "Escolha qual entrega chegou."),
  id: id("Escolha qual entrega chegou."),
  ...dadosDaChegada,
});
export type ChegadaValores = z.infer<typeof CHEGADA_SCHEMA>;

export const CORRECAO_SCHEMA = z.object({
  entregaId: id("Entrega não identificada."),
  ...dadosDaChegada,
  motivo: motivo("Escreva o motivo da correção."),
});
export type CorrecaoValores = z.infer<typeof CORRECAO_SCHEMA>;

export const ANULACAO_SCHEMA = z.object({ entregaId: id("Entrega não identificada."), motivo: motivo("Escreva o motivo da anulação.") });
export const ENCERRAMENTO_SCHEMA = z.object({ pedidoId: id("Pedido não identificado."), motivo: motivo("Escreva o motivo do encerramento.") });
export const CANCELAMENTO_SCHEMA = z.object({ entregaId: id("Entrega não identificada."), motivo: motivo("Escreva o motivo do cancelamento.") });

/** Vazio desliga o aviso de mínimo. */
export const MINIMO_SCHEMA = z.object({
  contaId: id("Conta não identificada."),
  toneladas: z
    .string("Informe o mínimo em toneladas.")
    .trim()
    .transform((s) => s || null)
    .pipe(toneladas("Informe o mínimo em toneladas, zero ou mais.", true).nullable()),
});

export interface RecebimentoVista {
  numero: number;
  pesoT: number;
  anulado: boolean;
  notaNumero: string | null;
  tanqueId: string | null;
  chegouEm: string;
  motivoCorrecao: string | null;
}

export interface EntregaVista {
  id: string;
  previstaT: number;
  criadaEm: string;
  canceladaEm: string | null;
  canceladaMotivo: string | null;
  situacao: SituacaoEntrega;
  /** Chegada válida: a de maior número (pode ser anulada). */
  recebimento: RecebimentoVista | null;
}

export interface PedidoVista {
  id: string;
  numero: number;
  obraId: string;
  obraNome: string;
  fornecedorNome: string;
  quantidadeT: number;
  previstoPara: string | null;
  observacao: string | null;
  criadoEm: string;
  encerradoEm: string | null;
  encerradoMotivo: string | null;
  situacao: SituacaoPedido;
  recebidoT: number;
  aCaminhoT: number;
  faltaT: number;
  entregas: EntregaVista[];
}

/** O que o formulário de novo pedido escolhe; a tela filtra as usinas e as obras pelo papel da sessão. */
export interface OpcoesPedido {
  usinas: { id: string; nome: string; obras: { id: string; nome: string }[] }[];
  ligantes: { id: string; nome: string }[];
  fornecedores: { id: string; nome: string }[];
}

/** O que a sessão pode numa usina; vem de `podeGerirLigante`, `podeMarcarLigante` e `podeReceberLigante`. */
export interface PodeLigante {
  gerir: boolean;
  marcar: boolean;
  receber: boolean;
}

export interface ContaVista {
  id: string;
  usinaId: string;
  usinaNome: string;
  liganteId: string;
  liganteNome: string;
  minimoT: number | null;
  aCaminhoT: number;
  tanques: { id: string; codigo: string }[];
  pedidos: PedidoVista[];
}
