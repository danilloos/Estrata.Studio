import { logger } from "@/lib/logger";
/**
 * Queries da Usina (T-BrasilAPI).
 *
 * Usina é obra-scoped. O `obra_id` vem do cookie ativo (requireActiveObra),
 * não do form. O `tenant_id` é resolvido server-side.
 */

import { classificarErroBanco, mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import type { UsinaListRow, UsinaFormValues, UsinaOption, UsinaDisponivel } from "./schema";


/**
 * Embed que limita a usina às que atendem a obra (`usina_obra`, migration 0127).
 * Use com `.eq("usina_obra.obra_id", obraId)`.
 */
const SO_DA_OBRA = "usina_obra!inner(obra_id)";

/** Tira o embed do vínculo antes de devolver a linha à tela. */
function semVinculo<T extends { usina_obra?: unknown }>(linha: T): Omit<T, "usina_obra"> {
  const { usina_obra: _vinculo, ...resto } = linha;
  return resto;
}

export interface UsinaDetalheRow {
  id: string;
  nome: string;
  codigo?: string | null;
  cnpj: string | null;
  municipio: string | null;
  uf: string | null;
  ativo: boolean;
  /** T-250 4b-d: coordenada usada na conferência do GPS da saída. */
  latitude?: number | null;
  longitude?: number | null;
}

/**
 * Usina da obra ativa (ou null se de outra obra / soft-deleted / inexistente).
 * Defense-in-depth pra actions de /usinas/[id]: RLS só filtra pela obra do
 * cookie, não garante que a usina do path pertence a ela.
 */
export async function getUsinaById(
  id: string,
  obraId: string
): Promise<UsinaDetalheRow | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("usina")
    .select(`id, nome, codigo, cnpj, municipio, uf, ativo, latitude, longitude, ${SO_DA_OBRA}`)
    .eq("id", id)
    .eq("usina_obra.obra_id", obraId)
    .is("excluido_em", null)
    .maybeSingle();

  if (error) {
    logger.warn({ err: error }, "[usina.getUsinaById]");
    return null;
  }
  return data ? (semVinculo(data as UsinaDetalheRow & { usina_obra?: unknown }) as UsinaDetalheRow) : null;
}

/**
 * 2-query (FK de `tecnico_responsavel_id` mira `auth.users`, não `app_user`
 * — PostgREST não embeda entre schemas; nome vem de uma 2ª busca em
 * `app_user`, mesmo padrão do resto do repo pra joins que o embed não cobre).
 */
export async function listUsinasCRUD(
  obraId: string
): Promise<UsinaListRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("usina")
    .select(
      `id, nome, codigo, cnpj, razao_social, situacao_cadastral, municipio, uf, ativo, tecnico_responsavel_id, ${SO_DA_OBRA}`
    )
    .eq("usina_obra.obra_id", obraId)
    .is("excluido_em", null)
    .order("nome", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[usina.listUsinasCRUD]");
    return [];
  }
  if (!data || data.length === 0) return [];

  const tecnicoIds = Array.from(
    new Set(
      data
        .map((u) => u.tecnico_responsavel_id as string | null)
        .filter((id): id is string => Boolean(id))
    )
  );
  const nomeById = new Map<string, string>();
  if (tecnicoIds.length > 0) {
    const { data: tecnicos } = await supabase
      .from("app_user")
      .select("id, nome")
      .in("id", tecnicoIds);
    for (const t of tecnicos ?? []) {
      nomeById.set(t.id as string, (t.nome as string | null) ?? "—");
    }
  }

  return (data as unknown as (UsinaListRow & { usina_obra?: unknown })[]).map((linha) => {
    const u = semVinculo(linha);
    return {
    ...u,
    tecnico_responsavel_nome: u.tecnico_responsavel_id
      ? (nomeById.get(u.tecnico_responsavel_id) ?? null)
      : null,
    };
  });
}

export async function createUsina(
  obraId: string,
  values: UsinaFormValues,
  dadosBrasilapi: Record<string, unknown> | null = null
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  await requireUser();

  // T-250: `criar_usina` (migration 0128) confere admin do cliente ou gestor DA obra e
  // grava usina + vínculo numa transação só; o tenant e o autor vêm da sessão no banco.
  const { data, error } = await supabase.rpc("criar_usina", {
    p_obra: obraId,
    p_nome: values.nome,
    p_codigo: values.codigo ?? null,
    p_cnpj: values.cnpj,
    p_razao_social: values.razao_social ?? null,
    p_nome_fantasia: values.nome_fantasia ?? null,
    p_situacao_cadastral: values.situacao_cadastral ?? null,
    p_cnae_descricao: values.cnae_descricao ?? null,
    p_municipio: values.municipio ?? null,
    p_uf: values.uf ?? null,
    p_cep: values.cep ?? null,
    p_latitude: values.latitude ?? null,
    p_longitude: values.longitude ?? null,
    p_ativo: values.ativo,
    p_tecnico_responsavel_id: values.tecnico_responsavel_id ?? null,
    p_dados_brasilapi: dadosBrasilapi,
  });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[usina.createUsina]");
    return { error: await erroDeUsina(supabase, error, values.codigo) };
  }
  return { id: data as string };
}

/**
 * Erro ao gravar usina. O unique pode ser do nome ou do código (global desde a 0137):
 * se o código está ocupado, a frase traz um código livre; senão vale a frase do nome.
 */
async function erroDeUsina(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  error: ErroBancoEntrada | null,
  codigo: string | null | undefined
): Promise<string> {
  if (error && codigo && classificarErroBanco(error) === "duplicado") {
    const { data: livre } = await supabase.rpc("codigo_usina_disponivel", { p_codigo: codigo });
    if (livre === false) return mensagemCodigoUsado(codigo);
  }
  return mensagemErroBanco(error, MSG_ERRO);
}

/**
 * Código de usina livre no sistema todo (migration 0137), a partir de uma base
 * (nome ou código digitado). Livre = a própria base; ocupado = base com sufixo
 * numérico. `null` se a base é curta demais ou a consulta falhou.
 */
export async function codigoUsinaLivre(base: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("sugerir_codigo_usina", { p_base: base });
  if (error) {
    logger.warn({ err: error }, "[usina.codigoUsinaLivre]");
    return null;
  }
  return typeof data === "string" && data ? data : null;
}

/** "Código já usado no sistema; sugestão: XXXX" (sem a sugestão quando não há). */
async function mensagemCodigoUsado(codigo: string): Promise<string> {
  const sugestao = await codigoUsinaLivre(codigo);
  return sugestao ? `Código já usado no sistema; sugestão: ${sugestao}` : "Código já usado no sistema.";
}

/** Liga uma usina do cliente à obra (admin do cliente ou gestor da obra; a RLS decide). */
export async function ligarUsinaObra(
  usinaId: string,
  obraId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { ok: false, error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { error } = await supabase.from("usina_obra").insert({
    tenant_id: tenantId,
    usina_id: usinaId,
    obra_id: obraId,
    criado_por: user.id,
  });
  if (error) {
    logger.warn({ err: error }, "[usina.ligarUsinaObra]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO_VINCULO) };
  }
  return { ok: true };
}

/** Usinas do cliente que ainda não atendem a obra (candidatas a "ligar"). */
export async function listUsinasDisponiveis(obraId: string): Promise<UsinaDisponivel[]> {
  const supabase = await createServerClient();
  const { data: ligadas, error: ligErr } = await supabase
    .from("usina_obra")
    .select("usina_id")
    .eq("obra_id", obraId);
  if (ligErr) {
    logger.warn({ err: ligErr }, "[usina.listUsinasDisponiveis.vinculos]");
    return [];
  }

  let consulta = supabase
    .from("usina")
    .select("id, nome, cnpj, codigo")
    .is("excluido_em", null)
    .eq("ativo", true)
    .order("nome", { ascending: true });
  const ids = (ligadas ?? []).map((l) => l.usina_id as string);
  if (ids.length > 0) consulta = consulta.not("id", "in", `(${ids.join(",")})`);

  const { data, error } = await consulta;
  if (error) {
    logger.warn({ err: error }, "[usina.listUsinasDisponiveis]");
    return [];
  }
  return (data ?? []).map((u) => ({
    id: u.id as string,
    nome: u.nome as string,
    cnpj: (u.cnpj as string | null) ?? null,
    codigo: (u.codigo as string | null) ?? null,
  }));
}

export async function updateUsina(
  id: string,
  obraId: string,
  values: UsinaFormValues,
  dadosBrasilapi: Record<string, unknown> | null = null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  await requireUser();

  // T-250: a usina é do cliente; só altera quem a vê nesta obra (vínculo `usina_obra`).
  if (!(await getUsinaById(id, obraId))) {
    return { ok: false, error: "Acesso negado nesta obra." };
  }

  const { data, error } = await supabase
    .from("usina")
    .update({
      nome: values.nome,
      codigo: values.codigo ?? null,
      cnpj: values.cnpj,
      razao_social: values.razao_social ?? null,
      nome_fantasia: values.nome_fantasia ?? null,
      situacao_cadastral: values.situacao_cadastral ?? null,
      cnae_descricao: values.cnae_descricao ?? null,
      municipio: values.municipio ?? null,
      uf: values.uf ?? null,
      cep: values.cep ?? null,
      latitude: values.latitude ?? null,
      longitude: values.longitude ?? null,
      ativo: values.ativo,
      tecnico_responsavel_id: values.tecnico_responsavel_id ?? null,
      ...(dadosBrasilapi
        ? {
            dados_brasilapi: dadosBrasilapi,
            dados_brasilapi_em: new Date().toISOString(),
          }
        : {}),
    })
    .eq("id", id)
    .select("id");

  if (error) {
    logger.warn({ err: error }, "[usina.updateUsina]");
    return { ok: false, error: await erroDeUsina(supabase, error, values.codigo) };
  }
  // A RLS filtra em silêncio: 0 linhas = sem permissão (não é sucesso).
  if (!data || data.length === 0) {
    return { ok: false, error: MSG_ERRO.rls ?? "Acesso negado nesta obra." };
  }

  return { ok: true };
}

const MSG_ERRO_CODIGO: MensagensErroBanco = {
  rls: "Você não tem acesso para definir o código desta usina.",
  duplicado: "Código já usado no sistema.",
  checagem: "Código inválido: use de 3 a 6 letras ou números.",
  sessao: "Não foi possível confirmar sua sessão. Saia e entre de novo.",
  padrao: "Falha ao definir o código da usina.",
};

/**
 * Define o código de uma usina que ainda NÃO tem (T-250). `.is("codigo", null)` impede
 * trocar um código já definido; 0 linhas = já tem código ou a RLS recusou.
 */
export async function definirCodigoUsina(
  usinaId: string,
  codigo: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  await requireUser();
  const { data, error } = await supabase
    .from("usina")
    .update({ codigo })
    .eq("id", usinaId)
    .is("codigo", null)
    .is("excluido_em", null)
    .select("id");
  if (error) {
    logger.warn({ err: error }, "[usina.definirCodigoUsina]");
    if (classificarErroBanco(error) === "duplicado") return { ok: false, error: await mensagemCodigoUsado(codigo) };
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO_CODIGO) };
  }
  if (!data || data.length === 0) {
    return { ok: false, error: "Esta usina já tem código ou você não tem acesso." };
  }
  return { ok: true };
}

const MSG_ERRO_LOCALIZACAO: MensagensErroBanco = {
  rls: "Só o administrador do cliente ou o gestor da obra altera a usina.",
  checagem: "Coordenada inválida: latitude de -90 a 90 e longitude de -180 a 180, as duas juntas.",
  sessao: "Não foi possível confirmar sua sessão. Saia e entre de novo.",
  padrao: "Falha ao salvar a localização da usina.",
};

/**
 * Grava SÓ latitude e longitude da usina (T-250 4b-d, "Definir localização"); nada de
 * `updateUsina` (manda nulo nos campos não enviados). RLS `usina_update` decide quem pode;
 * 0 linhas = sem acesso ou usina apagada.
 */
export async function definirLocalizacaoUsina(
  usinaId: string,
  latitude: number,
  longitude: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  await requireUser();
  const { data, error } = await supabase
    .from("usina")
    .update({ latitude, longitude })
    .eq("id", usinaId)
    .is("excluido_em", null)
    .select("id");
  if (error) {
    logger.warn({ err: error }, "[usina.definirLocalizacaoUsina]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO_LOCALIZACAO) };
  }
  if (!data || data.length === 0) return { ok: false, error: "Usina não encontrada ou sem acesso." };
  return { ok: true };
}

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado nesta obra.",
  duplicado: "Já existe uma usina com este nome neste cliente ou com este código no sistema.",
  // 23514: formato do código, apagar um código já definido ou coordenada fora da faixa / só uma das duas (0140).
  checagem:
    "Confira o código (3 a 6 letras ou números; não pode ser apagado) e a localização (latitude e longitude juntas, dentro da faixa).",
  sessao: "Não foi possível confirmar sua sessão. Saia e entre de novo.",
  padrao: "Falha ao salvar usina.",
};

const MSG_ERRO_VINCULO: MensagensErroBanco = {
  rls: "Acesso negado nesta obra.",
  duplicado: "Esta usina já está ligada a esta obra.",
  padrao: "Falha ao ligar a usina à obra.",
};

// --------------------------------------------------------------------------
// Lista de opção (T-53 fatia 4 — veio de `lib/trecho/selects.ts`)
// --------------------------------------------------------------------------

/**
 * Lista usinas da obra ativa para o select de filtro + form T-28.
 *
 * Ordena por nome (ASC), exclui inativos e excluídos.
 */
export async function listUsinas(obraId: string): Promise<UsinaOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("usina")
    .select(`id, nome, cnpj, ${SO_DA_OBRA}`)
    .eq("usina_obra.obra_id", obraId)
    .is("excluido_em", null)
    .eq("ativo", true)
    .order("nome", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[usina.listUsinas]");
    return [];
  }

  return (data ?? []).map((u) => ({
    id: u.id as string,
    nome: u.nome as string,
    cnpj: (u.cnpj as string | null) ?? null,
  }));
}
