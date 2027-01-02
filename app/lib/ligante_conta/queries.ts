import "server-only";
import { classificarErroBanco, mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";
import { lerPaginado, type ConsultaPaginavel } from "@/lib/db/paginar";
import { pedidoEmAberto, resumoPedido, situacaoEntrega, somaACaminho } from "@/lib/domain/ligante/pedido";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import {
  EXTRATO_POR_PAGINA,
  type CalculoValores,
  type ChegadaValores,
  type ConsumoObraVista,
  type ContaVista,
  type CorrecaoValores,
  type DecisaoMedicao,
  type EntregaVista,
  type MedicaoValores,
  type MovimentoVista,
  type OpcoesPedido,
  type PedidoEmAberto,
  type PedidoValores,
  type PedidoVista,
  type PeriodoExtrato,
  type RecebimentoVista,
  type SaidaDiretaValores,
  type SaldoVista,
  type TanqueCalculado,
} from "./schema";

/**
 * Conta de ligante: pedido e chegada (migration 0249), saldo, extrato, medição e saída direta (0250), decisão da diferença (0251), correção pela temperatura (0253), série da nota e conta sem pedido (0255). Pedido e chegada
 * se leem por SELECT (a RLS recorta pelo alcance da sessão); saldo e extrato, pelas funções do banco, que recortam igual;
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
 * Frases que as funções da 0249, da 0250, da 0251, da 0253, da 0255 e da 0275 (pedido e chegada) escrevem (já em português, para a tela). Só estas passam como estão, e só com um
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
  "A série da nota pode ter até 10 caracteres.",
  "Esta nota já foi recebida nesta usina.",
  "O tanque precisa ser ativo, da mesma usina e do mesmo ligante da conta.",
  "Usina não encontrada.",
  "Só o gestor ou o administrador faz pedido de ligante desta usina.",
  "Só o gestor ou o administrador abre a conta de ligante desta usina.",
  "Escolha um ligante ativo do cadastro.",
  "Escolha um fornecedor ativo do cadastro.",
  "Este fornecedor não está homologado para ligante. Só o administrador da empresa homologa fornecedor.",
  "A série digitada não é a da nota ligada a esta entrega.",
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
  "A primeira medição abre a conta: só o gestor ou o administrador registra.",
  "Informe a hora da medição: ela não pode ser no futuro.",
  "Já existe medição nesta hora ou depois dela. Confira a data e a hora.",
  "Informe o total medido, em toneladas.",
  "Informe a medição de todos os tanques deste ligante.",
  "Confira o volume, a temperatura e as toneladas de cada tanque.",
  "Informe as toneladas que saíram, maior que zero.",
  "Informe a hora da saída: ela não pode ser no futuro.",
  "A saída direta precisa ser depois da medição que abriu a conta: aquela medição já desconta o que saiu antes.",
  "Saída direta não encontrada.",
  "Só o gestor ou o administrador anula a saída direta.",
  "Esta saída direta já foi anulada.",
  "Medição não encontrada.",
  "Só o gestor ou o administrador decide a diferença da medição.",
  "Escolha ajustar ou manter o saldo.",
  "Esta medição já foi anulada.",
  "A diferença desta medição já foi decidida. Para refazer, anule a medição e registre outra.",
  "Esta medição já não é a última. Atualize a página.",
  "Esta medição abriu a conta: não há diferença a decidir.",
  "A diferença mudou desde que a tela abriu. Atualize a página e confira.",
  "Só o gestor ou o administrador anula a medição.",
  "A densidade a 20 °C deve ficar entre 900 e 1.100 kg/m³.",
  "Cadastre o tanque deste ligante na usina: o sistema calcula as toneladas pelo volume e pela temperatura.",
  "A medição que abre a conta precisa das toneladas. Confira a densidade a 20 °C e a temperatura do tanque.",
  "Esta medição ficou sem toneladas: não há diferença a decidir.",
];

/** SQLSTATE que as funções da 0249, da 0250, da 0251, da 0253 e da 0255 usam para escrever a própria frase. */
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

/** Abre a conta sem pedido; se ela já existe, o banco devolve a que há. */
export async function abrirConta(v: { usinaId: string; liganteId: string }): Promise<{ ok: true; id: string } | Recusa> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("ligante_conta_abrir", { p_usina: v.usinaId, p_ligante: v.liganteId });
  if (!error) return { ok: true, id: data as string };
  logger.warn({ err: error }, "[ligante_conta.abrirConta]");
  return recusa(error);
}

export const marcarACaminho = (v: { pedidoId: string; toneladas: number }) => chamar("ligante_entrega_despachar", { p_pedido: v.pedidoId, p_t: v.toneladas });
export const encerrarPedido = (v: { pedidoId: string; motivo: string }) => chamar("ligante_pedido_encerrar", { p_pedido: v.pedidoId, p_motivo: v.motivo });
export const cancelarEntrega = (v: { entregaId: string; motivo: string }) => chamar("ligante_entrega_cancelar", { p_entrega: v.entregaId, p_motivo: v.motivo });
export const definirMinimo = (v: { contaId: string; toneladas: number | null }) => chamar("ligante_conta_minimo", { p_conta: v.contaId, p_t: v.toneladas });

export function confirmarChegada(v: ChegadaValores): Promise<Resultado> {
  const dados = { p_peso: v.peso, p_nota_numero: v.notaNumero, p_nota_id: null, p_tanque: v.tanqueId, p_chegou_em: v.chegouEm, p_densidade: v.densidade20, p_serie: v.notaSerie };
  return v.alvo === "entrega"
    ? chamar("ligante_receber", { p_entrega: v.id, ...dados })
    : chamar("ligante_receber_do_pedido", { p_pedido: v.id, ...dados });
}

export function corrigirChegada(v: CorrecaoValores): Promise<Resultado> {
  return chamar("ligante_recebimento_corrigir", {
    p_entrega: v.entregaId, p_peso: v.peso, p_nota_numero: v.notaNumero, p_nota_id: null, p_tanque: v.tanqueId, p_chegou_em: v.chegouEm, p_anular: false, p_motivo: v.motivo, p_densidade: v.densidade20, p_serie: v.notaSerie,
  });
}

export const anularChegada = (v: { entregaId: string; motivo: string }) =>
  chamar("ligante_recebimento_corrigir", {
    p_entrega: v.entregaId, p_peso: null, p_nota_numero: null, p_nota_id: null, p_tanque: null, p_chegou_em: null, p_anular: true, p_motivo: v.motivo,
  });

export function medirTanque(v: MedicaoValores): Promise<Resultado> {
  return chamar("ligante_medir", {
    p_conta: v.contaId,
    p_medido_em: v.medidoEm,
    p_tanques: v.tanques.map((t) => ({ tanque_id: t.tanqueId, volume_m3: t.volume, temperatura_c: t.temperatura, t: t.toneladas })),
    p_total: v.total,
    p_obs: v.observacao,
  });
}

interface ItemCalculado {
  tanque_id: string;
  t: number | null;
  fator?: number | null;
  volume_20_m3?: number | null;
  densidade_20?: number | null;
  densidade_origem?: TanqueCalculado["origem"];
  tabela?: TanqueCalculado["tabela"];
  motivo_sem_t?: TanqueCalculado["motivoSemT"];
}

/** Prévia da medição: a mesma conta que o banco faz ao gravar, sem gravar. */
export async function calcularMedicao(v: CalculoValores): Promise<{ ok: true; tanques: TanqueCalculado[] } | Recusa> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("ligante_medicao_calcular", {
    p_conta: v.contaId,
    p_medido_em: v.medidoEm,
    p_tanques: v.tanques.map((t) => ({ tanque_id: t.tanqueId, volume_m3: t.volume, temperatura_c: t.temperatura })),
  });
  if (error) {
    logger.warn({ err: error }, "[ligante_conta.calcularMedicao]");
    return recusa(error);
  }
  return {
    ok: true,
    tanques: ((data ?? []) as ItemCalculado[]).map((i) => ({
      tanqueId: i.tanque_id,
      t: i.t,
      fator: i.fator ?? null,
      volume20M3: i.volume_20_m3 ?? null,
      densidade20: i.densidade_20 ?? null,
      origem: i.densidade_origem ?? null,
      tabela: i.tabela ?? null,
      motivoSemT: i.motivo_sem_t ?? null,
    })),
  };
}

export const registrarSaidaDireta = (v: SaidaDiretaValores) =>
  chamar("ligante_saida_direta_registrar", { p_conta: v.contaId, p_obra: v.obraId, p_t: v.toneladas, p_saiu_em: v.saiuEm, p_obs: v.observacao });
export const anularSaidaDireta = (v: { saidaId: string; motivo: string }) => chamar("ligante_saida_direta_anular", { p_saida: v.saidaId, p_motivo: v.motivo });
export const decidirMedicao = (v: { medicaoId: string; decisao: DecisaoMedicao; diferencaT: number; motivo: string }) =>
  chamar("ligante_medicao_decidir", { p_medicao: v.medicaoId, p_decisao: v.decisao, p_diferenca: v.diferencaT, p_motivo: v.motivo });
export const anularMedicao = (v: { medicaoId: string; motivo: string }) => chamar("ligante_medicao_anular", { p_medicao: v.medicaoId, p_motivo: v.motivo });

const TABELA_DO_ALVO = {
  pedidoId: "ligante_pedido",
  entregaId: "ligante_entrega",
  saidaId: "ligante_saida_direta",
  medicaoId: "ligante_medicao",
  contaId: "ligante_conta",
} as const;

/** Usina do pedido, da entrega, da saída direta, da medição ou da conta, lida com a sessão (a RLS esconde o que ela não alcança). Não achou ou deu erro: null. */
export async function usinaDoAlvo(
  alvo: { pedidoId: string } | { entregaId: string } | { saidaId: string } | { medicaoId: string } | { contaId: string }
): Promise<string | null> {
  const supabase = await createServerClient();
  const [chave, id] = Object.entries(alvo)[0] as [keyof typeof TABELA_DO_ALVO, string];
  const { data, error } = await supabase
    .from(TABELA_DO_ALVO[chave])
    .select(chave === "contaId" ? "usina_id" : "conta:ligante_conta(usina_id)")
    .eq("id", id)
    .maybeSingle();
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
  ligante: { nome: string; codigo: string | null; categoria: string } | null;
}
interface LinhaRecebimento {
  numero: number;
  peso_t: string | number;
  anulado: boolean;
  nota_numero: string | null;
  nota_serie: string | null;
  tanque_id: string | null;
  chegou_em: string;
  densidade_20_kgm3: string | number | null;
}
interface LinhaEntrega {
  id: string;
  prevista_t: string | number;
  criado_em: string;
  cancelada_em: string | null;
  nota_fiscal_id: string | null;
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

type LeituraContas = { ok: true; contas: ContaVista[] } | { ok: false; indisponivel: boolean; error: string };

/** Tabela ou função que este banco ainda não tem. */
export const BANCO_ANTIGO = new Set(["42P01", "PGRST205", "42883", "PGRST202"]);

type Numerico = string | number | null;
const num = (v: Numerico): number | null => (v === null ? null : Number(v));

interface LinhaSaldo {
  conta_id: string;
  aberta_em: string | null;
  saldo_t: Numerico;
  ultima_medicao_id: string | null;
  ultima_medicao_em: string | null;
  ultima_medicao_t: Numerico;
  teorico_na_medicao_t: Numerico;
  diferenca_t: Numerico;
  decisao: DecisaoMedicao | null;
  decidido_em: string | null;
  massa_sem_desconto_t: Numerico;
}

function saldoVisto(s: LinhaSaldo | undefined): SaldoVista | null {
  if (!s?.aberta_em || s.saldo_t === null) return null;
  return {
    saldoT: Number(s.saldo_t),
    ultima:
      s.ultima_medicao_id && s.ultima_medicao_em
        ? {
            id: s.ultima_medicao_id,
            em: s.ultima_medicao_em,
            t: num(s.ultima_medicao_t),
            teoricoT: num(s.teorico_na_medicao_t),
            diferencaT: num(s.diferenca_t),
            decisao: s.decisao,
            decididoEm: s.decidido_em,
          }
        : null,
    massaSemDescontoT: Number(s.massa_sem_desconto_t ?? 0),
  };
}

function entregaVista(e: LinhaEntrega): EntregaVista {
  // A chegada que vale é a de maior número; as anteriores ficam como histórico no banco.
  const ultima = [...(e.recebimentos ?? [])].sort((a, b) => b.numero - a.numero)[0] ?? null;
  const recebimento: RecebimentoVista | null = ultima && {
    numero: ultima.numero,
    pesoT: Number(ultima.peso_t),
    anulado: ultima.anulado,
    notaNumero: ultima.nota_numero,
    notaSerie: ultima.nota_serie,
    tanqueId: ultima.tanque_id,
    chegouEm: ultima.chegou_em,
    densidade20: num(ultima.densidade_20_kgm3),
  };
  return {
    id: e.id,
    previstaT: Number(e.prevista_t),
    situacao: situacaoEntrega({ cancelada: e.cancelada_em !== null, recebimento }),
    recebimento,
    comNota: Boolean(e.nota_fiscal_id),
  };
}

function pedidoVisto(p: LinhaPedido): PedidoVista {
  const entregas = [...(p.entregas ?? [])].sort((a, b) => a.criado_em.localeCompare(b.criado_em)).map(entregaVista);
  const quantidadeT = Number(p.quantidade_t);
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
    ...resumoPedido({ quantidadeT, encerrado: p.encerrado_em !== null, entregas }),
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
    ler<{ id: string; nome: string }>(
      () => supabase.from("fornecedor").select("id, nome").eq("ativo", true).eq("homologado_ligante", true),
      ["nome", "id"]
    ),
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

const MSG_PEDIDOS_EM_ABERTO = "Não foi possível carregar os pedidos em aberto. Atualize a página.";

interface LinhaPedidoEmAberto {
  id: string;
  numero: number;
  obra_id: string;
  fornecedor_id: string;
  quantidade_t: string | number;
  encerrado_em: string | null;
  fornecedor: { nome: string; ativo: boolean; homologado_ligante: boolean } | null;
  conta: { usina_id: string; ligante_id: string; usina: { nome: string } | null; ligante: { nome: string } | null } | null;
  entregas: LinhaEntrega[] | null;
}

/**
 * Pedidos em aberto da obra, de fornecedor ativo e homologado, para ligar uma nota fiscal. `fornecedorIds` limita aos fornecedores do CNPJ do emitente
 * (lista vazia: nenhum pedido). Erro de leitura nunca vira lista vazia.
 */
export async function lerPedidosEmAberto(
  obraId: string,
  fornecedorIds?: readonly string[]
): Promise<{ ok: true; pedidos: PedidoEmAberto[] } | { ok: false; error: string }> {
  if (fornecedorIds && fornecedorIds.length === 0) return { ok: true, pedidos: [] };
  const supabase = await createServerClient();
  const r = await lerPaginado<LinhaPedidoEmAberto>(() => {
    const q = supabase
      .from("ligante_pedido")
      .select(
        "id, numero, obra_id, fornecedor_id, quantidade_t, encerrado_em, fornecedor:fornecedor(nome, ativo, homologado_ligante), conta:ligante_conta(usina_id, ligante_id, usina:usina(nome), ligante:ligante(nome)), entregas:ligante_entrega(id, prevista_t, criado_em, cancelada_em, nota_fiscal_id, recebimentos:ligante_recebimento(numero, peso_t, anulado, nota_numero, nota_serie, tanque_id, chegou_em, densidade_20_kgm3))"
      )
      .eq("obra_id", obraId)
      .is("encerrado_em", null);
    return (fornecedorIds ? q.in("fornecedor_id", [...fornecedorIds]) : q) as unknown as ConsultaPaginavel;
  }, ["numero", "id"]);
  if (!r.ok) {
    logger.warn({ err: r.error }, "[ligante_conta.lerPedidosEmAberto]");
    return { ok: false, error: MSG_PEDIDOS_EM_ABERTO };
  }
  const pedidos = r.rows.flatMap((p): PedidoEmAberto[] => {
    // A RLS e o filtro já recortam; conferir de novo aqui impede que o mock ou uma leitura larga deixe passar pedido alheio.
    if (p.obra_id !== obraId || !p.fornecedor?.ativo || !p.fornecedor.homologado_ligante || !p.conta) return [];
    if (fornecedorIds && !fornecedorIds.includes(p.fornecedor_id)) return [];
    const entregas = (p.entregas ?? []).map(entregaVista);
    const quantidadeT = Number(p.quantidade_t);
    const resumo = resumoPedido({ quantidadeT, encerrado: p.encerrado_em !== null, entregas });
    if (!pedidoEmAberto({ encerrado: p.encerrado_em !== null, quantidadeT, recebidoT: resumo.recebidoT })) return [];
    return [
      {
        id: p.id,
        numero: p.numero,
        obraId: p.obra_id,
        fornecedorId: p.fornecedor_id,
        fornecedorNome: p.fornecedor.nome,
        usinaId: p.conta.usina_id,
        usinaNome: p.conta.usina?.nome ?? "Usina excluída",
        liganteId: p.conta.ligante_id,
        liganteNome: p.conta.ligante?.nome ?? "",
        quantidadeT,
        recebidoT: resumo.recebidoT,
        aCaminhoT: resumo.aCaminhoT,
        faltaT: resumo.faltaT,
        situacao: resumo.situacao,
        aCaminhoSemNota: entregas.some((e) => e.situacao === "a_caminho" && !e.comNota),
      },
    ];
  });
  return { ok: true, pedidos: pedidos.sort((a, b) => a.numero - b.numero) };
}

/**
 * Contas de ligante da sessão (todas, ou uma), com saldo, pedidos, entregas e situação derivada. Banco sem as tabelas ou funções:
 * `indisponivel`, sem quebrar a tela. Outro erro nunca vira lista vazia.
 */
export async function lerContas(contaId?: string): Promise<LeituraContas> {
  const supabase = await createServerClient();
  const falha = (erro: unknown): LeituraContas => {
    const codigo = (erro as { code?: string } | null)?.code;
    if (codigo && BANCO_ANTIGO.has(codigo)) return { ok: false, indisponivel: true, error: MSG_INDISPONIVEL };
    logger.warn({ err: erro }, "[ligante_conta.lerContas]");
    return { ok: false, indisponivel: false, error: MSG_LEITURA };
  };

  const contas = await lerPaginado<LinhaConta>(() => {
    const q = supabase.from("ligante_conta").select("id, usina_id, ligante_id, minimo_t, usina:usina(nome), ligante:ligante(nome, codigo, categoria)");
    return (contaId ? q.eq("id", contaId) : q) as unknown as ConsultaPaginavel;
  }, ["id"]);
  if (!contas.ok) return falha(contas.error);

  const saldos = await supabase.rpc("ligante_contas");
  if (saldos.error) return falha(saldos.error);
  const saldoDe = new Map(((saldos.data ?? []) as LinhaSaldo[]).map((s) => [s.conta_id, s]));

  const pedidos = await lerPaginado<LinhaPedido>(() => {
    const q = supabase
      .from("ligante_pedido")
      .select(
        "id, numero, conta_id, obra_id, quantidade_t, previsto_para, observacao, criado_em, encerrado_em, encerrado_motivo, obra:obra(nome), fornecedor:fornecedor(nome), entregas:ligante_entrega(id, prevista_t, criado_em, cancelada_em, nota_fiscal_id, recebimentos:ligante_recebimento(numero, peso_t, anulado, nota_numero, nota_serie, tanque_id, chegou_em, densidade_20_kgm3))"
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
        digitaToneladas: c.ligante?.categoria === "asfalto_diluido",
        minimoT: c.minimo_t === null ? null : Number(c.minimo_t),
        aCaminhoT: somaACaminho(meusPedidos.flatMap((p) => p.entregas)),
        tanques: tanques.rows.filter((t) => t.usina_id === c.usina_id && t.ligante_id === c.ligante_id).map((t) => ({ id: t.id, codigo: t.codigo })),
        pedidos: meusPedidos,
        saldo: saldoVisto(saldoDe.get(c.id)),
      };
    })
    .sort((a, b) => a.usinaNome.localeCompare(b.usinaNome, "pt-BR") || a.liganteNome.localeCompare(b.liganteNome, "pt-BR"));
  return { ok: true, contas: vistas };
}

const MSG_EXTRATO = "Não foi possível carregar o extrato. Atualize a página.";

interface LinhaExtrato {
  quando: string;
  tipo: MovimentoVista["tipo"];
  ref_id: string;
  t: Numerico;
  saldo_t: Numerico;
  obra_id: string | null;
  obra_nome: string | null;
  outra_concessao: boolean | null;
  lote_codigo: string | null;
  massa_t: Numerico;
  teor_pct: Numerico;
  laboratorio: MovimentoVista["laboratorio"];
  laboratorio_t: Numerico;
  nota_numero: string | null;
  pedido_numero: number | null;
  tanque_codigo: string | null;
  medido_t: Numerico;
  teorico_t: Numerico;
  decisao: DecisaoMedicao | null;
  detalhe: string | null;
  total: number | string;
}

/** Extrato da conta, do mais novo para o mais velho. `total` conta o período todo; página além do fim volta vazia, com total zero. */
export async function lerExtrato(
  contaId: string,
  { de, ate, pagina }: PeriodoExtrato & { pagina: number }
): Promise<{ ok: true; movimentos: MovimentoVista[]; total: number } | Recusa> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("ligante_extrato", {
    p_conta: contaId,
    p_de: de,
    p_ate: ate,
    p_limite: EXTRATO_POR_PAGINA,
    p_deslocamento: (pagina - 1) * EXTRATO_POR_PAGINA,
  });
  if (error) {
    logger.warn({ err: error }, "[ligante_conta.lerExtrato]");
    return { ok: false, error: MSG_EXTRATO };
  }
  const linhas = (data ?? []) as LinhaExtrato[];
  return {
    ok: true,
    total: Number(linhas[0]?.total ?? 0),
    movimentos: linhas.map((l) => ({
      quando: l.quando,
      tipo: l.tipo,
      refId: l.ref_id,
      t: num(l.t),
      saldoT: Number(l.saldo_t),
      obraId: l.obra_id,
      obraNome: l.obra_nome,
      outraConcessao: l.outra_concessao === true,
      loteCodigo: l.lote_codigo,
      massaT: num(l.massa_t),
      teorPct: num(l.teor_pct),
      laboratorio: l.laboratorio,
      laboratorioT: num(l.laboratorio_t),
      notaNumero: l.nota_numero,
      pedidoNumero: l.pedido_numero,
      tanqueCodigo: l.tanque_codigo,
      medidoT: num(l.medido_t),
      teoricoT: num(l.teorico_t),
      decisao: l.decisao,
      detalhe: l.detalhe,
    })),
  };
}

export async function lerConsumoObra(contaId: string, { de, ate }: PeriodoExtrato): Promise<{ ok: true; obras: ConsumoObraVista[] } | Recusa> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("ligante_consumo_obra", { p_conta: contaId, p_de: de, p_ate: ate });
  if (error) {
    logger.warn({ err: error }, "[ligante_conta.lerConsumoObra]");
    return { ok: false, error: MSG_EXTRATO };
  }
  const linhas = (data ?? []) as { obra_id: string; obra_nome: string; outra_concessao: boolean | null; t: string | number }[];
  return { ok: true, obras: linhas.map((l) => ({ obraId: l.obra_id, obraNome: l.obra_nome, outraConcessao: l.outra_concessao === true, t: Number(l.t) })) };
}

/** Obras da usina que a sessão vê: as que podem receber saída direta. Nulo = não foi possível ler. */
export async function obrasDaUsina(usinaId: string): Promise<{ id: string; nome: string }[] | null> {
  const supabase = await createServerClient();
  const r = await lerPaginado<{ obra: { id: string; nome: string; excluido_em: string | null } | null }>(
    () => supabase.from("usina_obra").select("obra:obra(id, nome, excluido_em)").eq("usina_id", usinaId) as unknown as ConsultaPaginavel,
    ["obra_id"]
  );
  if (!r.ok) {
    logger.warn({ err: r.error }, "[ligante_conta.obrasDaUsina]");
    return null;
  }
  return r.rows
    .flatMap(({ obra }) => (obra && !obra.excluido_em ? [{ id: obra.id, nome: obra.nome }] : []))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}
