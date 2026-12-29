import "server-only";
import { classificarErroBanco, mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";
import { lerPaginado, type ConsultaPaginavel } from "@/lib/db/paginar";
import { resumoPedido, situacaoEntrega, somaACaminho, type EntregaEntrada } from "@/lib/domain/ligante/pedido";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import type { ChegadaValores, ContaVista, CorrecaoValores, EntregaVista, OpcoesPedido, PedidoValores, PedidoVista, RecebimentoVista } from "./schema";

/**
 * Conta de ligante: pedido e chegada (migration 0249). Ler é SELECT nas tabelas (a RLS recorta pelo alcance da sessão);
 * gravar é só pelas funções do banco, que conferem papel, travam a conta e escrevem a frase da recusa.
 */

const MSG_INDISPONIVEL = "A conta de ligante ainda não está disponível neste banco. Peça a atualização do banco.";
const MSG_LEITURA = "Não foi possível carregar as contas de ligante. Atualize a página.";

const MSG_GRAVAR: MensagensErroBanco = {
  sessao: "Entre de novo no sistema para continuar.",
  funcao_inexistente: MSG_INDISPONIVEL,
  rls: "Seu papel nesta usina não permite esta ação.",
  duplicado: "Este registro já existe. Atualize a página.",
  referencia: "Um dado escolhido não vale para esta conta. Confira e tente de novo.",
  checagem: "Os dados são inválidos. Confira e tente de novo.",
  padrao: "Não foi possível registrar. Atualize a página e confira antes de tentar de novo.",
};
const MSG_NAO_ACHADO = "Registro não encontrado. Atualize a página.";

/**
 * Frases que as funções da 0249 escrevem (já em português, para a tela). Só estas passam como estão, e só com um
 * SQLSTATE do contrato; texto de outro erro nunca chega à tela. Paridade com a migration em `__tests__/queries.test.ts`.
 */
export const FRASES_DO_BANCO: readonly string[] = [
  "O peso recebido deve ser maior que zero.",
  "Peso fora do limite.",
  "Informe a hora da chegada: ela não pode ser no futuro.",
  "A nota precisa ser da mesma usina, do mesmo ligante e do mesmo fornecedor da entrega.",
  "O número digitado não é o da nota escolhida.",
  "Esta nota já está ligada a outra entrega.",
  "Informe o número da nota fiscal.",
  "O número da nota pode ter até 60 caracteres.",
  "Esta nota já foi recebida nesta usina.",
  "O tanque precisa ser ativo, da mesma usina e do mesmo ligante da conta.",
  "Usina não encontrada.",
  "Só o gestor ou o administrador faz pedido de ligante desta usina.",
  "Escolha um ligante ativo do cadastro.",
  "Escolha um fornecedor ativo do cadastro.",
  "A obra precisa ser atendida por esta usina.",
  "Só o gestor da obra pede ligante para ela.",
  "A quantidade pedida deve ser maior que zero.",
  "A observação pode ter até 500 caracteres.",
  "Pedido não encontrado.",
  "Só o gestor ou o administrador encerra o pedido.",
  "Escreva o motivo, com até 500 caracteres.",
  "Este pedido já foi encerrado.",
  "Há caminhão a caminho neste pedido: confirme a chegada ou cancele a entrega antes de encerrar.",
  "Só o gestor ou o operador marca o caminhão a caminho.",
  "A quantidade que vem no caminhão deve ser maior que zero.",
  "Este pedido está encerrado.",
  "Entrega não encontrada.",
  "Só o gestor ou o administrador cancela a entrega.",
  "Esta entrega já foi cancelada.",
  "A chegada desta entrega já foi confirmada: ela não pode ser cancelada.",
  "Seu papel nesta usina só consulta.",
  "Esta entrega foi cancelada.",
  "A chegada desta entrega já foi confirmada. Para mudar, o gestor corrige com o motivo.",
  "Este pedido está encerrado. Fale com o gestor.",
  "Este pedido já tem caminhão a caminho: confirme a chegada dele.",
  "Só o gestor ou o administrador corrige a chegada.",
  "Escreva o motivo da correção, com até 500 caracteres.",
  "A chegada desta entrega ainda não foi confirmada: use a confirmação de chegada.",
  "A chegada desta entrega já está anulada.",
  "Conta não encontrada.",
  "Só o gestor ou o administrador muda o mínimo.",
  "O mínimo não pode ser negativo.",
];

/** SQLSTATE que as funções da 0249 usam para escrever a própria frase. */
const CODIGOS_DO_CONTRATO = new Set(["23514", "23503", "23505", "42501", "P0002"]);

type Recusa = { ok: false; error: string };
type Resultado = { ok: true } | Recusa;

/** Frase da recusa: a do banco quando é uma das conhecidas e vem com código do contrato; senão a da classe (por SQLSTATE). */
export function recusa(erro: ErroBancoEntrada): Recusa {
  const frase = erro.message ?? "";
  if (erro.code && CODIGOS_DO_CONTRATO.has(erro.code) && FRASES_DO_BANCO.includes(frase)) return { ok: false, error: frase };
  if (erro.code === "P0002") return { ok: false, error: MSG_NAO_ACHADO };
  return { ok: false, error: mensagemErroBanco(erro, MSG_GRAVAR) };
}

async function chamar(funcao: string, args: Record<string, unknown>): Promise<Resultado> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc(funcao, args);
  if (!error) return { ok: true };
  logger.warn({ err: error, funcao }, "[ligante_conta.gravar]");
  return recusa(error);
}

export function criarPedido(v: PedidoValores): Promise<Resultado> {
  return chamar("ligante_pedido_criar", {
    p_usina: v.usinaId, p_ligante: v.liganteId, p_obra: v.obraId, p_fornecedor: v.fornecedorId, p_t: v.toneladas, p_previsto: v.previstoPara, p_obs: v.observacao,
  });
}

export const marcarACaminho = (v: { pedidoId: string; toneladas: number }) => chamar("ligante_entrega_despachar", { p_pedido: v.pedidoId, p_t: v.toneladas });
export const encerrarPedido = (v: { pedidoId: string; motivo: string }) => chamar("ligante_pedido_encerrar", { p_pedido: v.pedidoId, p_motivo: v.motivo });
export const cancelarEntrega = (v: { entregaId: string; motivo: string }) => chamar("ligante_entrega_cancelar", { p_entrega: v.entregaId, p_motivo: v.motivo });
export const definirMinimo = (v: { contaId: string; toneladas: number | null }) => chamar("ligante_conta_minimo", { p_conta: v.contaId, p_t: v.toneladas });

export function confirmarChegada(v: ChegadaValores): Promise<Resultado> {
  const dados = { p_peso: v.peso, p_nota_numero: v.notaNumero, p_nota_id: null, p_tanque: v.tanqueId, p_chegou_em: v.chegouEm };
  return v.alvo === "entrega"
    ? chamar("ligante_receber", { p_entrega: v.id, ...dados })
    : chamar("ligante_receber_do_pedido", { p_pedido: v.id, ...dados });
}

export function corrigirChegada(v: CorrecaoValores): Promise<Resultado> {
  return chamar("ligante_recebimento_corrigir", {
    p_entrega: v.entregaId, p_peso: v.peso, p_nota_numero: v.notaNumero, p_nota_id: null, p_tanque: v.tanqueId, p_chegou_em: v.chegouEm, p_anular: false, p_motivo: v.motivo,
  });
}

export const anularChegada = (v: { entregaId: string; motivo: string }) =>
  chamar("ligante_recebimento_corrigir", {
    p_entrega: v.entregaId, p_peso: null, p_nota_numero: null, p_nota_id: null, p_tanque: null, p_chegou_em: null, p_anular: true, p_motivo: v.motivo,
  });

/** Usina do pedido, da entrega ou da conta, lida com a sessão (a RLS esconde o que ela não alcança). Não achou ou deu erro: null. */
export async function usinaDoAlvo(alvo: { pedidoId: string } | { entregaId: string } | { contaId: string }): Promise<string | null> {
  const supabase = await createServerClient();
  const consulta =
    "pedidoId" in alvo
      ? supabase.from("ligante_pedido").select("conta:ligante_conta(usina_id)").eq("id", alvo.pedidoId)
      : "entregaId" in alvo
        ? supabase.from("ligante_entrega").select("conta:ligante_conta(usina_id)").eq("id", alvo.entregaId)
        : supabase.from("ligante_conta").select("usina_id").eq("id", alvo.contaId);
  const { data, error } = await consulta.maybeSingle();
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[ligante_conta.usinaDoAlvo]");
    return null;
  }
  const linha = data as unknown as { usina_id?: string; conta?: { usina_id: string } | { usina_id: string }[] | null };
  const conta = Array.isArray(linha.conta) ? linha.conta[0] : linha.conta;
  return conta?.usina_id ?? linha.usina_id ?? null;
}

interface LinhaConta {
  id: string;
  usina_id: string;
  ligante_id: string;
  minimo_t: string | number | null;
  usina: { nome: string } | null;
  ligante: { nome: string; codigo: string | null } | null;
}
interface LinhaRecebimento {
  numero: number;
  peso_t: string | number;
  anulado: boolean;
  nota_numero: string | null;
  tanque_id: string | null;
  chegou_em: string;
  motivo_correcao: string | null;
}
interface LinhaEntrega {
  id: string;
  prevista_t: string | number;
  criado_em: string;
  cancelada_em: string | null;
  cancelada_motivo: string | null;
  recebimentos: LinhaRecebimento[] | null;
}
interface LinhaPedido {
  id: string;
  numero: number;
  conta_id: string;
  obra_id: string;
  quantidade_t: string | number;
  previsto_para: string | null;
  observacao: string | null;
  criado_em: string;
  encerrado_em: string | null;
  encerrado_motivo: string | null;
  obra: { nome: string } | null;
  fornecedor: { nome: string } | null;
  entregas: LinhaEntrega[] | null;
}
interface LinhaTanque {
  id: string;
  codigo: string;
  usina_id: string;
  ligante_id: string;
}

export type LeituraContas = { ok: true; contas: ContaVista[] } | { ok: false; indisponivel: boolean; error: string };

const TABELA_AUSENTE = new Set(["42P01", "PGRST205"]);

function entregaVista(e: LinhaEntrega): EntregaVista {
  // A chegada que vale é a de maior número; as anteriores ficam como histórico no banco.
  const ultima = [...(e.recebimentos ?? [])].sort((a, b) => b.numero - a.numero)[0] ?? null;
  const recebimento: RecebimentoVista | null = ultima && {
    numero: ultima.numero,
    pesoT: Number(ultima.peso_t),
    anulado: ultima.anulado,
    notaNumero: ultima.nota_numero,
    tanqueId: ultima.tanque_id,
    chegouEm: ultima.chegou_em,
    motivoCorrecao: ultima.motivo_correcao,
  };
  const entrada: EntregaEntrada = { previstaT: Number(e.prevista_t), cancelada: e.cancelada_em !== null, recebimento: recebimento && { pesoT: recebimento.pesoT, anulado: recebimento.anulado } };
  return {
    id: e.id,
    previstaT: entrada.previstaT,
    criadaEm: e.criado_em,
    canceladaEm: e.cancelada_em,
    canceladaMotivo: e.cancelada_motivo,
    situacao: situacaoEntrega(entrada),
    recebimento,
  };
}

const paraEntrada = (e: EntregaVista): EntregaEntrada => ({
  previstaT: e.previstaT,
  cancelada: e.situacao === "cancelada",
  recebimento: e.recebimento && { pesoT: e.recebimento.pesoT, anulado: e.recebimento.anulado },
});

function pedidoVisto(p: LinhaPedido): PedidoVista {
  const entregas = [...(p.entregas ?? [])].sort((a, b) => a.criado_em.localeCompare(b.criado_em)).map(entregaVista);
  const quantidadeT = Number(p.quantidade_t);
  const resumo = resumoPedido({
    quantidadeT,
    encerrado: p.encerrado_em !== null,
    entregas: entregas.map(paraEntrada),
  });
  return {
    id: p.id,
    numero: p.numero,
    obraId: p.obra_id,
    obraNome: p.obra?.nome ?? "",
    fornecedorNome: p.fornecedor?.nome ?? "",
    quantidadeT,
    previstoPara: p.previsto_para,
    observacao: p.observacao,
    criadoEm: p.criado_em,
    encerradoEm: p.encerrado_em,
    encerradoMotivo: p.encerrado_motivo,
    entregas,
    ...resumo,
  };
}

const MSG_OPCOES = "Não foi possível carregar as opções do pedido. Atualize a página.";

/** Usinas ativas com as obras que atendem, ligantes e fornecedores ativos: o que o formulário de novo pedido escolhe. */
export async function lerOpcoesPedido(): Promise<{ ok: true } & OpcoesPedido | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const ler = <T>(montar: () => unknown, ordem: Parameters<typeof lerPaginado>[1]) => lerPaginado<T>(montar as () => ConsultaPaginavel, ordem);
  const [usinas, ligantes, fornecedores] = await Promise.all([
    ler<{ id: string; nome: string; usina_obra: { obra: { id: string; nome: string } | null }[] | null }>(
      () => supabase.from("usina").select("id, nome, usina_obra(obra:obra(id, nome))").is("excluido_em", null).eq("ativo", true),
      ["nome", "id"]
    ),
    ler<{ id: string; nome: string }>(() => supabase.from("ligante").select("id, nome").eq("ativo", true), ["nome", "id"]),
    ler<{ id: string; nome: string }>(() => supabase.from("fornecedor").select("id, nome").eq("ativo", true), ["nome", "id"]),
  ]);
  if (!usinas.ok || !ligantes.ok || !fornecedores.ok) {
    logger.warn({ err: [usinas, ligantes, fornecedores].find((r) => !r.ok) }, "[ligante_conta.lerOpcoesPedido]");
    return { ok: false, error: MSG_OPCOES };
  }
  return {
    ok: true,
    usinas: usinas.rows.map((u) => ({
      id: u.id,
      nome: u.nome,
      obras: (u.usina_obra ?? []).flatMap((x) => (x.obra ? [x.obra] : [])),
    })),
    ligantes: ligantes.rows,
    fornecedores: fornecedores.rows,
  };
}

/**
 * Contas de ligante da sessão (todas, ou uma), com pedidos, entregas e situação derivada. Sem as tabelas no banco:
 * `indisponivel`, sem quebrar a tela. Outro erro nunca vira lista vazia.
 */
export async function lerContas(contaId?: string): Promise<LeituraContas> {
  const supabase = await createServerClient();
  const falha = (erro: unknown): LeituraContas => {
    const codigo = (erro as { code?: string } | null)?.code;
    if (codigo && TABELA_AUSENTE.has(codigo)) return { ok: false, indisponivel: true, error: MSG_INDISPONIVEL };
    logger.warn({ err: erro }, "[ligante_conta.lerContas]");
    return { ok: false, indisponivel: false, error: MSG_LEITURA };
  };

  const contas = await lerPaginado<LinhaConta>(() => {
    const q = supabase.from("ligante_conta").select("id, usina_id, ligante_id, minimo_t, usina:usina(nome), ligante:ligante(nome, codigo)");
    return (contaId ? q.eq("id", contaId) : q) as unknown as ConsultaPaginavel;
  }, ["id"]);
  if (!contas.ok) return falha(contas.error);

  const pedidos = await lerPaginado<LinhaPedido>(() => {
    const q = supabase
      .from("ligante_pedido")
      .select(
        "id, numero, conta_id, obra_id, quantidade_t, previsto_para, observacao, criado_em, encerrado_em, encerrado_motivo, obra:obra(nome), fornecedor:fornecedor(nome), entregas:ligante_entrega(id, prevista_t, criado_em, cancelada_em, cancelada_motivo, recebimentos:ligante_recebimento(numero, peso_t, anulado, nota_numero, tanque_id, chegou_em, motivo_correcao))"
      );
    return (contaId ? q.eq("conta_id", contaId) : q) as unknown as ConsultaPaginavel;
  }, ["numero"]);
  if (!pedidos.ok) return falha(pedidos.error);

  const tanques = await lerPaginado<LinhaTanque>(
    () => supabase.from("tanque_ligante").select("id, codigo, usina_id, ligante_id").eq("ativo", true) as unknown as ConsultaPaginavel,
    ["codigo", "id"]
  );
  if (!tanques.ok) return falha(tanques.error);

  const vistas = contas.rows
    .map((c): ContaVista => {
      const meusPedidos = pedidos.rows.filter((p) => p.conta_id === c.id).map(pedidoVisto).sort((a, b) => b.numero - a.numero);
      return {
        id: c.id,
        usinaId: c.usina_id,
        usinaNome: c.usina?.nome ?? "Usina excluída",
        liganteId: c.ligante_id,
        liganteNome: c.ligante?.nome ?? "",
        minimoT: c.minimo_t === null ? null : Number(c.minimo_t),
        aCaminhoT: somaACaminho(meusPedidos.flatMap((p) => p.entregas.map(paraEntrada))),
        tanques: tanques.rows.filter((t) => t.usina_id === c.usina_id && t.ligante_id === c.ligante_id).map((t) => ({ id: t.id, codigo: t.codigo })),
        pedidos: meusPedidos,
      };
    })
    .sort((a, b) => a.usinaNome.localeCompare(b.usinaNome, "pt-BR") || a.liganteNome.localeCompare(b.liganteNome, "pt-BR"));
  return { ok: true, contas: vistas };
}
