/**
 * Queries do Laboratório (T-72). Tenant-scoped (RLS: mig 0027).
 * Espelha lib/empreiteira/queries.ts + lib/equipamento/queries.ts.
 */

import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { MSG_TIPOS_NAO_GRAVADOS, replaceTiposEnsaio } from "@/lib/ensaio/tipos_vinculo";
import { logger } from "@/lib/logger";
import type {
  LaboratorioListRow,
  LaboratorioDetalheRow,
  LaboratorioFormValues,
  ResponsavelLaboratorio,
} from "./schema";


export async function listLaboratorios(): Promise<LaboratorioListRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("laboratorio")
    .select("id, nome, cnpj, tipo_dono, municipio, uf, ativo")
    .is("excluido_em", null)
    .order("nome", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[laboratorio.listLaboratorios]");
    return [];
  }

  return (data ?? []) as unknown as LaboratorioListRow[];
}

export async function getLaboratorioById(
  id: string
): Promise<LaboratorioDetalheRow | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("laboratorio")
    .select(
      "id, nome, cnpj, tipo_dono, empreiteira_id, endereco, municipio, uf, latitude, longitude, contato_nome, contato_email, contato_tel, ativo, criado_em, empreiteira:empreiteira_id(nome)"
    )
    .eq("id", id)
    .is("excluido_em", null)
    .maybeSingle();

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[laboratorio.getLaboratorioById]");
    return null;
  }

  const [{ data: tiposRows }, { data: obrasRows }] = await Promise.all([
    supabase.from("laboratorio_tipo_ensaio").select("tipo_ensaio").eq("laboratorio_id", id),
    supabase
      .from("obra_laboratorio")
      .select("ativa, obra:obra_id(id, nome)")
      .eq("laboratorio_id", id)
      .is("excluido_em", null),
  ]);

  const empreiteira = data.empreiteira as unknown as { nome: string } | null;

  return {
    id: data.id as string,
    nome: data.nome as string,
    cnpj: data.cnpj as string | null,
    tipo_dono: data.tipo_dono as LaboratorioDetalheRow["tipo_dono"],
    empreiteira_id: data.empreiteira_id as string | null,
    empreiteira_nome: empreiteira?.nome ?? null,
    endereco: data.endereco as string | null,
    municipio: data.municipio as string | null,
    uf: data.uf as string | null,
    latitude: data.latitude as number | null,
    longitude: data.longitude as number | null,
    contato_nome: data.contato_nome as string | null,
    contato_email: data.contato_email as string | null,
    contato_tel: data.contato_tel as string | null,
    ativo: data.ativo as boolean,
    criado_em: data.criado_em as string,
    tipos_ensaio: (tiposRows ?? []).map((r) => r.tipo_ensaio as string),
    obras_habilitadas: (obrasRows ?? []).map((r) => {
      const obra = r.obra as unknown as { id: string; nome: string } | null;
      return {
        obra_id: obra?.id ?? "",
        obra_nome: obra?.nome ?? "—",
        ativa: r.ativa as boolean,
      };
    }),
  };
}

export async function createLaboratorio(
  values: LaboratorioFormValues
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("laboratorio")
    .insert({
      tenant_id: tenantId,
      nome: values.nome,
      cnpj: values.cnpj,
      tipo_dono: values.tipo_dono,
      empreiteira_id: values.empreiteira_id ?? null,
      endereco: values.endereco ?? null,
      municipio: values.municipio ?? null,
      uf: values.uf ?? null,
      latitude: values.latitude ?? null,
      longitude: values.longitude ?? null,
      contato_nome: values.contato_nome ?? null,
      contato_email: values.contato_email ?? null,
      contato_tel: values.contato_tel ?? null,
      ativo: values.ativo,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[laboratorio.createLaboratorio]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }

  if (values.tipos_ensaio.length > 0) {
    const gravou = await replaceTiposEnsaio(supabase, "laboratorio_tipo_ensaio", "laboratorio_id", tenantId, data.id as string, values.tipos_ensaio);
    if (!gravou) return { id: data.id, error: MSG_TIPOS_NAO_GRAVADOS };
  }

  return { id: data.id };
}

export async function updateLaboratorio(
  id: string,
  values: LaboratorioFormValues
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { ok: false, error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("laboratorio")
    .update({
      nome: values.nome,
      cnpj: values.cnpj,
      tipo_dono: values.tipo_dono,
      empreiteira_id: values.empreiteira_id ?? null,
      endereco: values.endereco ?? null,
      municipio: values.municipio ?? null,
      uf: values.uf ?? null,
      latitude: values.latitude ?? null,
      longitude: values.longitude ?? null,
      contato_nome: values.contato_nome ?? null,
      contato_email: values.contato_email ?? null,
      contato_tel: values.contato_tel ?? null,
      ativo: values.ativo,
    })
    .eq("id", id)
    .select("id");

  // Sem acesso, o banco não muda a linha e também não devolve erro.
  if (error || !data?.length) {
    logger.warn({ err: error }, "[laboratorio.updateLaboratorio]");
    return { ok: false, error: error ? mensagemErroBanco(error, MSG_ERRO) : MSG_ERRO.rls! };
  }

  const gravou = await replaceTiposEnsaio(supabase, "laboratorio_tipo_ensaio", "laboratorio_id", tenantId, id, values.tipos_ensaio);
  return gravou ? { ok: true } : { ok: false, error: MSG_TIPOS_NAO_GRAVADOS };
}

export interface ObraOption {
  id: string;
  nome: string;
}

/** Obras visíveis ao caller (RLS filtra por tenant+membership) — para o toggle de habilitação. */
export async function listObrasParaHabilitacao(): Promise<ObraOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra")
    .select("id, nome")
    .order("nome", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[laboratorio.listObrasParaHabilitacao]");
    return [];
  }
  return (data ?? []) as unknown as ObraOption[];
}

/**
 * Habilita/desabilita um laboratório para uma obra (upsert em
 * obra_laboratorio). RLS exige admin do tenant OU gestor DAQUELA obra.
 */
export async function setObraLaboratorio(
  obraId: string,
  laboratorioId: string,
  ativa: boolean
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { ok: false, error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { error } = await supabase
    .from("obra_laboratorio")
    .upsert(
      {
        tenant_id: tenantId,
        obra_id: obraId,
        laboratorio_id: laboratorioId,
        ativa,
        criado_por: user.id,
      },
      { onConflict: "obra_id,laboratorio_id" }
    );

  if (error) {
    logger.warn({ err: error }, "[laboratorio.setObraLaboratorio]");
    return { ok: false, error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { ok: true };
}

/** Laboratoristas responsáveis e, para o administrador, quem mais pode ser marcado. `null` = não deu para ler. */
export async function listResponsaveis(laboratorioId: string): Promise<ResponsavelLaboratorio[] | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("laboratorio_responsaveis", { p_laboratorio: laboratorioId });
  if (error) {
    logger.warn({ err: error }, "[laboratorio.listResponsaveis]");
    return null;
  }
  return (data ?? []) as unknown as ResponsavelLaboratorio[];
}

const MSG_RESPONSAVEL: MensagensErroBanco = {
  rls: "Só o administrador marca o laboratorista responsável.",
  referencia: "Esta pessoa não pode ser marcada. Escolha quem tem o papel Laboratório e está ligado a este laboratório, ou o operador de uma obra ligada a ele.",
  padrao: "Não foi possível salvar o responsável. Atualize a página e tente de novo.",
};

/** Marca (com a função) ou, com `funcao` nula, desmarca. O banco confere quem pode marcar e quem pode ser marcado. */
export async function setResponsavel(laboratorioId: string, usuarioId: string, funcao: string | null): Promise<{ error?: string }> {
  const supabase = await createServerClient();
  const alvo = { p_laboratorio: laboratorioId, p_usuario: usuarioId };
  const { error } =
    funcao === null
      ? await supabase.rpc("desmarcar_responsavel_laboratorio", alvo)
      : await supabase.rpc("marcar_responsavel_laboratorio", { ...alvo, p_funcao: funcao });
  if (error) {
    logger.warn({ err: error }, "[laboratorio.setResponsavel]");
    return { error: mensagemErroBanco(error, MSG_RESPONSAVEL) };
  }
  return {};
}

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado — só admin do tenant ou gestor de obra podem cadastrar laboratório.",
  duplicado: "Já existe um laboratório com este CNPJ neste tenant.",
  padrao: "Falha ao salvar laboratório.",
};
