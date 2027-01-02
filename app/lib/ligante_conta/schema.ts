/**
 * Conta de ligante: pedido e chegada (migration 0249), saldo, extrato, medição e saída direta (0250), decisão da diferença (0251), correção pela temperatura (0253), série da nota e conta sem pedido (0255). Esquemas dos formulários e tipos que a tela recebe.
 * Toneladas e hora vêm como texto da tela (vírgula decimal, horário de Brasília) e saem como número e instante.
 */
import { z } from "@/lib/zod";
import { isIsoDate } from "@/lib/domain/format";
import { densidadeKgm3 } from "@/lib/domain/ligante/densidade";
import { erroInstante, instanteDeBrasilia } from "@/lib/domain/testemunho/extracao";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import type { SituacaoEntrega, SituacaoPedido } from "@/lib/domain/ligante/pedido";

export const MOTIVO_MAX = 500;
export const NOTA_MAX = 60;
export const SERIE_MAX = 10;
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

/** Data e hora do campo da tela (horário de Brasília) → instante, que não pode ser no futuro. */
const hora = (msg: string) =>
  z.string(msg).transform((s, ctx) => {
    const instante = instanteDeBrasilia(s.trim());
    if (!instante) {
      ctx.addIssue({ code: "custom", message: msg });
      return z.NEVER;
    }
    const futuro = erroInstante(instante);
    if (futuro) {
      ctx.addIssue({ code: "custom", message: futuro });
      return z.NEVER;
    }
    return instante;
  });

const observacao = z
  .string()
  .trim()
  .max(500, "A observação pode ter até 500 caracteres.")
  .transform((s) => s || null);

const notaNumero = z
  .string("Informe o número da nota fiscal.")
  .trim()
  .min(1, "Informe o número da nota fiscal.")
  .max(NOTA_MAX, `O número da nota pode ter até ${NOTA_MAX} caracteres.`);

const notaSerie = z
  .string("Informe a série da nota fiscal.")
  .trim()
  .min(1, "Informe a série da nota fiscal.")
  .max(SERIE_MAX, `A série da nota pode ter até ${SERIE_MAX} caracteres.`);

const tanque = z
  .string()
  .trim()
  .transform((s) => s || null)
  .pipe(z.string().guid("Tanque não identificado.").nullable());

/** Densidade a 20 °C digitada, em kg/m³ ou g/cm³ → kg/m³. Vazio: não informada. */
export const densidade20 = z
  .string()
  .default("")
  .transform((s, ctx) => {
    const n = parseNumeroPtBr(s);
    if (n === null) return null;
    const kgm3 = densidadeKgm3(n);
    if (kgm3 === null) {
      ctx.addIssue({ code: "custom", message: "Informe a densidade a 20 °C em kg/m³, entre 900 e 1.100." });
      return z.NEVER;
    }
    return kgm3;
  });

const dadosDaChegada = { peso: toneladas(MSG_PESO), notaNumero, notaSerie, tanqueId: tanque, chegouEm: hora("Informe a data e a hora da chegada."), densidade20 };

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
  observacao,
});
export type PedidoValores = z.infer<typeof PEDIDO_SCHEMA>;

/** Conta sem pedido: a usina já tem ligante no tanque e o gestor quer controlar o saldo. */
export const ABRIR_CONTA_SCHEMA = z.object({ usinaId: id("Escolha a usina."), liganteId: id("Escolha o ligante.") });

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

const TANQUE_LIMITE = 100_000;
const quantidadeNoTanque = (msg: string) => toneladas(msg, true).refine((n) => n < TANQUE_LIMITE, "Quantidade acima do limite de um tanque.");

const temperatura = z
  .string()
  .trim()
  .transform((s, ctx) => {
    if (!s) return null;
    const n = parseNumeroPtBr(s);
    if (n === null || Number.isNaN(n) || n <= 0 || n >= 300) {
      ctx.addIssue({ code: "custom", message: "Informe a temperatura em °C, entre 0 e 300." });
      return z.NEVER;
    }
    return n;
  });

const VOLUME_E_TEMPERATURA = {
  tanqueId: id("Tanque não identificado."),
  volume: quantidadeNoTanque("Informe o volume em m³. Tanque vazio: zero."),
  temperatura,
};
const pedeTemperatura = (t: { volume: number; temperatura: number | null }, ctx: z.RefinementCtx) => {
  if (t.volume > 0 && t.temperatura === null) ctx.addIssue({ code: "custom", path: ["temperatura"], message: "Informe a temperatura do tanque." });
};
const MSG_HORA_MEDICAO = "Informe a data e a hora da medição.";

/** Prévia da medição: só os tanques já preenchidos. */
export const CALCULO_SCHEMA = z.object({
  contaId: id("Conta não identificada."),
  medidoEm: hora(MSG_HORA_MEDICAO),
  tanques: z.array(z.object(VOLUME_E_TEMPERATURA).superRefine(pedeTemperatura)),
});
export type CalculoValores = z.infer<typeof CALCULO_SCHEMA>;

const TANQUE_MEDIDO = z
  .object({
    ...VOLUME_E_TEMPERATURA,
    /** Digitadas só no asfalto diluído, que não tem tabela. Nulo: o banco calcula. */
    toneladas: z
      .string()
      .trim()
      .default("")
      .transform((s) => s || null)
      .pipe(quantidadeNoTanque("Informe as toneladas do tanque. Tanque vazio: zero.").nullable()),
  })
  .superRefine((t, ctx) => {
    pedeTemperatura(t, ctx);
    if (t.toneladas === null) return;
    if (t.volume > 0 && t.toneladas === 0) ctx.addIssue({ code: "custom", path: ["toneladas"], message: "Há volume neste tanque: informe as toneladas." });
    if (t.volume === 0 && t.toneladas > 0) ctx.addIssue({ code: "custom", path: ["toneladas"], message: "O volume é zero: as toneladas também devem ser zero." });
  });

const MSG_TOTAL = "Informe o total medido, em toneladas.";

/** Um item por tanque ativo do ligante na usina; usina sem tanque cadastrado mede só o total. */
export const MEDICAO_SCHEMA = z
  .object({
    contaId: id("Conta não identificada."),
    medidoEm: hora(MSG_HORA_MEDICAO),
    tanques: z.array(TANQUE_MEDIDO),
    total: z
      .string()
      .trim()
      .transform((s) => s || null)
      .pipe(toneladas(MSG_TOTAL, true).nullable()),
    observacao,
  })
  .superRefine((m, ctx) => {
    if (m.tanques.length === 0 && m.total === null) ctx.addIssue({ code: "custom", path: ["total"], message: MSG_TOTAL });
  });
export type MedicaoValores = z.infer<typeof MEDICAO_SCHEMA>;

export const SAIDA_DIRETA_SCHEMA = z.object({
  contaId: id("Conta não identificada."),
  obraId: id("Escolha a obra que recebeu."),
  toneladas: toneladas("Informe as toneladas que saíram, maior que zero."),
  saiuEm: hora("Informe a data e a hora da saída."),
  observacao,
});
export type SaidaDiretaValores = z.infer<typeof SAIDA_DIRETA_SCHEMA>;

export const ANULAR_SAIDA_SCHEMA = z.object({ saidaId: id("Saída não identificada."), motivo: motivo("Escreva o motivo da anulação.") });

export const DECIDIR_MEDICAO_SCHEMA = z.object({
  medicaoId: id("Medição não identificada."),
  decisao: z.enum(["ajustar", "manter"], "Escolha ajustar ou manter o saldo."),
  /** A diferença que a tela mostrou; o banco recusa se ela já mudou. */
  diferencaT: z.number("Diferença não identificada."),
  motivo: motivo("Escreva o motivo da decisão."),
});
export const ANULAR_MEDICAO_SCHEMA = z.object({ medicaoId: id("Medição não identificada."), motivo: motivo("Escreva o motivo da anulação.") });

export interface RecebimentoVista {
  numero: number;
  pesoT: number;
  anulado: boolean;
  notaNumero: string | null;
  /** Nulo: chegada de antes da 0255, quando a série não era pedida. */
  notaSerie: string | null;
  tanqueId: string | null;
  chegouEm: string;
  /** Do certificado da carga, em kg/m³. */
  densidade20: number | null;
}

export interface EntregaVista {
  id: string;
  previstaT: number;
  situacao: SituacaoEntrega;
  /** Chegada válida: a de maior número (pode ser anulada). */
  recebimento: RecebimentoVista | null;
  /** A entrega nasceu de uma nota fiscal (`nota_fiscal_id` preenchido). */
  comNota: boolean;
}

/** Pedido em aberto de um fornecedor homologado, para ligar uma nota fiscal a ele. */
export interface PedidoEmAberto {
  id: string;
  numero: number;
  obraId: string;
  fornecedorId: string;
  fornecedorNome: string;
  usinaId: string;
  usinaNome: string;
  liganteId: string;
  liganteNome: string;
  quantidadeT: number;
  recebidoT: number;
  aCaminhoT: number;
  faltaT: number;
  situacao: SituacaoPedido;
  /** Existe caminhão a caminho sem nota ligada. */
  aCaminhoSemNota: boolean;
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

export type DecisaoMedicao = "ajustar" | "manter";

/** Saldo teórico da conta aberta: chegadas menos consumo pela receita e saídas diretas, a partir da medição que abriu. */
export interface SaldoVista {
  saldoT: number;
  /** Teórico e diferença são nulos na medição que abriu a conta. `t` nulo: faltou a densidade ou a medida ficou fora da tabela. */
  ultima: { id: string; em: string; t: number | null; teoricoT: number | null; diferencaT: number | null; decisao: DecisaoMedicao | null; decididoEm: string | null } | null;
  /** Massa produzida com receita sem ligante: não descontou do saldo. */
  massaSemDescontoT: number;
}

/** Conta das toneladas de um tanque, feita pelo banco. Tanque vazio: zero, sem fator. */
export interface TanqueCalculado {
  tanqueId: string;
  /** Nulo quando `motivoSemT` diz o que faltou. */
  t: number | null;
  fator: number | null;
  volume20M3: number | null;
  densidade20: number | null;
  origem: "certificado" | "tanque" | null;
  tabela: "anp" | "mississippi" | null;
  motivoSemT: "sem_densidade" | "fora_da_tabela" | null;
}

export type TipoMovimento = "abertura" | "chegada" | "consumo" | "saida_direta" | "medicao";

export interface MovimentoVista {
  quando: string;
  tipo: TipoMovimento;
  refId: string;
  /** Com sinal; nulo na medição que ainda espera a decisão do gestor. */
  t: number | null;
  saldoT: number;
  obraId: string | null;
  obraNome: string | null;
  outraConcessao: boolean;
  loteCodigo: string | null;
  massaT: number | null;
  teorPct: number | null;
  /** `restrito`: a sessão não vê os ensaios desta obra. */
  laboratorio: "ok" | "sem_ensaio" | "restrito" | null;
  laboratorioT: number | null;
  notaNumero: string | null;
  pedidoNumero: number | null;
  tanqueCodigo: string | null;
  medidoT: number | null;
  teoricoT: number | null;
  decisao: DecisaoMedicao | null;
  /** Motivo da decisão ou observação da saída. */
  detalhe: string | null;
}

export interface ConsumoObraVista {
  obraId: string;
  obraNome: string;
  outraConcessao: boolean;
  t: number;
}

export interface PeriodoExtrato {
  de: string | null;
  ate: string | null;
}

export const EXTRATO_POR_PAGINA = 50;

export interface ContaVista {
  id: string;
  usinaId: string;
  usinaNome: string;
  liganteId: string;
  liganteNome: string;
  /** Asfalto diluído: sem tabela de correção, as toneladas do tanque são digitadas. */
  digitaToneladas: boolean;
  minimoT: number | null;
  aCaminhoT: number;
  tanques: { id: string; codigo: string }[];
  pedidos: PedidoVista[];
  /** Nulo: a conta ainda não abriu (falta a primeira medição do tanque). */
  saldo: SaldoVista | null;
}
