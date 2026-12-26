import "server-only";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import {
  etiquetaCilindro,
  valoresParaFicha,
  type EtiquetaCilindroDados,
  type PosicaoFicha,
  type ValoresParaFicha,
} from "@/lib/domain/concreto/moldagem";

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
    "Este cilindro não pode ir para esta ficha. A ficha precisa ser FE07 ou FE08, da mesma obra, aberta, e os cilindros dela são da mesma moldagem e da mesma idade.",
  duplicado: "Esta posição da ficha já tem um cilindro.",
  sessao: "Entre de novo no sistema para ligar.",
  padrao: "Não foi possível ligar o cilindro à ficha. Tente de novo.",
};

const MSG_SOLTAR: MensagensErroBanco = {
  rls: "Você não tem permissão para soltar este cilindro.",
  checagem: "Este cilindro não pode ser solto: a ficha dele já foi decidida (validada, reprovada ou repetida).",
  sessao: "Entre de novo no sistema para soltar.",
  padrao: "Não foi possível soltar o cilindro. Tente de novo.",
};

const MSG_LEITURA = "Não foi possível carregar as moldagens. Atualize a página.";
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

const COLUNAS_MOLDAGEM = "id, codigo, obra_id, peca_concretada, data_moldagem, hora_moldagem, fck_mpa, nota_fiscal, observacao, criado_em";
const COLUNAS_CILINDRO = "id, numero, idade_prevista_dias, data_prevista_rompimento, ficha_id, ficha_posicao";

export interface MoldagemLinha {
  id: string;
  codigo: string;
  obra_id: string;
  peca_concretada: string;
  data_moldagem: string;
  hora_moldagem: string | null;
  fck_mpa: number | string;
  nota_fiscal: string | null;
  observacao: string | null;
  criado_em: string;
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

/** Moldagens da concessão não excluídas, as mais novas primeiro. Erro é erro, nunca lista vazia. */
export async function listarMoldagens(
  projetoId: string
): Promise<{ ok: true; moldagens: MoldagemLinha[] } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("concreto_moldagem")
    .select(COLUNAS_MOLDAGEM)
    .eq("projeto_id", projetoId)
    .is("excluido_em", null)
    .order("data_moldagem", { ascending: false })
    .order("codigo", { ascending: false });
  if (error) {
    logger.warn({ err: error }, "[concreto.listarMoldagens]");
    return { ok: false, error: MSG_LEITURA };
  }
  return { ok: true, moldagens: (data ?? []) as unknown as MoldagemLinha[] };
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

/** Uma etiqueta por cilindro da moldagem, em ordem de número; `null` se a moldagem não aparece. */
export async function etiquetasDaMoldagem(moldagemId: string): Promise<EtiquetaCilindroDados[] | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("concreto_moldagem")
    .select("codigo, peca_concretada, data_moldagem, fck_mpa, concreto_cilindro(numero, idade_prevista_dias, data_prevista_rompimento)")
    .eq("id", moldagemId)
    .is("excluido_em", null)
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[concreto.etiquetasDaMoldagem]");
    return null;
  }
  if (!data) return null;
  const m = data as unknown as {
    codigo: string;
    peca_concretada: string;
    data_moldagem: string;
    fck_mpa: number | string;
    concreto_cilindro: { numero: number; idade_prevista_dias: number; data_prevista_rompimento: string }[];
  };
  const { data: tenant } = await supabase.from("tenant").select("nome").maybeSingle();
  const concessionaria = (tenant as { nome?: string } | null)?.nome ?? null;
  return [...(m.concreto_cilindro ?? [])]
    .sort((a, b) => a.numero - b.numero)
    .map((c) => etiquetaCilindro({ moldagem: m, cilindro: c, concessionaria }));
}
