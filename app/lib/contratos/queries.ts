import "server-only";
import { requireUser } from "@/lib/auth";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { lerPaginado } from "@/lib/db/paginar";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import type { DadosContrato, DadosServico, Empresa, LinhaImportacao, TipoEmpresa, UnidadeServico } from "./schema";

/**
 * Consultas e escritas de contrato, serviço e preço (migration 0270). Erro de leitura lança: a tela não mostra lista vazia no lugar dele.
 * Quem lê e quem escreve é decidido pela RLS do banco; `lib/auth.ts` (`podeVerPreco`) decide o que a tela mostra.
 */

export interface ContratoLinha {
  id: string;
  projeto_id: string;
  numero: string;
  objeto: string | null;
  empreiteira_id: string | null;
  usina_id: string | null;
  vig_ini: string;
  vig_fim: string;
  data_base: string | null;
  encerrado_em: string | null;
  encerrado_motivo: string | null;
}

/** Serviço com o preço vigente, para o total na lista. */
export interface ContratoComServicos extends ContratoLinha {
  servicos: { quantidade: number; preco: number | null }[];
}

export interface PrecoHistorico {
  data_base: string;
  preco: number;
}

export interface ServicoDetalhe {
  id: string;
  codigo: string;
  aditivo: string | null;
  descricao: string;
  unidade: UnidadeServico;
  quantidade: number;
  preco: number | null;
  data_base: string | null;
  /** Do mais recente para o mais antigo. */
  precos: PrecoHistorico[];
}

export interface ContratoDetalhe {
  contrato: ContratoLinha;
  servicos: ServicoDetalhe[];
}

type Resultado = { ok: true } | { ok: false; error: string };
type ResultadoId = { ok: true; id: string } | { ok: false; error: string };

const COLUNAS_CONTRATO = "id, projeto_id, numero, objeto, empreiteira_id, usina_id, vig_ini, vig_fim, data_base, encerrado_em, encerrado_motivo";

const SEM_SESSAO = "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.";

const MSG_CONTRATO: MensagensErroBanco = {
  rls: "Seu papel nesta concessão não altera contratos.",
  duplicado: "Já existe um contrato com este número nesta concessão.",
  padrao: "Não foi possível gravar o contrato. Confira os dados e tente de novo; se continuar, avise o suporte.",
};
const MSG_SERVICO: MensagensErroBanco = {
  rls: "Seu papel nesta concessão não altera serviços nem preços.",
  duplicado: "Já existe um serviço com este código e este aditivo no contrato, ou já existe preço nesta data-base.",
  padrao: "Não foi possível gravar. Confira os dados e tente de novo; se continuar, avise o suporte.",
};
const MSG_IMPORTAR: MensagensErroBanco = {
  rls: "Seu papel nesta concessão não importa serviços nem preços.",
  padrao: "Não foi possível gravar a planilha. Nada foi gravado; tente de novo e, se continuar, avise o suporte.",
};
const MSG_VINCULO: MensagensErroBanco = {
  rls: "Só o administrador do cliente liga a pessoa a uma empresa.",
  padrao: "Não foi possível gravar o vínculo. Tente de novo; se continuar, avise o suporte.",
};

/** Erro de leitura sobe com o nome da consulta; o detalhe vai só para o log. */
function falhaDeLeitura(consulta: string, err: unknown, contexto: Record<string, unknown> = {}): never {
  logger.warn({ err, ...contexto }, `[contratos.${consulta}]`);
  throw new Error(consulta);
}

/**
 * Frase do banco que pode ir à tela: SQLSTATE 22023 ou 23505 e escrita pela nossa função
 * (começa com maiúscula e termina com ponto; mensagem nativa do Postgres é em inglês).
 */
function fraseDaFuncao(error: { code?: string | null; message?: string | null } | null): string | null {
  const m = error?.message?.trim();
  if (!m || (error?.code !== "22023" && error?.code !== "23505")) return null;
  return /^\p{Lu}.*\.$/su.test(m) ? m : null;
}

const numero = (v: unknown): number => Number(v);

/** Contratos que a pessoa lê (a RLS decide), com os serviços no preço vigente para o total. `null` = todas as concessões legíveis. */
export async function listarContratos(projetoId: string | null): Promise<ContratoComServicos[]> {
  const supabase = await createServerClient();
  const contratos = await lerPaginado<ContratoLinha>(() => {
    const q = supabase.from("contrato").select(COLUNAS_CONTRATO);
    return projetoId ? q.eq("projeto_id", projetoId) : q;
  }, [["vig_fim", "desc"], "id"]);
  if (!contratos.ok) falhaDeLeitura("listarContratos", contratos.error, { projetoId });
  if (contratos.rows.length === 0) return [];

  const servicos = await lerPaginado<{ contrato_id: string; quantidade: number | string; preco: number | string | null }>(() => {
    const q = supabase.from("contrato_servico_vigente").select("id, contrato_id, quantidade, preco");
    return projetoId ? q.eq("projeto_id", projetoId) : q;
  }, ["id"]);
  if (!servicos.ok) falhaDeLeitura("listarContratos.servicos", servicos.error, { projetoId });

  const porContrato = new Map<string, ContratoComServicos["servicos"]>();
  for (const s of servicos.rows) {
    const lista = porContrato.get(s.contrato_id) ?? [];
    lista.push({ quantidade: numero(s.quantidade), preco: s.preco == null ? null : numero(s.preco) });
    porContrato.set(s.contrato_id, lista);
  }
  return contratos.rows.map((c) => ({ ...c, servicos: porContrato.get(c.id) ?? [] }));
}

/** Contrato sem os serviços: concessão e situação, para as actions. `null` quando não existe ou a RLS o esconde. */
export async function getContrato(id: string): Promise<ContratoLinha | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("contrato").select(COLUNAS_CONTRATO).eq("id", id).maybeSingle();
  if (error) falhaDeLeitura("getContrato", error, { id });
  return (data as ContratoLinha | null) ?? null;
}

/** Contrato com os serviços e o histórico de preço de cada um. `null` quando não existe ou a RLS o esconde. */
export async function obterContrato(id: string): Promise<ContratoDetalhe | null> {
  const contrato = await getContrato(id);
  if (!contrato) return null;
  const supabase = await createServerClient();
  const servicos = await lerPaginado<Omit<ServicoDetalhe, "precos" | "quantidade" | "preco"> & { quantidade: number | string; preco: number | string | null }>(
    () =>
      supabase
        .from("contrato_servico_vigente")
        .select("id, codigo, aditivo, descricao, unidade, quantidade, preco, data_base")
        .eq("contrato_id", id),
    ["codigo", "id"]
  );
  if (!servicos.ok) falhaDeLeitura("obterContrato.servicos", servicos.error, { id });
  const precos = await lerPaginado<{ servico_id: string; data_base: string; preco: number | string }>(
    () => supabase.from("contrato_servico_preco").select("servico_id, data_base, preco").eq("contrato_id", id),
    [["data_base", "desc"], "id"]
  );
  if (!precos.ok) falhaDeLeitura("obterContrato.precos", precos.error, { id });

  const historico = new Map<string, PrecoHistorico[]>();
  for (const p of precos.rows) {
    const lista = historico.get(p.servico_id) ?? [];
    lista.push({ data_base: p.data_base, preco: numero(p.preco) });
    historico.set(p.servico_id, lista);
  }
  return {
    contrato,
    servicos: servicos.rows.map((s) => ({
      ...s,
      quantidade: numero(s.quantidade),
      preco: s.preco == null ? null : numero(s.preco),
      precos: historico.get(s.id) ?? [],
    })),
  };
}

/** Empreiteiras e usinas do cliente, para escolher a empresa do contrato e do vínculo da pessoa. */
export async function listarEmpresas(): Promise<Empresa[]> {
  const supabase = await createServerClient();
  const ler = async (tipo: TipoEmpresa): Promise<Empresa[]> => {
    const { data, error } = await supabase.from(tipo).select("id, nome").is("excluido_em", null).order("nome", { ascending: true });
    if (error) falhaDeLeitura("listarEmpresas", error, { tipo });
    return ((data ?? []) as { id: string; nome: string }[]).map((e) => ({ id: e.id, tipo, nome: e.nome }));
  };
  const [empreiteiras, usinas] = await Promise.all([ler("empreiteira"), ler("usina")]);
  return [...empreiteiras, ...usinas];
}

/** Empresa a que a pessoa está ligada (a primeira, se houver mais de uma linha). */
export async function obterVinculoEmpresa(userId: string): Promise<{ tipo: TipoEmpresa; id: string } | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("usuario_empresa").select("empreiteira_id, usina_id").eq("user_id", userId).limit(1);
  if (error) falhaDeLeitura("obterVinculoEmpresa", error, { userId });
  const v = (data as { empreiteira_id: string | null; usina_id: string | null }[] | null)?.[0];
  if (!v) return null;
  return v.empreiteira_id ? { tipo: "empreiteira", id: v.empreiteira_id } : v.usina_id ? { tipo: "usina", id: v.usina_id } : null;
}

async function tenantDaSessao(supabase: Awaited<ReturnType<typeof createServerClient>>) {
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  return tenantId ? { user, tenantId } : null;
}

/** Sem `id` cria o contrato na concessão; com `id` corrige o que já existe (vigência, empresa, data-base). */
export async function gravarContrato(projetoId: string, dados: DadosContrato, id?: string): Promise<ResultadoId> {
  const supabase = await createServerClient();
  const campos = {
    numero: dados.numero,
    objeto: dados.objeto,
    empreiteira_id: dados.empreiteira_id,
    usina_id: dados.usina_id,
    vig_ini: dados.vig_ini,
    vig_fim: dados.vig_fim,
    data_base: dados.data_base,
  };
  if (id) {
    const { data, error } = await supabase.from("contrato").update(campos).eq("id", id).select("id").maybeSingle();
    if (error || !data) {
      logger.warn({ err: error, id }, "[contratos.gravarContrato] update");
      return { ok: false, error: error ? mensagemErroBanco(error, MSG_CONTRATO) : "Contrato não encontrado. Atualize a página." };
    }
    return { ok: true, id };
  }
  const sessao = await tenantDaSessao(supabase);
  if (!sessao) return { ok: false, error: SEM_SESSAO };
  const { data, error } = await supabase
    .from("contrato")
    .insert({ ...campos, tenant_id: sessao.tenantId, projeto_id: projetoId, criado_por: sessao.user.id })
    .select("id")
    .single();
  if (error || !data) {
    logger.warn({ err: error, projetoId }, "[contratos.gravarContrato] insert");
    return { ok: false, error: mensagemErroBanco(error, MSG_CONTRATO) };
  }
  return { ok: true, id: (data as { id: string }).id };
}

/** Serviço novo com o primeiro preço. São dois inserts; se o preço falhar, o serviço recém-criado é apagado. */
export async function gravarServico(projetoId: string, contratoId: string, dados: DadosServico): Promise<ResultadoId> {
  const supabase = await createServerClient();
  const sessao = await tenantDaSessao(supabase);
  if (!sessao) return { ok: false, error: SEM_SESSAO };
  const { data, error } = await supabase
    .from("contrato_servico")
    .insert({
      tenant_id: sessao.tenantId,
      projeto_id: projetoId,
      contrato_id: contratoId,
      criado_por: sessao.user.id,
      codigo: dados.codigo,
      descricao: dados.descricao,
      unidade: dados.unidade,
      quantidade: dados.quantidade,
      aditivo: dados.aditivo,
    })
    .select("id")
    .single();
  if (error || !data) {
    logger.warn({ err: error, contratoId }, "[contratos.gravarServico] servico");
    return { ok: false, error: mensagemErroBanco(error, MSG_SERVICO) };
  }
  const servicoId = (data as { id: string }).id;
  const preco = await gravarPreco(projetoId, contratoId, servicoId, dados.data_base, dados.preco);
  if (!preco.ok) {
    const { error: desfazer } = await supabase.from("contrato_servico").delete().eq("id", servicoId);
    if (desfazer) logger.warn({ err: desfazer, servicoId }, "[contratos.gravarServico] desfazer");
    return preco;
  }
  return { ok: true, id: servicoId };
}

/** Preço novo numa data-base. O histórico só cresce: preço gravado não muda. */
export async function gravarPreco(projetoId: string, contratoId: string, servicoId: string, dataBase: string, preco: number): Promise<Resultado> {
  const supabase = await createServerClient();
  const sessao = await tenantDaSessao(supabase);
  if (!sessao) return { ok: false, error: SEM_SESSAO };
  const { error } = await supabase.from("contrato_servico_preco").insert({
    tenant_id: sessao.tenantId,
    projeto_id: projetoId,
    contrato_id: contratoId,
    servico_id: servicoId,
    data_base: dataBase,
    preco,
    criado_por: sessao.user.id,
  });
  if (error) {
    logger.warn({ err: error, servicoId }, "[contratos.gravarPreco]");
    return { ok: false, error: fraseDaFuncao(error) ?? mensagemErroBanco(error, { ...MSG_SERVICO, duplicado: "Já existe preço com esta data-base para este serviço." }) };
  }
  return { ok: true };
}

export async function encerrarContrato(id: string, motivo: string): Promise<Resultado> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("contrato")
    .update({ encerrado_em: new Date().toISOString(), encerrado_motivo: motivo })
    .eq("id", id)
    .is("encerrado_em", null)
    .select("id")
    .maybeSingle();
  if (error || !data) {
    logger.warn({ err: error, id }, "[contratos.encerrarContrato]");
    return { ok: false, error: error ? mensagemErroBanco(error, MSG_CONTRATO) : "O contrato já está encerrado ou não existe mais. Atualize a página." };
  }
  return { ok: true };
}

/** Uma chamada só, tudo ou nada: serviço novo ganha o cadastro, serviço que existe ganha o preço da data-base. */
export async function importarServicos(
  contratoId: string,
  dataBase: string,
  linhas: LinhaImportacao[]
): Promise<{ ok: true; criados: number; precos: number } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("contrato_importar_servicos", { p_contrato: contratoId, p_data_base: dataBase, p_linhas: linhas });
  if (error || !data) {
    logger.warn({ err: error, contratoId }, "[contratos.importarServicos]");
    return { ok: false, error: fraseDaFuncao(error) ?? mensagemErroBanco(error, MSG_IMPORTAR) };
  }
  const r = data as { criados?: number; precos?: number };
  return { ok: true, criados: Number(r.criados ?? 0), precos: Number(r.precos ?? 0) };
}

/** Liga a pessoa a uma empresa, ou desliga com `null`. Uma linha por pessoa: troca a empresa da linha que já existe. */
export async function ligarEmpresa(userId: string, empresa: { tipo: TipoEmpresa; id: string } | null): Promise<Resultado> {
  const supabase = await createServerClient();
  if (!empresa) {
    const { error } = await supabase.from("usuario_empresa").delete().eq("user_id", userId);
    if (error) {
      logger.warn({ err: error, userId }, "[contratos.ligarEmpresa] delete");
      return { ok: false, error: mensagemErroBanco(error, MSG_VINCULO) };
    }
    return { ok: true };
  }
  const campos = { empreiteira_id: empresa.tipo === "empreiteira" ? empresa.id : null, usina_id: empresa.tipo === "usina" ? empresa.id : null };
  const { data: existente, error: lerErro } = await supabase.from("usuario_empresa").select("id").eq("user_id", userId).limit(1);
  if (lerErro) {
    logger.warn({ err: lerErro, userId }, "[contratos.ligarEmpresa] ler");
    return { ok: false, error: mensagemErroBanco(lerErro, MSG_VINCULO) };
  }
  const linha = (existente as { id: string }[] | null)?.[0];
  if (linha) {
    const { error } = await supabase.from("usuario_empresa").update(campos).eq("id", linha.id);
    if (error) {
      logger.warn({ err: error, userId }, "[contratos.ligarEmpresa] update");
      return { ok: false, error: mensagemErroBanco(error, MSG_VINCULO) };
    }
    return { ok: true };
  }
  const sessao = await tenantDaSessao(supabase);
  if (!sessao) return { ok: false, error: SEM_SESSAO };
  const { error } = await supabase.from("usuario_empresa").insert({ tenant_id: sessao.tenantId, user_id: userId, ...campos });
  if (error) {
    logger.warn({ err: error, userId }, "[contratos.ligarEmpresa] insert");
    return { ok: false, error: mensagemErroBanco(error, MSG_VINCULO) };
  }
  return { ok: true };
}
