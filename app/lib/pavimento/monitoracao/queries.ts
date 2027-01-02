import "server-only";
import { requireUser } from "@/lib/auth";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { lerPaginado } from "@/lib/db/paginar";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import type { Formato, Parametro, Pista, ReferenciaKm, Sentido, Situacao } from "./schema";

/**
 * Consultas e escritas simples da monitoração do pavimento. Erro de leitura lança: a tela não mostra lista vazia no lugar dele.
 * A gravação da carga (função do banco) fica em `importar.ts`.
 */

export interface CampanhaPavimento {
  id: string;
  projeto_id: string;
  nome: string;
  executora: string | null;
  contrato_numero: string | null;
  data_ini: string | null;
  data_fim: string | null;
  observacao: string | null;
  criado_em: string;
}

export interface CargaPavimento {
  id: string;
  projeto_id: string;
  campanha_id: string;
  arquivo_nome: string;
  formato: Formato;
  referencia_km: ReferenciaKm;
  criado_em: string;
  cancelado_em: string | null;
  cancelamento_motivo: string | null;
}

/** Uma linha de `vw_leitura_pavimento` (sem a geometria). */
export interface LeituraPavimento {
  id: string;
  carga_id: string;
  aba: string;
  linha: number;
  rodovia: string;
  uf: string;
  sentido: Sentido;
  pista: Pista;
  faixa: string;
  km_origem_ini: number;
  km_origem_fim: number;
  trecho_snv: string;
  km_snv_ini: number;
  km_snv_fim: number;
  km_per_ini: number;
  km_per_fim: number;
  metodo_km: "coordenada" | "km_escrito";
  afastamento_m: number | null;
  parametro: Parametro;
  valor: number | null;
  detalhe: Record<string, number | string> | null;
  medido_em: string;
  observacao: string | null;
  extensao_km: number;
  limite: number | null;
  limite_fonte: string | null;
  limite_extensao_minima_pct: number | null;
  situacao: Situacao;
  alerta: boolean;
}

/** Uma linha de `vw_campanha_pavimento_resumo`. */
export interface ResumoPavimento {
  campanha_id: string;
  parametro: Parametro;
  rodovia: string;
  uf: string;
  sentido: Sentido;
  pista: Pista;
  faixa: string;
  km_lidos: number;
  km_atende: number;
  km_em_risco: number;
  km_nao_atende: number;
  km_sem_leitura: number;
  km_sem_limite: number;
  extensao_minima_pct: number | null;
}

export interface LimitePavimento {
  id: string;
  projeto_id: string;
  parametro: Parametro;
  pista: Pista;
  base_m: 200 | 1000;
  valor: number;
  sentido_limite: "maximo" | "minimo";
  extensao_minima_pct: number | null;
  papel: "contratual" | "alerta";
  vig_ini: string;
  vig_fim: string | null;
  fonte: string | null;
}

export type DadosLimite = Omit<LimitePavimento, "id" | "projeto_id" | "extensao_minima_pct" | "vig_fim" | "fonte"> &
  Partial<Pick<LimitePavimento, "extensao_minima_pct" | "vig_fim" | "fonte">>;

export interface DadosCampanha {
  nome: string;
  executora?: string;
  contrato_numero?: string;
  data_ini?: string;
  data_fim?: string;
  observacao?: string;
}

export interface FiltroLeituras {
  parametro: Parametro;
  rodovia: string;
  uf: string;
  sentido: Sentido;
  pista: Pista;
  faixa: string;
  situacao?: Situacao;
}

const COLUNAS_CAMPANHA = "id, projeto_id, nome, executora, contrato_numero, data_ini, data_fim, observacao, criado_em";
const COLUNAS_CARGA = "id, projeto_id, campanha_id, arquivo_nome, formato, referencia_km, criado_em, cancelado_em, cancelamento_motivo";
const COLUNAS_LEITURA =
  "id, carga_id, aba, linha, rodovia, uf, sentido, pista, faixa, km_origem_ini, km_origem_fim, trecho_snv, km_snv_ini, km_snv_fim, " +
  "km_per_ini, km_per_fim, metodo_km, afastamento_m, parametro, valor, detalhe, medido_em, observacao, extensao_km, limite, " +
  "limite_fonte, limite_extensao_minima_pct, situacao, alerta";
const COLUNAS_LIMITE = "id, projeto_id, parametro, pista, base_m, valor, sentido_limite, extensao_minima_pct, papel, vig_ini, vig_fim, fonte";

/** Erro de leitura sobe com o nome da consulta; o detalhe vai só para o log. */
function falhaDeLeitura(consulta: string, err: unknown, contexto: Record<string, unknown>): never {
  logger.warn({ err, ...contexto }, `[pavimento.monitoracao.${consulta}]`);
  throw new Error(consulta);
}

export async function listCampanhas(projetoId: string): Promise<CampanhaPavimento[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("campanha_pavimento")
    .select(COLUNAS_CAMPANHA)
    .eq("projeto_id", projetoId)
    .order("criado_em", { ascending: false })
    .order("id", { ascending: true });
  if (error) falhaDeLeitura("listCampanhas", error, { projetoId });
  return (data ?? []) as unknown as CampanhaPavimento[];
}

/** `null` quando a campanha não existe ou a RLS a esconde. */
export async function getCampanha(id: string): Promise<CampanhaPavimento | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("campanha_pavimento").select(COLUNAS_CAMPANHA).eq("id", id).maybeSingle();
  if (error) falhaDeLeitura("getCampanha", error, { id });
  return (data as unknown as CampanhaPavimento | null) ?? null;
}

/** A carga pelo id: a concessão dela vem daqui, nunca do formulário. `null` quando não existe ou a RLS a esconde. */
export async function getCarga(id: string): Promise<CargaPavimento | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("carga_pavimento").select(COLUNAS_CARGA).eq("id", id).maybeSingle();
  if (error) falhaDeLeitura("getCarga", error, { id });
  return (data as unknown as CargaPavimento | null) ?? null;
}

/** Todas as cargas da campanha, as canceladas também (a tela as mostra com o motivo). A mais nova primeiro. */
export async function listCargas(campanhaId: string): Promise<CargaPavimento[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("carga_pavimento")
    .select(COLUNAS_CARGA)
    .eq("campanha_id", campanhaId)
    .order("criado_em", { ascending: false })
    .order("id", { ascending: true });
  if (error) falhaDeLeitura("listCargas", error, { campanhaId });
  return (data ?? []) as unknown as CargaPavimento[];
}

/** Leituras de um trecho da campanha (cargas canceladas ficam fora pela visão). Todas as páginas, em ordem estável. */
export async function listLeituras(campanhaId: string, filtro: FiltroLeituras): Promise<LeituraPavimento[]> {
  const supabase = await createServerClient();
  const r = await lerPaginado<LeituraPavimento>(() => {
    let q = supabase
      .from("vw_leitura_pavimento")
      .select(COLUNAS_LEITURA)
      .eq("campanha_id", campanhaId)
      .eq("parametro", filtro.parametro)
      .eq("rodovia", filtro.rodovia)
      .eq("uf", filtro.uf)
      .eq("sentido", filtro.sentido)
      .eq("pista", filtro.pista)
      .eq("faixa", filtro.faixa);
    if (filtro.situacao) q = q.eq("situacao", filtro.situacao);
    return q;
  }, ["km_per_ini", "km_per_fim", "id"]);
  if (!r.ok) falhaDeLeitura("listLeituras", r.error, { campanhaId });
  return r.rows;
}

/** Km por situação em cada parâmetro, rodovia, sentido, pista e faixa da campanha. */
export async function getResumo(campanhaId: string): Promise<ResumoPavimento[]> {
  const supabase = await createServerClient();
  const r = await lerPaginado<ResumoPavimento>(
    () => supabase.from("vw_campanha_pavimento_resumo").select("*").eq("campanha_id", campanhaId),
    ["parametro", "rodovia", "uf", "sentido", "pista", "faixa"]
  );
  if (!r.ok) falhaDeLeitura("getResumo", r.error, { campanhaId });
  return r.rows;
}

export async function listLimites(projetoId: string): Promise<LimitePavimento[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("limite_pavimento")
    .select(COLUNAS_LIMITE)
    .eq("projeto_id", projetoId)
    .order("parametro", { ascending: true })
    .order("pista", { ascending: true })
    .order("papel", { ascending: true })
    .order("base_m", { ascending: true })
    .order("vig_ini", { ascending: true })
    .order("id", { ascending: true });
  if (error) falhaDeLeitura("listLimites", error, { projetoId });
  return (data ?? []) as unknown as LimitePavimento[];
}

// ---------------------------------------------------------------------------
// Escritas
// ---------------------------------------------------------------------------

const SEM_PERMISSAO = "Seu papel nesta concessão não permite esta alteração.";

const MSG_CAMPANHA: MensagensErroBanco = {
  rls: SEM_PERMISSAO,
  duplicado: "Já existe uma campanha com este nome nesta concessão.",
  checagem: "Confira o nome e o período da campanha.",
  padrao: "Não foi possível salvar a campanha. Tente de novo; se continuar, avise o suporte.",
};

const MSG_LIMITE: MensagensErroBanco = {
  rls: "Só o administrador do cliente salva limites.",
  exclusao: "Já existe limite deste parâmetro, pista, base e papel com vigência que se sobrepõe a esta. Ajuste as datas de vigência.",
  checagem: "Confira os valores do limite e as datas de vigência.",
  padrao: "Não foi possível salvar o limite. Tente de novo; se continuar, avise o suporte.",
};

const MSG_CANCELAMENTO: MensagensErroBanco = {
  rls: SEM_PERMISSAO,
  duplicado: "Esta carga já foi cancelada.",
  padrao: "Não foi possível cancelar a carga. Tente de novo; se continuar, avise o suporte.",
};

export async function criarCampanha(
  projetoId: string,
  dados: DadosCampanha
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { ok: false, error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }
  const { data, error } = await supabase
    .from("campanha_pavimento")
    .insert({
      tenant_id: tenantId,
      projeto_id: projetoId,
      criado_por: user.id,
      nome: dados.nome,
      executora: dados.executora ?? null,
      contrato_numero: dados.contrato_numero ?? null,
      data_ini: dados.data_ini ?? null,
      data_fim: dados.data_fim ?? null,
      observacao: dados.observacao ?? null,
    })
    .select("id")
    .single();
  if (error || !data) {
    logger.warn({ err: error, projetoId }, "[pavimento.monitoracao.criarCampanha]");
    return { ok: false, error: mensagemErroBanco(error, MSG_CAMPANHA) };
  }
  return { ok: true, id: (data as { id: string }).id };
}

/** Sem `id` cria o limite na concessão; com `id` corrige o limite que já existe (a RLS confere o administrador). */
export async function salvarLimite(
  projetoId: string,
  dados: DadosLimite,
  id?: string
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const campos = {
    parametro: dados.parametro,
    pista: dados.pista,
    base_m: dados.base_m,
    valor: dados.valor,
    sentido_limite: dados.sentido_limite,
    extensao_minima_pct: dados.extensao_minima_pct ?? null,
    papel: dados.papel,
    vig_ini: dados.vig_ini,
    vig_fim: dados.vig_fim ?? null,
    fonte: dados.fonte ?? null,
  };
  let resposta;
  if (id) {
    resposta = await supabase.from("limite_pavimento").update(campos).eq("id", id).eq("projeto_id", projetoId).select("id").single();
  } else {
    const user = await requireUser();
    const tenantId = await resolveTenantId(supabase, user.id);
    if (!tenantId) {
      return { ok: false, error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
    }
    resposta = await supabase
      .from("limite_pavimento")
      .insert({ ...campos, tenant_id: tenantId, projeto_id: projetoId })
      .select("id")
      .single();
  }
  const { data, error } = resposta;
  if (error || !data) {
    logger.warn({ err: error, projetoId }, "[pavimento.monitoracao.salvarLimite]");
    return { ok: false, error: mensagemErroBanco(error, MSG_LIMITE) };
  }
  return { ok: true, id: (data as { id: string }).id };
}

export async function cancelarCarga(cargaId: string, motivo: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { error } = await supabase.rpc("cancelar_carga_pavimento", { p_carga: cargaId, p_motivo: motivo });
  if (error) {
    logger.warn({ err: error, cargaId }, "[pavimento.monitoracao.cancelarCarga]");
    if (error.code === "P0002") return { ok: false, error: "Esta carga não existe mais. Atualize a página." };
    return { ok: false, error: mensagemErroBanco(error, MSG_CANCELAMENTO) };
  }
  return { ok: true };
}
