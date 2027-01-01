/**
 * Queries do Equipamento (T-69).
 * Tenant-scoped (RLS: mig 0026). Espelha lib/empreiteira/queries.ts.
 */

import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { MSG_TIPOS_NAO_GRAVADOS, replaceTiposEnsaio } from "@/lib/ensaio/tipos_vinculo";
import { logger } from "@/lib/logger";
import { parseEquipamentoIdentifier } from "./identifier";
import type {
  EquipamentoListRow,
  EquipamentoDetalheRow,
  EquipamentoFormValues,
} from "./schema";


export async function listEquipamentos(): Promise<EquipamentoListRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("equipamento")
    .select("id, codigo, descricao, marca, data_validade, ativo")
    .is("excluido_em", null)
    .order("codigo", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[equipamento.listEquipamentos]");
    return [];
  }

  return (data ?? []) as unknown as EquipamentoListRow[];
}

export async function getEquipamentoById(
  id: string
): Promise<EquipamentoDetalheRow | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("equipamento")
    .select(
      "id, codigo, descricao, tipo, marca, numero_certificado, data_calibracao, data_validade, observacao, ativo, criado_em"
    )
    .eq("id", id)
    .is("excluido_em", null)
    .maybeSingle();

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[equipamento.getEquipamentoById]");
    return null;
  }

  const { data: tiposRows } = await supabase
    .from("equipamento_tipo_ensaio")
    .select("tipo_ensaio")
    .eq("equipamento_id", id);

  return {
    ...(data as unknown as Omit<EquipamentoDetalheRow, "tipos_ensaio">),
    tipos_ensaio: (tiposRows ?? []).map((r) => r.tipo_ensaio as string),
  };
}

export async function createEquipamento(
  values: EquipamentoFormValues
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("equipamento")
    .insert({
      tenant_id: tenantId,
      descricao: values.descricao,
      tipo: values.tipo ?? null,
      marca: values.marca ?? null,
      numero_certificado: values.numero_certificado ?? null,
      data_calibracao: values.data_calibracao ?? null,
      data_validade: values.data_validade ?? null,
      observacao: values.observacao ?? null,
      ativo: values.ativo,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[equipamento.createEquipamento]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }

  if (values.tipos_ensaio.length > 0) {
    const gravou = await replaceTiposEnsaio(supabase, "equipamento_tipo_ensaio", "equipamento_id", tenantId, data.id as string, values.tipos_ensaio);
    if (!gravou) return { id: data.id, error: MSG_TIPOS_NAO_GRAVADOS };
  }

  return { id: data.id };
}

export async function updateEquipamento(
  id: string,
  values: EquipamentoFormValues
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { ok: false, error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("equipamento")
    .update({
      descricao: values.descricao,
      tipo: values.tipo ?? null,
      marca: values.marca ?? null,
      numero_certificado: values.numero_certificado ?? null,
      data_calibracao: values.data_calibracao ?? null,
      data_validade: values.data_validade ?? null,
      observacao: values.observacao ?? null,
      ativo: values.ativo,
    })
    .eq("id", id)
    .select("id");

  // Sem acesso, o banco não muda a linha e também não devolve erro.
  if (error || !data?.length) {
    logger.warn({ err: error }, "[equipamento.updateEquipamento]");
    return { ok: false, error: error ? mensagemErroBanco(error, MSG_ERRO) : MSG_ERRO.rls! };
  }

  const gravou = await replaceTiposEnsaio(supabase, "equipamento_tipo_ensaio", "equipamento_id", tenantId, id, values.tipos_ensaio);
  return gravou ? { ok: true } : { ok: false, error: MSG_TIPOS_NAO_GRAVADOS };
}

export interface EquipamentoComTipos {
  id: string;
  codigo: string;
  descricao: string;
  data_validade: string | null;
  tipos_ensaio: readonly string[];
}

/**
 * Equipamentos ativos + capacidades declaradas, para o form de ensaio
 * filtrar client-side por `tipo` selecionado (evita round-trip por
 * mudança de tipo — mesmo padrão de `ENSAIO_CATALOGO` já enviado inteiro
 * ao client).
 */
export async function listEquipamentosComTipos(): Promise<EquipamentoComTipos[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("equipamento")
    .select("id, codigo, descricao, data_validade, equipamento_tipo_ensaio(tipo_ensaio)")
    .is("excluido_em", null)
    .eq("ativo", true)
    .order("codigo", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[equipamento.listEquipamentosComTipos]");
    return [];
  }

  return (data ?? []).map((r) => ({
    id: r.id as string,
    codigo: r.codigo as string,
    descricao: r.descricao as string,
    data_validade: r.data_validade as string | null,
    tipos_ensaio: (
      (r.equipamento_tipo_ensaio ?? []) as { tipo_ensaio: string }[]
    ).map((t) => t.tipo_ensaio),
  }));
}

/**
 * Vincula equipamento(s) a um ensaio já criado (snapshot — sem
 * retroatividade, decisão fechada com o usuário). Falha ao vincular NÃO
 * desfaz o ensaio (já persistido) — mesmo padrão de tolerância a falha do
 * recálculo de FP em `createEnsaioAction`.
 */
export async function linkEquipamentosToEnsaio(
  ensaioId: string,
  equipamentoIds: readonly string[]
): Promise<void> {
  if (equipamentoIds.length === 0) return;

  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return;

  const rows = equipamentoIds.map((equipamento_id) => ({
    tenant_id: tenantId,
    ensaio_id: ensaioId,
    equipamento_id,
  }));
  const { error } = await supabase.from("ensaio_equipamento").insert(rows);
  if (error) {
    logger.warn({ err: error }, "[equipamento.linkEquipamentosToEnsaio]");
  }
}

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado — só admin do tenant ou gestor de obra podem cadastrar equipamento.",
  duplicado: "Já existe um equipamento com este código neste tenant.",
  padrao: "Falha ao salvar equipamento.",
};

export { parseEquipamentoIdentifier } from "./identifier";

// ---------------------------------------------------------------------------
// QR de equipamento (0045) — resolução por identificador e vínculo com ficha.
// ---------------------------------------------------------------------------


/**
 * Resolve um equipamento pelo que veio do QR (URL) ou da digitação manual
 * (código EQ-XXXXXX / UUID). RLS filtra por tenant — código de outro tenant
 * simplesmente não é encontrado.
 */
export async function getEquipamentoByIdentifier(
  valor: string
): Promise<EquipamentoDetalheRow | null> {
  const parsed = parseEquipamentoIdentifier(valor);
  if (!parsed) return null;
  if (parsed.id) return getEquipamentoById(parsed.id);

  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("equipamento")
    .select("id")
    .eq("codigo", parsed.codigo as string)
    .is("excluido_em", null)
    .maybeSingle();
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[equipamento.getEquipamentoByIdentifier]");
    return null;
  }
  return getEquipamentoById(data.id as string);
}

/**
 * Vínculo ficha↔equipamento (0045) — espelho do linkEquipamentosToEnsaio:
 * insert direto (unique ficha+equipamento; conflito é silencioso como no
 * ensaio — re-submit não duplica).
 */
export async function linkEquipamentosToFicha(
  fichaId: string,
  equipamentoIds: readonly string[]
): Promise<void> {
  if (equipamentoIds.length === 0) return;

  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) return;

  const rows = equipamentoIds.map((equipamento_id) => ({
    tenant_id: tenantId,
    ficha_id: fichaId,
    equipamento_id,
  }));
  const { error } = await supabase.from("ficha_equipamento").insert(rows);
  if (error && !/duplicate key/i.test(error.message)) {
    logger.warn({ err: error }, "[equipamento.linkEquipamentosToFicha]");
  }
}
