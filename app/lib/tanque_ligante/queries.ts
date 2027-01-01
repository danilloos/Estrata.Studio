import "server-only";
import { mensagemErroBanco, type MensagensErroBanco } from "@/lib/db/erro";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import type {
  TanqueLiganteInsertPayload,
  TanqueLiganteRow,
  TanqueOption,
} from "./schema";

const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado — só admin do tenant ou gestor de obra podem gerenciar tanques.",
  duplicado: "Já existe um tanque com este código nesta usina.",
  padrao: "Falha ao salvar o tanque. Tente novamente; se persistir, contate o suporte.",
};

/** Tanques de uma usina, com o volume da última medição válida da conta do ligante. Nulo = não foi possível ler. */
export async function listTanquesByUsina(usinaId: string): Promise<TanqueLiganteRow[] | null> {
  const supabase = await createServerClient();
  const [tanques, contas] = await Promise.all([
    supabase
      .from("tanque_ligante")
      .select("id, codigo, capacidade_m3, ativo, densidade_estoque_kgm3, ligante:ligante(nome, codigo)")
      .eq("usina_id", usinaId)
      .order("codigo", { ascending: true }),
    supabase.from("ligante_conta").select("id").eq("usina_id", usinaId),
  ]);
  if (tanques.error) {
    logger.warn({ err: tanques.error }, "[tanque_ligante.listTanquesByUsina]");
    return null;
  }

  const medicoes = await Promise.all(
    (contas.data ?? []).map((c) =>
      supabase
        .from("ligante_medicao")
        .select("medido_em, tanques")
        .eq("conta_id", c.id)
        .is("anulada_em", null)
        .order("medido_em", { ascending: false })
        .limit(1)
    )
  );
  const erro = contas.error ?? medicoes.find((m) => m.error)?.error;
  if (erro) logger.warn({ err: erro }, "[tanque_ligante.listTanquesByUsina] medições");
  const volumeDe = new Map(
    medicoes.flatMap((m) =>
      ((m.data ?? []) as { medido_em: string; tanques: { tanque_id: string; volume_m3: number }[] | null }[]).flatMap((x) =>
        (x.tanques ?? []).map((q) => [q.tanque_id, { volumeM3: Number(q.volume_m3), em: x.medido_em }] as const)
      )
    )
  );

  return ((tanques.data ?? []) as unknown as { id: string; codigo: string; capacidade_m3: string | number; ativo: boolean; densidade_estoque_kgm3: string | number | null; ligante: { nome: string; codigo: string } | null }[]).map((q) => ({
    tanque_id: q.id,
    codigo: q.codigo,
    ligante_nome: q.ligante?.nome ?? "",
    ligante_codigo: q.ligante?.codigo ?? "",
    capacidade_m3: Number(q.capacidade_m3),
    ativo: q.ativo,
    densidade20: q.densidade_estoque_kgm3 === null ? null : Number(q.densidade_estoque_kgm3),
    medicao: erro ? "indisponivel" : (volumeDe.get(q.id) ?? null),
  }));
}

/**
 * Tanques ATIVOS de uma obra inteira, pro `<select>` de destino em NF-e —
 * NF-e não é lançada dentro do drill-down de uma usina, então o filtro por
 * usina/ligante escolhidos no form acontece client-side (options já vêm com
 * `usina_id`/`ligante_id` pra isso).
 */
export async function listTanquesForSelect(obraId: string): Promise<TanqueOption[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tanque_ligante")
    .select("id, codigo, usina_id, ligante_id")
    .eq("obra_id", obraId)
    .eq("ativo", true)
    .order("codigo", { ascending: true });

  if (error) {
    logger.warn({ err: error }, "[tanque_ligante.listTanquesForSelect]");
    return [];
  }

  return (data ?? []) as unknown as TanqueOption[];
}

export async function createTanqueLigante(
  payload: TanqueLiganteInsertPayload
): Promise<{ id?: string; error?: string }> {
  const supabase = await createServerClient();
  const user = await requireUser();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { error: "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente." };
  }

  const { data, error } = await supabase
    .from("tanque_ligante")
    .insert({
      tenant_id: tenantId,
      obra_id: payload.obra_id,
      usina_id: payload.usina_id,
      ligante_id: payload.ligante_id,
      codigo: payload.codigo,
      capacidade_m3: payload.capacidade_m3,
      densidade_estoque_kgm3: payload.densidade_estoque_kgm3,
      observacao: payload.observacao,
      criado_por: user.id,
    })
    .select("id")
    .single();

  if (error) {
    logger.warn({ err: error }, "[tanque_ligante.createTanqueLigante]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  return { id: data.id as string };
}

/** Densidade a 20 °C do cadastro do tanque; nulo apaga. Nenhuma linha gravada = a RLS negou (só a gestão escreve). */
export async function definirDensidadeTanque(
  usinaId: string,
  tanqueId: string,
  densidade: number | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tanque_ligante")
    .update({ densidade_estoque_kgm3: densidade })
    .eq("id", tanqueId)
    .eq("usina_id", usinaId)
    .select("id");
  if (error || !data?.length) {
    logger.warn({ err: error }, "[tanque_ligante.definirDensidadeTanque]");
    return { ok: false, error: error ? mensagemErroBanco(error, MSG_ERRO) : MSG_ERRO.rls! };
  }
  return { ok: true };
}

/** Desativa um tanque (soft — histórico de NF-e/ajustes não some). */
export async function desativarTanqueLigante(
  tanqueId: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tanque_ligante")
    .update({ ativo: false })
    .eq("id", tanqueId)
    .select("id");

  // Sem acesso, o banco não muda a linha e também não devolve erro.
  if (error || !data?.length) {
    logger.warn({ err: error }, "[tanque_ligante.desativarTanqueLigante]");
    return { ok: false, error: error ? mensagemErroBanco(error, MSG_ERRO) : MSG_ERRO.rls! };
  }
  return { ok: true };
}
