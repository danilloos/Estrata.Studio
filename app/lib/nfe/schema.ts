import { z, msgTipo } from "@/lib/zod";
import { isIsoDate } from "@/lib/domain/format";
import { NFE_STATUSES, isNFeStatus, type NFeStatus } from "./status";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import { validarChave } from "@/lib/domain/nfe/chave";
import type { Diferenca } from "@/lib/domain/nfe/comparar";
import type { NotaLida } from "@/lib/domain/nfe/tipos";
import type { ConferenciaDestinatario } from "@/lib/domain/nfe/destinatario";
import { formatNumeroPtBr } from "@/lib/form/parse-form-value";
import type { PedidoEmAberto } from "@/lib/ligante_conta/schema";

/**
 * Schema Zod da NF-e (T-11 / T-O0).
 *
 * Autoridade: schema SQL em
 * supabase/migrations/0001_fase1_ligantes_nfe.sql (tabela `nota_fiscal`) +
 * 0007_fase1_nfe_status.sql (coluna `status` com check + default 'rascunho')
 * + 0011_introduce_obra.sql (coluna `obra_id` substitui `project_id`).
 *
 * Campos NOT NULL no DB obrigatórios aqui; nullable opcionais.
 * `tenant_id` NÃO vem do form — injetado pela server action a partir do JWT
 * (`current_tenant_id()`), que é também o que a policy RLS valida. Aceitar
 * `tenant_id` do form seria um ataque de troca de tenant.
 *
 * `obra_id` é hidden no form (preenchido pela action a partir do cookie
 * `pavicycle_obra_id`), mas validado para garantir que veio como UUID.
 *
 * `quantidade_t` é numeric(14,3) no DB — aceita até 3 casas decimais.
 * Zod `number()` + `positive()` valida > 0; refinamento `max(999_999_999)`
 * evita overflow da coluna (14 inteiros + 3 decimais).
 *
 * O `status` NÃO vai no form — o DB dá default 'rascunho'. Mudanças de status
 * são fluxo separado (T-12 detalhe), não no cadastro.
 */

export const MSG_ESCOLHA_PEDIDO = "Escolha o pedido de ligante desta nota.";
export const MSG_FORNECEDORES_NFE = "Não foi possível carregar os fornecedores homologados. Atualize a página.";

export const NFE_FORM_SCHEMA = z.object({
  numero: z
    .string()
    .trim()
    .min(1, "Informe o número da NF-e")
    .max(50, "Máximo 50 caracteres"),
  data_nf: z
    .string()
    .trim()
    .min(1, "Data da NF-e é obrigatória")
    .refine(isIsoDate, "Use o formato AAAA-MM-DD"),
  // Ligante e usina vêm do pedido (no banco): o formulário só escolhe fornecedor e pedido.
  pedido_id: z.string().trim().min(1, MSG_ESCOLHA_PEDIDO).guid("Pedido inválido"),
  quantidade_t: z
    .number({ error: msgTipo("Informe um número") })
    .positive("Quantidade deve ser maior que zero")
    .max(999_999_999, "Quantidade acima do limite da coluna"),
  fornecedor_id: z.string().trim().min(1, "Escolha o fornecedor.").guid("Fornecedor inválido"),
  local_entrega_id: z
    .string()
    .trim()
    .guid("Local de entrega inválido")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  tanque_id: z
    .string()
    .trim()
    .guid("Tanque inválido")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  data_chegada: z.preprocess(
    (v) => (v === "" || v === null ? undefined : v),
    z
      .string()
      .trim()
      .refine(isIsoDate, "Use o formato AAAA-MM-DD")
      .optional()
  ),
  valor_unitario: z
    .number({ error: msgTipo("Informe um número") })
    .positive("Valor deve ser maior que zero")
    .max(999_999_999, "Valor acima do limite")
    .optional(),
  ensaios: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  observacao: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

export type NfeFormValues = z.infer<typeof NFE_FORM_SCHEMA>;

/** Output do insert: mescla form + obra_id (cookie) + status default. */
export interface NfeInsertPayload {
  numero: string;
  data_nf: string; // ISO yyyy-MM-dd
  /** Pedido de ligante: usina, ligante e fornecedor da nota saem dele, no banco. */
  pedido_id: string;
  quantidade_t: number;
  obra_id: string;
  fornecedor_id?: string | null;
  local_entrega_id?: string | null;
  /** Tanque de destino. */
  tanque_id?: string | null;
  data_chegada?: string | null;
  valor_unitario?: number | null;
  ensaios?: string | null;
  observacao?: string | null;
  status: NFeStatus;
}

/**
 * Constrói o payload de insert a partir dos valores validados do form +
 * obra_id (cookie). `status` defaults to 'rascunho' (DB também dá esse
 * default, mas ser explícito evita edge cases com tipos).
 *
 * `tenant_id` é injetado pelo próprio Supabase via `current_tenant_id()` no
 * RLS policy (`0000_fase0_foundation.sql`); o insert NÃO envia tenant_id —
 * a coluna tem `default current_tenant_id()` em migration futura ou fica
 * como NOT NULL sem default, exigindo que o trigger/RLS preencha.
 *
 * Verificado em `0001_fase1_ligantes_nfe.sql`: tenant_id é NOT NULL sem
 * default na coluna, mas a RLS restringe insert com tenant_id != JWT.
 * Logo, devemos enviar tenant_id explícito lendo do JWT no server.
 */
export function buildInsertPayload(
  values: NfeFormValues,
  obraId: string
): NfeInsertPayload {
  return {
    numero: values.numero,
    data_nf: values.data_nf,
    pedido_id: values.pedido_id,
    quantidade_t: values.quantidade_t,
    obra_id: obraId,
    fornecedor_id: values.fornecedor_id ?? null,
    local_entrega_id: values.local_entrega_id ?? null,
    tanque_id: values.tanque_id ?? null,
    data_chegada: values.data_chegada ?? null,
    valor_unitario: values.valor_unitario ?? null,
    ensaios: values.ensaios ?? null,
    observacao: values.observacao ?? null,
    status: "rascunho",
  };
}

/** Tipagem do registro de NF-e retornada pela listagem (joins inclusos). */
export interface NfeListRow {
  id: string;
  numero: string;
  data_nf: string;
  quantidade_t: number;
  status: NFeStatus;
  fornecedor_id: string | null;
  fornecedor_nome: string | null;
  ligante_id: string;
  ligante_nome: string;
  ligante_codigo: string;
  local_entrega_id: string | null;
  local_entrega_nome: string | null;
  ensaios: string | null;
  observacao: string | null;
  criado_em: string;
}

/**
 * Registro completo de NF-e para o Detalhe (T-12).
 *
 * Estende `NfeListRow` com:
 *  - `valor_unitario`, `data_chegada` (opcionais no form T-11)
 *  - `atualizado_em`, `criado_por` (auditoria)
 *  - `fornecedor_cnpj` (informação adicional no detalhe)
 *  - `ligante_nome`/`ligante_codigo` nullable (no detalhe, campos vazios
 *    mostram "—" — diferente da listagem que dá fallback para "—").
 *
 * Campos `*_id` são mantidos para permitir actions futuras (ex.: mudar
 * fornecedor). Hoje T-12 é somente leitura.
 */
export interface NfeDetalhe {
  id: string;
  numero: string;
  data_nf: string;
  quantidade_t: number;
  status: NFeStatus;
  valor_unitario: number | null;
  data_chegada: string | null;
  ensaios: string | null;
  observacao: string | null;
  criado_em: string;
  atualizado_em: string | null;
  criado_por: string | null;
  fornecedor_id: string | null;
  fornecedor_nome: string | null;
  fornecedor_cnpj: string | null;
  ligante_id: string;
  ligante_nome: string | null;
  ligante_codigo: string | null;
  local_entrega_id: string | null;
  local_entrega_nome: string | null;
}

/**
 * Lote de usinagem vinculado a uma NF-e (trilha de rastreabilidade — T-12).
 *
 * Status canônico vem do enum `lote_status` no DB (`rascunho|valido|bloqueado|
 * liberado`) — todos compatíveis com `StatusBadgeStatus`, então tipamos como
 * tal para passar direto para `<StatusBadge>`.
 */
export interface NfeLoteVinculado {
  id: string;
  ticket: string;
  status: StatusBadgeStatus;
  data_usinagem: string;
  quantidade_usinada_t: number;
}

/** Anexo (PDF) vinculado a uma NF-e — tabela `anexo`. */
export interface NfeAnexo {
  id: string;
  storage_key: string;
  nome_arquivo: string | null;
  mime: string | null;
  tamanho_bytes: number | null;
  criado_em: string;
}

// ----------------------------------------------------------------------------
// Nota por arquivo (XML ou PDF) — migration 0274
// ----------------------------------------------------------------------------

export const ACOES_ARQUIVO_NFE = ["criar", "completar"] as const;
export type AcaoArquivoNfe = (typeof ACOES_ARQUIVO_NFE)[number];

/** Frase única para "completar" recusado: não diz se a nota existe nem se a pessoa a vê. */
export const MSG_COMPLETAR_RECUSADO = "Não foi possível completar esta nota. Confira se você tem permissão nela e se o arquivo é dela.";

/** Nota repetida que nasceu de arquivo (`origem` xml ou pdf): completar falharia sempre (itens repetidos). */
export const MSG_JA_LANCADA_POR_ARQUIVO = "Esta nota já foi lançada por arquivo. Não há o que completar.";

/** Frase da nota repetida: o aviso antes de gravar e o 23505 do banco (envio simultâneo) dizem o mesmo. */
export const MSG_NOTA_JA_LANCADA =
  'Esta nota já foi lançada (mesma chave de acesso, ou mesmo número e CNPJ do emitente). Confira a lista e use "completar" na nota existente.';

const guidOpcional =(msg: string) =>
  z.string().trim().guid(msg).optional().or(z.literal("").transform(() => undefined));
const textoOpcional = (max: number) =>
  z.string().trim().max(max, `Máximo ${max} caracteres`).optional().or(z.literal("").transform(() => undefined));
const dataOpcional = z.preprocess(
  (v) => (v === "" || v === null ? undefined : v),
  z.string().trim().refine(isIsoDate, "Use o formato AAAA-MM-DD").optional()
);

// Frases da nota ligada ao pedido (migration 0275). A tela mostra as do app; as do banco passam só se estão em FRASES_NOTA_PEDIDO.

export const MSG_LISTA_CNPJ_VAZIA = "A empresa ainda não tem CNPJ aceito como destinatário. Peça ao administrador para cadastrar em Minha empresa.";
export const MSG_DESTINATARIO_SEM_CNPJ = "A nota não traz o CNPJ do destinatário. Confira se é uma nota para a empresa.";
export const MSG_CONFIRMAR_DESTINATARIO = "Confirme o destinatário: a razão social da nota é diferente da cadastrada.";
export const AVISO_CAMINHAO_SEM_NOTA = "Este pedido já tem caminhão marcado a caminho sem nota. Se for este caminhão, peça ao gestor para cancelar aquela marcação.";

export const msgEmitenteSemCadastro = (cnpj: string) =>
  `O emitente desta nota (CNPJ ${cnpj}) não está no cadastro de fornecedores. Peça ao administrador da empresa para cadastrar e homologar o fornecedor; depois envie a nota de novo.`;
export const msgFornecedorNaoHomologado = (nome: string) =>
  `O fornecedor ${nome} não está homologado para ligante. Só o administrador da empresa homologa fornecedor.`;
export const msgSemPedidoEmAberto = (nome: string) =>
  `Não há pedido de ligante em aberto para ${nome} nesta obra. Peça ao gestor para fazer o pedido; depois envie a nota de novo.`;
export const msgDestinatarioFora = (cnpj: string) =>
  `O CNPJ do destinatário (${cnpj}) não está na lista de CNPJ aceitos da empresa. A nota não pode ser gravada.`;
export const avisoQuantidadeAcima = (notaT: string, faltaT: string) =>
  `A quantidade da nota (${notaT}) passa do que falta entregar no pedido (${faltaT}). Pode gravar; confira com o gestor.`;

/** Uma linha do seletor de pedido, igual nas duas telas de nota. */
export const rotuloPedidoNota = (p: Pick<PedidoEmAberto, "numero" | "liganteNome" | "usinaNome" | "faltaT">) =>
  `Pedido ${p.numero} · ${p.liganteNome} · ${p.usinaNome} · falta ${formatNumeroPtBr(p.faltaT)} t`;

/**
 * Frases que o banco escreve em `ligante_entrega_da_nota` e `nota_fiscal_gravar_com_pedido` (0275) e que o app mostra como estão.
 * Teste de paridade lê a migration: frase nova no SQL sem entrar aqui falha lá.
 */
export const FRASES_NOTA_PEDIDO: readonly string[] = [
  "Pedido não encontrado.",
  "Só o gestor ou o operador liga a nota ao pedido.",
  "Este pedido está encerrado. Escolha outro pedido ou fale com o gestor.",
  "Este pedido já foi recebido por completo. Escolha outro pedido ou peça ao gestor um pedido novo.",
  "O fornecedor deste pedido não está homologado para ligante. Fale com o administrador da empresa.",
  "Nota não encontrada.",
  "A nota precisa ser da mesma obra, usina, ligante e fornecedor do pedido.",
  "Esta nota já está ligada a outra entrega.",
  "Corpo inválido: esperado um objeto.",
  "Ação inválida: use criar ou completar.",
  "Faltam os dados da nota.",
  "Os itens devem ser uma lista.",
  "Sem permissão.",
  MSG_ESCOLHA_PEDIDO,
  "Falta a obra.",
  "O pedido escolhido é de outra obra.",
  "O CNPJ do emitente não é o do fornecedor do pedido.",
  "O tanque precisa ser da usina e do ligante do pedido.",
  "Falta o CNPJ do destinatário da nota.",
  MSG_LISTA_CNPJ_VAZIA,
  "O CNPJ do destinatário não está na lista de CNPJ aceitos da empresa.",
];

/**
 * O que a pessoa manda na gravação (além do arquivo): a ação, o `hash` da conferência, o que escolheu na lista
 * (pedido, tanque, local, quantidade) e os campos que digitou. Usina, ligante e fornecedor da nota vêm do pedido, no banco.
 * O valor digitado só vale onde o arquivo não trouxe o campo (PDF só de imagem, CNPJ de pessoa física); `quantidade_t`,
 * valor unitário, chegada e observação nunca vêm do arquivo.
 */
export const GRAVAR_ARQUIVO_NFE_SCHEMA = z
  .object({
    acao: z.enum(ACOES_ARQUIVO_NFE, "Escolha criar ou completar."),
    hash: z.string().regex(/^[0-9a-f]{64}$/, "Confira o arquivo antes de gravar."),
    nota_id: guidOpcional("Nota inválida"),
    pedido_id: guidOpcional("Pedido inválido"),
    tanque_id: guidOpcional("Tanque inválido"),
    local_entrega_id: guidOpcional("Local de entrega inválido"),
    /** Marcada quando a razão social da nota difere da cadastrada e a pessoa confirmou. */
    destinatario_confirmado: z.boolean().optional(),
    quantidade_t: z
      .number({ error: msgTipo("Informe um número") })
      .positive("Quantidade deve ser maior que zero")
      .max(999_999_999, "Quantidade acima do limite da coluna")
      .optional(),
    valor_unitario: z
      .number({ error: msgTipo("Informe um número") })
      .positive("Valor deve ser maior que zero")
      .max(999_999_999, "Valor acima do limite")
      .optional(),
    data_chegada: dataOpcional,
    observacao: textoOpcional(2000),
    numero: textoOpcional(50),
    data_nf: dataOpcional,
    serie: textoOpcional(20),
    chave_acesso: z
      .string()
      .trim()
      .refine((v) => validarChave(v), "Chave de acesso inválida: confira os 44 dígitos.")
      .optional()
      .or(z.literal("").transform(() => undefined)),
    emitente_cnpj: z
      .preprocess(
        (v) => (typeof v === "string" ? v.replace(/\D/g, "") : v),
        z.string().regex(/^\d{14}$/, "CNPJ deve ter 14 dígitos").optional().or(z.literal("").transform(() => undefined))
      ),
    emitente_nome: textoOpcional(300),
  })
  .superRefine((d, ctx) => {
    if (d.acao === "completar" && !d.nota_id) ctx.addIssue({ code: "custom", path: ["nota_id"], message: MSG_COMPLETAR_RECUSADO });
    if (d.acao === "criar") {
      if (!d.pedido_id) ctx.addIssue({ code: "custom", path: ["pedido_id"], message: MSG_ESCOLHA_PEDIDO });
      if (d.quantidade_t === undefined) ctx.addIssue({ code: "custom", path: ["quantidade_t"], message: "Confirme a quantidade em toneladas." });
    }
  });

export type GravarArquivoNfeValues = z.infer<typeof GRAVAR_ARQUIVO_NFE_SCHEMA>;

export type CriterioRepetida = "chave" | "numero_cnpj" | "numero_sem_cnpj";

/** Linha da lista de conferência: o que o arquivo trouxe, o que falta e a nota já gravada que ele repete. */
export interface LinhaArquivoNfe {
  ok: true;
  arquivo: string;
  tipo: "xml" | "pdf";
  /** sha256 do arquivo; a gravação exige o mesmo. */
  hash: string;
  /** PDF sem texto legível: a nota vem vazia e a pessoa preenche tudo. */
  soImagem: boolean;
  nota: NotaLida;
  /** Cópia de `nota.camposNaoLidos`, para a tela. */
  camposNaoLidos: string[];
  /** Um aviso por caso (homologação, sem protocolo de autorização, PDF sem texto). Não recusam. */
  avisos: string[];
  /** Fornecedor achado pelo CNPJ do emitente (o homologado, se há mais de um); `null` = emitente fora do cadastro. Nunca é criado. */
  fornecedor: { id: string; nome: string; homologado: boolean } | null;
  /** Pedidos em aberto do fornecedor homologado nesta obra. PDF só de imagem e nota repetida: vazio. */
  pedidos: PedidoEmAberto[];
  /** Conferência do destinatário contra a lista de CNPJ aceitos; `null` no PDF só de imagem (a nota não foi lida). */
  destinatario: ConferenciaDestinatario | null;
  /** Frase que impede gravar esta nota (destinatário, emitente, homologação ou pedido); `null` = nada impede. */
  bloqueio: string | null;
  repetida: {
    id: string;
    numero: string;
    criterio: CriterioRepetida;
    /** `false` quando a nota achada é de outra obra do mesmo cliente (só a chave de acesso vale entre obras). */
    naObraAtiva: boolean;
    /** Como a nota gravada nasceu: `manual` (digitada), `xml` ou `pdf`. */
    origem: string;
    diferencas: Diferenca[];
  } | null;
}

export type AnaliseArquivoNfe = LinhaArquivoNfe | { ok: false; error: string };

export type GravarArquivoNfeResultado =
  | { ok: true; notaId: string; acao: AcaoArquivoNfe; avisos: string[] }
  | { ok: false; error: string };

/** Filtro de status para a listagem (SegmentedControl). */
export const NFE_FILTER_VALUES = ["todos", ...NFE_STATUSES] as const;
export type NfeFilterValue = (typeof NFE_FILTER_VALUES)[number];

export const NFE_FILTER_OPTIONS: { value: NfeFilterValue; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "rascunho", label: "Rascunho" },
  { value: "pendente", label: "Pendente" },
  { value: "valido", label: "Válido" },
  { value: "bloqueado", label: "Bloqueado" },
];

export function isNfeFilterValue(v: string): v is NfeFilterValue {
  return v === "todos" || isNFeStatus(v);
}

// ----------------------------------------------------------------------------
// Detalhe da nota lida de arquivo — migration 0274 (tela, tarefa 5)
// ----------------------------------------------------------------------------

/** Campos da nota que só o arquivo traz: documento, impostos e transporte. `null` = não veio. */
export interface NfeArquivoDados {
  /** `manual` (digitada), `xml` ou `pdf`. */
  origem: string;
  chave_acesso: string | null;
  serie: string | null;
  modelo: string | null;
  emitente_cnpj: string | null;
  emitente_nome: string | null;
  data_emissao: string | null;
  natureza_operacao: string | null;
  valor_produtos: number | null;
  valor_frete: number | null;
  valor_seguro: number | null;
  valor_desconto: number | null;
  valor_outros: number | null;
  valor_icms: number | null;
  valor_icms_st: number | null;
  valor_ipi: number | null;
  valor_pis: number | null;
  valor_cofins: number | null;
  valor_total: number | null;
  frete_modalidade: string | null;
  transportador_nome: string | null;
  transportador_documento: string | null;
  veiculo_placa: string | null;
  veiculo_uf: string | null;
  peso_liquido_kg: number | null;
  peso_bruto_kg: number | null;
  volumes: number | null;
}

/** Item da nota (tabela `nota_fiscal_item`). */
export interface NfeItemNota {
  id: string;
  numero_item: number;
  codigo: string | null;
  descricao: string | null;
  ncm: string | null;
  cfop: string | null;
  unidade: string | null;
  quantidade: number | null;
  valor_unitario: number | null;
  valor_total: number | null;
  valor_icms: number | null;
  valor_ipi: number | null;
  valor_pis: number | null;
  valor_cofins: number | null;
}

