import "server-only";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { urlDaAplicacao } from "@/lib/app-url";
import {
  FE_CODES_CONCRETO,
  STATUS_FICHA_ABERTA,
  codigoCilindro,
  etiquetaCilindro,
  opcoesDeLigacao,
  valoresParaFicha,
  type EtiquetaCilindroDados,
  type MoldagemEtiqueta,
  type PosicaoFicha,
  type ValoresParaFicha,
} from "@/lib/domain/concreto/moldagem";
import { divergenciasDoCilindro, type Divergencia, type RegistroHistorico, type ValoresGravadosNaFicha } from "@/lib/domain/concreto/divergencia";

/**
 * Moldagem de concreto e cilindros (migration 0234). Tudo pelo client com RLS: o banco decide quem cria (quem escreve na
 * concessão), quem liga o cilindro à ficha (quem pode preencher a ficha, o laboratório incluído) e o que trava. Erro do banco é
 * classificado por SQLSTATE (`classificarErroBanco`); o módulo só escolhe a frase.
 */

const MSG_CRIAR: MensagensErroBanco = {
  rls: "Seu papel nesta concessão não tem permissão para cadastrar moldagem.",
  checagem: "Confira os dados da moldagem: peça, data, fck e as idades dos cilindros (de 1 a 50).",
  sessao: "Entre de novo no sistema para cadastrar.",
  funcao_inexistente: "O cadastro de moldagem ainda não está disponível neste banco. Peça a atualização do banco.",
  padrao: "Não foi possível cadastrar a moldagem. Tente de novo.",
};

const MSG_LIGAR: MensagensErroBanco = {
  rls: "Você não tem permissão para ligar este cilindro a esta ficha.",
  checagem:
    "Este cilindro não pode ir para esta ficha. A ficha precisa ser de rompimento de concreto, da mesma obra e aberta, e os cilindros dela são da mesma moldagem e da mesma idade.",
  duplicado: "Esta posição da ficha já tem um cilindro.",
  sessao: "Entre de novo no sistema para ligar.",
  padrao: "Não foi possível ligar o cilindro à ficha. Tente de novo.",
};

const MSG_SOLTAR: MensagensErroBanco = {
  rls: "Você não tem permissão para desligar este cilindro da ficha.",
  checagem: "Este cilindro não pode ser desligado: a ficha dele já foi decidida (validada, reprovada ou repetida).",
  sessao: "Entre de novo no sistema para desligar o cilindro.",
  padrao: "Não foi possível desligar o cilindro da ficha. Tente de novo.",
};

const MSG_CORRIGIR: MensagensErroBanco = {
  rls: "Seu papel nesta concessão não tem permissão para corrigir a moldagem.",
  checagem:
    "Não foi possível corrigir: confira os campos e o motivo, mude pelo menos um dado e lembre que a moldagem cancelada não se corrige. Se há cilindros ligados à mesma ficha, corrija a idade dos dois juntos.",
  sessao: "Entre de novo no sistema para corrigir.",
  funcao_inexistente: "A correção de moldagem ainda não está disponível neste banco. Peça a atualização do banco.",
  padrao: "Não foi possível corrigir a moldagem. Atualize a página e tente de novo.",
};

const MSG_CANCELAR: MensagensErroBanco = {
  rls: "Só o gestor da obra ou o administrador pode cancelar a moldagem.",
  checagem:
    "Não foi possível cancelar: se há cilindro ligado a uma ficha, desligue o cilindro da ficha antes de cancelar a moldagem. Moldagem já cancelada não se cancela de novo.",
  sessao: "Entre de novo no sistema para cancelar.",
  funcao_inexistente: "O cancelamento de moldagem ainda não está disponível neste banco. Peça a atualização do banco.",
  padrao: "Não foi possível cancelar a moldagem. Atualize a página e tente de novo.",
};

const MSG_LEITURA = "Não foi possível carregar as moldagens. Atualize a página.";
const MSG_LEITURA_FICHAS = "Não foi possível carregar as fichas abertas desta obra. Atualize a página.";
/** Quantas fichas abertas a escolha oferece (as mais novas). */
const LIMITE_FICHAS = 100;
const NAO_ACHOU = "Cilindro não encontrado.";

export interface MoldagemEntrada {
  projetoId: string;
  obraId: string;
  peca: string;
  dataMoldagem: string;
  horaMoldagem: string | null;
  fckMpa: number;
  notaFiscal: string | null;
  observacao: string | null;
  idades: number[];
}

export type ResultadoCriar = { ok: true; id: string; codigo: string } | { ok: false; error: string };

/** Cria a moldagem e os cilindros numa transação só (função do banco). */
export async function criarMoldagem(e: MoldagemEntrada): Promise<ResultadoCriar> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("concreto_criar_moldagem", {
    p_projeto: e.projetoId,
    p_obra: e.obraId,
    p_peca: e.peca,
    p_data_moldagem: e.dataMoldagem,
    p_hora_moldagem: e.horaMoldagem,
    p_fck_mpa: e.fckMpa,
    p_nota_fiscal: e.notaFiscal,
    p_observacao: e.observacao,
    p_idades: e.idades,
  });
  if (error) {
    logger.warn({ err: error }, "[concreto.criarMoldagem]");
    return { ok: false, error: mensagemErroBanco(error, MSG_CRIAR) };
  }
  const linha = data as { id?: string; codigo?: string } | null;
  if (!linha?.id || !linha.codigo) return { ok: false, error: MSG_CRIAR.padrao };
  return { ok: true, id: linha.id, codigo: linha.codigo };
}

export interface CorrecaoEntrada extends Omit<MoldagemEntrada, "projetoId" | "obraId" | "idades"> {
  moldagemId: string;
  /** Idade de cada cilindro existente, pelo número dele. */
  idades: Record<string, number>;
  motivo: string;
}

/** Corrige o cadastro e anota o histórico numa transação só (função do banco, que confere papel, ligação e idades). */
export async function corrigirMoldagem(e: CorrecaoEntrada): Promise<ResultadoSimples> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("concreto_corrigir_moldagem", {
    p_moldagem: e.moldagemId,
    p_peca: e.peca,
    p_data_moldagem: e.dataMoldagem,
    p_hora_moldagem: e.horaMoldagem,
    p_fck_mpa: e.fckMpa,
    p_nota_fiscal: e.notaFiscal,
    p_observacao: e.observacao,
    p_idades: e.idades,
    p_motivo: e.motivo,
  });
  if (error) {
    logger.warn({ err: error }, "[concreto.corrigirMoldagem]");
    return { ok: false, error: mensagemErroBanco(error, MSG_CORRIGIR) };
  }
  return { ok: true };
}

/** Cancela a moldagem com motivo; o banco recusa se há cilindro ligado a ficha em andamento ou decidida. */
export async function cancelarMoldagem(moldagemId: string, motivo: string): Promise<ResultadoSimples> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("concreto_cancelar_moldagem", { p_moldagem: moldagemId, p_motivo: motivo });
  if (error) {
    logger.warn({ err: error }, "[concreto.cancelarMoldagem]");
    return { ok: false, error: mensagemErroBanco(error, MSG_CANCELAR) };
  }
  return { ok: true };
}

const COLUNAS_MOLDAGEM =
  "id, codigo, projeto_id, obra_id, peca_concretada, data_moldagem, hora_moldagem, fck_mpa, nota_fiscal, observacao, criado_em, cancelada_em, cancelada_por";
const COLUNAS_CILINDRO = "id, numero, idade_prevista_dias, data_prevista_rompimento, ficha_id, ficha_posicao";

export interface MoldagemLinha {
  id: string;
  codigo: string;
  projeto_id: string;
  obra_id: string;
  peca_concretada: string;
  data_moldagem: string;
  hora_moldagem: string | null;
  fck_mpa: number | string;
  nota_fiscal: string | null;
  observacao: string | null;
  criado_em: string;
  cancelada_em: string | null;
  cancelada_por: string | null;
}

export interface CilindroLinha {
  id: string;
  numero: number;
  idade_prevista_dias: number;
  data_prevista_rompimento: string;
  ficha_id: string | null;
  ficha_posicao: PosicaoFicha | null;
}

export type MoldagemComCilindros = MoldagemLinha & { concreto_cilindro: CilindroLinha[] };

/** Moldagem da lista, com o mínimo dos cilindros para contar quantos já têm ficha. */
export type MoldagemListada = MoldagemLinha & { concreto_cilindro: { id: string; ficha_id: string | null }[] };

/**
 * Moldagens não excluídas, as mais novas primeiro. Erro é erro, nunca lista vazia. Com `projetoId` nulo (o laboratório não tem
 * obra ativa) não filtra por concessão: a RLS já mostra só as da concessão dele.
 */
export async function listarMoldagens(
  projetoId: string | null,
  canceladas = false
): Promise<{ ok: true; moldagens: MoldagemListada[] } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  let q = supabase.from("concreto_moldagem").select(`${COLUNAS_MOLDAGEM}, concreto_cilindro(id, ficha_id)`);
  if (projetoId !== null) q = q.eq("projeto_id", projetoId);
  q = q.is("excluido_em", null);
  // A lista normal não mostra a cancelada (ela segue no banco, com o histórico); "Ver canceladas" mostra só elas.
  q = canceladas ? q.not("cancelada_em", "is", null) : q.is("cancelada_em", null);
  const { data, error } = await q
    .order("data_moldagem", { ascending: false })
    .order("codigo", { ascending: false });
  if (error) {
    logger.warn({ err: error }, "[concreto.listarMoldagens]");
    return { ok: false, error: MSG_LEITURA };
  }
  return { ok: true, moldagens: (data ?? []) as unknown as MoldagemListada[] };
}

/** Quantas moldagens canceladas a lista esconde (o número do link "Ver canceladas"). Erro de leitura: zero, sem link. */
export async function contarMoldagensCanceladas(projetoId: string | null): Promise<number> {
  const supabase = await createServerClient();
  let q = supabase.from("concreto_moldagem").select("id");
  if (projetoId !== null) q = q.eq("projeto_id", projetoId);
  const { data, error } = await q.is("excluido_em", null).not("cancelada_em", "is", null);
  if (error) {
    logger.warn({ err: error }, "[concreto.contarMoldagensCanceladas]");
    return 0;
  }
  return (data ?? []).length;
}

/** Nome de cada usuário (`app_user`), por id. Falha de leitura ou usuário que a RLS esconde: sem nome, a tela usa uma frase neutra. */
export async function nomesDosUsuarios(ids: readonly (string | null)[]): Promise<Record<string, string>> {
  const unicos = [...new Set(ids.filter((x): x is string => !!x))];
  if (unicos.length === 0) return {};
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("app_user").select("id, nome").in("id", unicos);
  if (error) logger.warn({ err: error }, "[concreto.nomesDosUsuarios]");
  const nomes: Record<string, string> = {};
  for (const u of (data ?? []) as { id: string; nome: string | null }[]) if (u.nome) nomes[u.id] = u.nome;
  return nomes;
}

/** Correções e cancelamento da moldagem, do mais novo ao mais antigo, com o nome de quem fez. Erro de leitura: lista vazia. */
export async function historicoDaMoldagem(moldagemId: string): Promise<RegistroHistorico[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("concreto_moldagem_historico")
    .select("tipo, motivo, antes, depois, feito_em, feito_por")
    .eq("moldagem_id", moldagemId)
    .order("feito_em", { ascending: false });
  if (error) {
    logger.warn({ err: error }, "[concreto.historicoDaMoldagem]");
    return [];
  }
  const linhas = (data ?? []) as unknown as RegistroHistorico[];
  const nomes = await nomesDosUsuarios(linhas.map((l) => l.feito_por));
  return linhas.map((l) => ({ ...l, feito_por: l.feito_por ? (nomes[l.feito_por] ?? null) : null }));
}

const numeroOuNulo = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** O que cada ficha (por id) guardou ao abrir pelo cilindro: status, data da moldagem, idade e fck. */
export async function valoresGravadosDasFichas(ids: readonly string[]): Promise<Record<string, ValoresGravadosNaFicha>> {
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return {};
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("ficha_en_saio").select("id, status, resultado_bruto, atributos").in("id", unicos);
  if (error) {
    logger.warn({ err: error }, "[concreto.valoresGravadosDasFichas]");
    return {};
  }
  const r: Record<string, ValoresGravadosNaFicha> = {};
  for (const f of (data ?? []) as unknown as {
    id: string;
    status: string;
    resultado_bruto: { data_moldagem?: unknown; idade_dias?: unknown } | null;
    atributos: { fck_projeto_mpa?: unknown } | null;
  }[]) {
    const d = f.resultado_bruto?.data_moldagem;
    r[f.id] = {
      status: f.status,
      data_moldagem: typeof d === "string" ? d : null,
      idade_dias: numeroOuNulo(f.resultado_bruto?.idade_dias),
      fck_mpa: numeroOuNulo(f.atributos?.fck_projeto_mpa),
    };
  }
  return r;
}

/** Resistência de cada ficha de compressão já calculada, para a curva no tempo. Erro de leitura: sem pontos. */
export async function rompimentosDasFichas(ids: readonly string[]): Promise<{ idadeDias: number; mpa: number; cimento: unknown }[]> {
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return [];
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select("resultado_bruto, resultado_calc, atributos")
    .in("id", unicos)
    .eq("fe_code", "FE07");
  if (error) {
    logger.warn({ err: error }, "[concreto.rompimentosDasFichas]");
    return [];
  }
  const linhas = (data ?? []) as unknown as Record<"resultado_bruto" | "resultado_calc" | "atributos", Record<string, unknown> | null>[];
  return linhas.flatMap((f) => {
    const idadeDias = numeroOuNulo(f.resultado_bruto?.idade_dias);
    const mpa = numeroOuNulo(f.resultado_calc?.fc_tensao_adotada_mpa);
    return idadeDias === null || mpa === null ? [] : [{ idadeDias, mpa, cimento: f.atributos?.classe_cimento }];
  });
}

/**
 * Avisos de divergência dos cilindros ligados a uma ficha, por id do cilindro: só os campos que uma correção do cadastro
 * mudou e que hoje diferem do que a ficha guardou. Qualquer erro de leitura: sem avisos (nunca aviso inventado).
 */
export async function divergenciasDaFicha(fichaId: string): Promise<Record<string, Divergencia[]>> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("concreto_cilindro")
    .select("id, numero, idade_prevista_dias, concreto_moldagem(id, data_moldagem, fck_mpa)")
    .eq("ficha_id", fichaId);
  if (error) {
    logger.warn({ err: error }, "[concreto.divergenciasDaFicha]");
    return {};
  }
  type Mold = { id: string; data_moldagem: string; fck_mpa: number | string };
  const cilindros = ((data ?? []) as unknown as { id: string; numero: number; idade_prevista_dias: number; concreto_moldagem: Mold | Mold[] | null }[])
    .map((c) => ({ c, m: Array.isArray(c.concreto_moldagem) ? c.concreto_moldagem[0] : c.concreto_moldagem }))
    .filter((x): x is { c: (typeof x)["c"]; m: Mold } => x.m != null);
  if (cilindros.length === 0) return {};

  const gravados = (await valoresGravadosDasFichas([fichaId]))[fichaId];
  if (!gravados) return {};
  const hist = await supabase
    .from("concreto_moldagem_historico")
    .select("moldagem_id, tipo, motivo, antes, depois, feito_em, feito_por")
    .in(
      "moldagem_id",
      cilindros.map((x) => x.m.id)
    );
  if (hist.error) {
    logger.warn({ err: hist.error }, "[concreto.divergenciasDaFicha.historico]");
    return {};
  }
  const registros = (hist.data ?? []) as unknown as (RegistroHistorico & { moldagem_id: string })[];

  const r: Record<string, Divergencia[]> = {};
  for (const { c, m } of cilindros) {
    const avisos = divergenciasDoCilindro(
      { numero: c.numero, data_moldagem: m.data_moldagem, fck_mpa: m.fck_mpa, idade_prevista_dias: c.idade_prevista_dias },
      gravados,
      registros.filter((x) => x.moldagem_id === m.id)
    );
    if (avisos.length > 0) r[c.id] = avisos;
  }
  return r;
}

/**
 * Nome de cada obra, por id. Quem tem papel na concessão lê a tabela `obra`; o laboratório só lê a visão mínima
 * (`vw_laboratorio_obra`, 0227). As obras que a tabela não mostra vêm da visão. Falha de leitura deixa a obra sem nome.
 */
export async function nomesDasObras(ids: readonly string[]): Promise<Record<string, string>> {
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return {};
  const supabase = await createServerClient();
  const nomes: Record<string, string> = {};
  const guardar = (linhas: unknown) => {
    for (const o of (linhas ?? []) as { id: string; nome: string }[]) nomes[o.id] = o.nome;
  };
  const tabela = await supabase.from("obra").select("id, nome").in("id", unicos);
  if (tabela.error) logger.warn({ err: tabela.error }, "[concreto.nomesDasObras]");
  guardar(tabela.data);
  if (unicos.some((id) => !(id in nomes))) {
    const visao = await supabase.from("vw_laboratorio_obra").select("id, nome").in("id", unicos);
    if (visao.error) logger.warn({ err: visao.error }, "[concreto.nomesDasObras.laboratorio]");
    guardar(visao.data);
  }
  return nomes;
}

/** Uma moldagem com os cilindros em ordem de número; `null` se não existe ou a RLS a esconde. */
export async function lerMoldagem(id: string): Promise<MoldagemComCilindros | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("concreto_moldagem")
    .select(`${COLUNAS_MOLDAGEM}, concreto_cilindro(${COLUNAS_CILINDRO})`)
    .eq("id", id)
    .is("excluido_em", null)
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[concreto.lerMoldagem]");
    return null;
  }
  if (!data) return null;
  const m = data as unknown as MoldagemComCilindros;
  return { ...m, concreto_cilindro: [...(m.concreto_cilindro ?? [])].sort((a, b) => a.numero - b.numero) };
}

export type ResultadoSimples = { ok: true } | { ok: false; error: string };

/** Liga o cilindro à posição da ficha. O banco confere tudo; zero linha mudada (RLS escondeu o cilindro) é erro. */
export async function ligarCilindro(cilindroId: string, fichaId: string, posicao: PosicaoFicha): Promise<ResultadoSimples> {
  return gravarLigacao(cilindroId, { ficha_id: fichaId, ficha_posicao: posicao }, MSG_LIGAR, "[concreto.ligarCilindro]");
}

export async function soltarCilindro(cilindroId: string): Promise<ResultadoSimples> {
  return gravarLigacao(cilindroId, { ficha_id: null, ficha_posicao: null }, MSG_SOLTAR, "[concreto.soltarCilindro]");
}

async function gravarLigacao(
  cilindroId: string,
  valores: { ficha_id: string | null; ficha_posicao: PosicaoFicha | null },
  mensagens: MensagensErroBanco,
  rotulo: string
): Promise<ResultadoSimples> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("concreto_cilindro").update(valores).eq("id", cilindroId).select("id");
  if (error) {
    logger.warn({ err: error }, rotulo);
    return { ok: false, error: mensagemErroBanco(error, mensagens) };
  }
  if (!data || data.length === 0) return { ok: false, error: NAO_ACHOU };
  return { ok: true };
}

/** Ficha em que o cilindro está ligado (`null` = solto). Serve para a action conferir a permissão pela obra da ficha. */
export async function fichaDoCilindro(cilindroId: string): Promise<{ ok: true; fichaId: string | null } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("concreto_cilindro").select("ficha_id").eq("id", cilindroId).maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[concreto.fichaDoCilindro]");
    return { ok: false, error: MSG_LEITURA };
  }
  if (!data) return { ok: false, error: NAO_ACHOU };
  return { ok: true, fichaId: (data as { ficha_id: string | null }).ficha_id ?? null };
}

/**
 * O que a ficha FE07 ou FE08 pode receber do cilindro (data da moldagem, idade e, na FE07, o fck), para a tela preencher.
 * Não mexe no cálculo da ficha. Outra ficha ou cilindro que não aparece: erro.
 */
export async function valoresDaFichaPeloCilindro(
  cilindroId: string,
  feCode: string
): Promise<{ ok: true; valores: ValoresParaFicha } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("concreto_cilindro")
    .select("idade_prevista_dias, concreto_moldagem(data_moldagem, fck_mpa)")
    .eq("id", cilindroId)
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[concreto.valoresDaFichaPeloCilindro]");
    return { ok: false, error: MSG_LEITURA };
  }
  if (!data) return { ok: false, error: NAO_ACHOU };
  const linha = data as unknown as {
    idade_prevista_dias: number;
    concreto_moldagem: { data_moldagem: string; fck_mpa: number | string } | { data_moldagem: string; fck_mpa: number | string }[] | null;
  };
  const m = Array.isArray(linha.concreto_moldagem) ? linha.concreto_moldagem[0] : linha.concreto_moldagem;
  if (!m) return { ok: false, error: NAO_ACHOU };
  const valores = valoresParaFicha(feCode, {
    data_moldagem: m.data_moldagem,
    fck_mpa: m.fck_mpa,
    idade_prevista_dias: linha.idade_prevista_dias,
  });
  if (!valores) return { ok: false, error: "Só as fichas FE07 e FE08 recebem dados do cilindro." };
  return { ok: true, valores };
}

/**
 * Uma etiqueta por cilindro da moldagem, em ordem de número, ou só a do `cilindroId`; `null` se a moldagem (ou o cilindro
 * pedido) não aparece. O QR abre a moldagem no cilindro, pela origem da instalação.
 */
export async function etiquetasDaMoldagem(moldagemId: string, cilindroId?: string): Promise<EtiquetaCilindroDados[] | "cancelada" | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("concreto_moldagem")
    .select(
      "id, codigo, obra_id, peca_concretada, data_moldagem, fck_mpa, nota_fiscal, cancelada_em, concreto_cilindro(id, numero, idade_prevista_dias, data_prevista_rompimento)"
    )
    .eq("id", moldagemId)
    .is("excluido_em", null)
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[concreto.etiquetasDaMoldagem]");
    return null;
  }
  if (!data) return null;
  if ((data as { cancelada_em?: string | null }).cancelada_em) return "cancelada";
  const m = data as unknown as MoldagemEtiqueta & {
    obra_id: string;
    concreto_cilindro: { id: string; numero: number; idade_prevista_dias: number; data_prevista_rompimento: string }[];
  };
  const cilindros = [...(m.concreto_cilindro ?? [])]
    .filter((c) => cilindroId === undefined || c.id === cilindroId)
    .sort((a, b) => a.numero - b.numero);
  if (cilindros.length === 0) return null;
  const { data: tenant } = await supabase.from("tenant").select("nome").maybeSingle();
  const concessionaria = (tenant as { nome?: string } | null)?.nome ?? null;
  const obra = (await nomesDasObras([m.obra_id]))[m.obra_id] ?? null;
  const urlBase = urlDaAplicacao();
  return cilindros.map((c) => etiquetaCilindro({ moldagem: m, cilindro: c, concessionaria, obra, urlBase }));
}

export interface FichaParaLigar {
  id: string;
  rotulo: string;
  feCode: string;
  posicoesLivres: PosicaoFicha[];
}

/**
 * Fichas de rompimento (FE07 e FE08) abertas da obra em que o cilindro cabe: com posição livre e, se já têm cilindro,
 * da mesma moldagem e da mesma idade (o banco confere de novo ao ligar). Erro é erro, nunca lista vazia.
 */
export async function fichasParaLigar(
  obraId: string,
  cilindro: { moldagem_id: string; idade_prevista_dias: number }
): Promise<{ ok: true; fichas: FichaParaLigar[] } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select("id, codigo_exibicao, unique_id, fe_code, status")
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .in("fe_code", [...FE_CODES_CONCRETO])
    .in("status", [...STATUS_FICHA_ABERTA])
    .order("criado_em", { ascending: false })
    .limit(LIMITE_FICHAS);
  if (error) {
    logger.warn({ err: error }, "[concreto.fichasParaLigar]");
    return { ok: false, error: MSG_LEITURA_FICHAS };
  }
  const fichas = (data ?? []) as unknown as { id: string; codigo_exibicao: string | null; unique_id: string | null; fe_code: string }[];
  if (fichas.length === 0) return { ok: true, fichas: [] };

  const ocupadas = await supabase
    .from("concreto_cilindro")
    .select("ficha_id, ficha_posicao, moldagem_id, idade_prevista_dias")
    .in(
      "ficha_id",
      fichas.map((f) => f.id)
    );
  if (ocupadas.error) {
    logger.warn({ err: ocupadas.error }, "[concreto.fichasParaLigar.ocupadas]");
    return { ok: false, error: MSG_LEITURA_FICHAS };
  }
  const linhas = (ocupadas.data ?? []) as unknown as {
    ficha_id: string;
    ficha_posicao: PosicaoFicha;
    moldagem_id: string;
    idade_prevista_dias: number;
  }[];
  const opcoes = opcoesDeLigacao(
    cilindro,
    fichas.map((f) => ({
      id: f.id,
      ocupadas: linhas
        .filter((l) => l.ficha_id === f.id)
        .map((l) => ({ posicao: l.ficha_posicao, moldagem_id: l.moldagem_id, idade_prevista_dias: l.idade_prevista_dias })),
    }))
  );
  const porId = new Map(fichas.map((f) => [f.id, f]));
  return {
    ok: true,
    fichas: opcoes.map((o) => {
      const f = porId.get(o.id)!;
      return { id: o.id, rotulo: f.codigo_exibicao ?? f.unique_id ?? f.fe_code, feCode: f.fe_code, posicoesLivres: o.posicoesLivres };
    }),
  };
}

/** Rótulo e tipo de cada ficha ligada a cilindros (para a tabela da moldagem), por id da ficha. */
export async function fichasDosCilindros(ids: readonly string[]): Promise<Record<string, { rotulo: string; feCode: string }>> {
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return {};
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("ficha_en_saio").select("id, codigo_exibicao, unique_id, fe_code").in("id", unicos);
  if (error) {
    logger.warn({ err: error }, "[concreto.fichasDosCilindros]");
    return {};
  }
  const r: Record<string, { rotulo: string; feCode: string }> = {};
  for (const f of (data ?? []) as unknown as { id: string; codigo_exibicao: string | null; unique_id: string | null; fe_code: string }[]) {
    r[f.id] = { rotulo: f.codigo_exibicao ?? f.unique_id ?? f.fe_code, feCode: f.fe_code };
  }
  return r;
}

export interface CilindroDaFicha {
  id: string;
  moldagemId: string;
  numero: number;
  codigo: string;
  posicao: PosicaoFicha;
}

/** Cilindros ligados a uma ficha, na ordem do número: a ficha mostra os códigos e leva à moldagem. Erro: lista vazia. */
export async function cilindrosDaFicha(fichaId: string): Promise<CilindroDaFicha[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("concreto_cilindro")
    .select("id, numero, ficha_posicao, concreto_moldagem(id, codigo)")
    .eq("ficha_id", fichaId);
  if (error) {
    logger.warn({ err: error }, "[concreto.cilindrosDaFicha]");
    return [];
  }
  type Mold = { id: string; codigo: string };
  const linhas = (data ?? []) as unknown as { id: string; numero: number; ficha_posicao: PosicaoFicha; concreto_moldagem: Mold | Mold[] | null }[];
  return linhas
    .map((l) => ({ l, m: Array.isArray(l.concreto_moldagem) ? l.concreto_moldagem[0] : l.concreto_moldagem }))
    .filter((x): x is { l: (typeof linhas)[number]; m: Mold } => x.m != null)
    .sort((a, b) => a.m.codigo.localeCompare(b.m.codigo) || a.l.numero - b.l.numero)
    .map(({ l, m }) => ({ id: l.id, moldagemId: m.id, numero: l.numero, codigo: codigoCilindro(m.codigo, l.numero), posicao: l.ficha_posicao }));
}

/** O que a abertura de ficha pelo cilindro precisa saber dele: moldagem, obra, idade e a ficha em que já está. */
export async function cilindroParaFicha(
  cilindroId: string
): Promise<{ ok: true; moldagemId: string; obraId: string; idade: number; fichaId: string | null } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("concreto_cilindro")
    .select("id, moldagem_id, idade_prevista_dias, ficha_id, concreto_moldagem(obra_id, cancelada_em)")
    .eq("id", cilindroId)
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[concreto.cilindroParaFicha]");
    return { ok: false, error: MSG_LEITURA };
  }
  if (!data) return { ok: false, error: NAO_ACHOU };
  const l = data as unknown as {
    moldagem_id: string;
    idade_prevista_dias: number;
    ficha_id: string | null;
    concreto_moldagem: { obra_id: string; cancelada_em: string | null } | { obra_id: string; cancelada_em: string | null }[] | null;
  };
  const m = Array.isArray(l.concreto_moldagem) ? l.concreto_moldagem[0] : l.concreto_moldagem;
  if (!m) return { ok: false, error: NAO_ACHOU };
  // Página aberta antes do cancelamento: recusa aqui, para a ficha não nascer solta (o banco só recusaria a ligação, depois).
  if (m.cancelada_em) return { ok: false, error: "Esta moldagem está cancelada: não recebe ficha nova." };
  return { ok: true, moldagemId: l.moldagem_id, obraId: m.obra_id, idade: l.idade_prevista_dias, fichaId: l.ficha_id ?? null };
}
