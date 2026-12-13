import "server-only";

import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { mensagemErroBanco } from "@/lib/db/erro";
import type { LimiteTipo } from "@/lib/limite_aceite/schema";
import { recalcularFichasAbertas } from "@/lib/ficha/recalculo";
import { notificarRecalculoConcluido } from "@/lib/notifications/templates";
import { logger } from "@/lib/logger";

/**
 * Status do recálculo em segundo plano (T-227 S2.5, C34–C36; CONTRACT DECISÃO-48).
 * Lista única: espelha o CHECK de `recalculo_job.status` (0121); a paridade é
 * testada em `lib/__tests__/recalculo_job_paridade_sql.test.ts`.
 */
export const RECALCULO_JOB_STATUS = ["pendente", "rodando", "concluido", "falhou", "interrompido"] as const;
export type RecalculoJobStatus = (typeof RECALCULO_JOB_STATUS)[number];

/**
 * ponytail: `rodando` sem batimento (`vivo_em`, ou `iniciado_em` se nunca bateu) há mais que isto =
 * o processo morreu (deploy/reinício); vira `interrompido`. O processador bate a cada 10 fichas.
 */
export const RECALCULO_JOB_TIMEOUT_MIN = 15;

export interface RecalculoJob {
  id: string;
  tenant_id: string;
  obra_id: string | null;
  tipo: string;
  status: RecalculoJobStatus;
  recalculadas: number;
  falhas: number;
  erro: string | null;
  solicitado_por: string;
  criado_em: string;
  iniciado_em: string | null;
  concluido_em: string | null;
  vivo_em: string | null;
  total: number;
}

const MSG_ERRO = {
  rls: "Sem permissão para pedir o recálculo.",
  duplicado: "Já existe um recálculo rodando para este escopo.",
  padrao: "Não foi possível registrar o pedido de recálculo.",
};

/** Cria o job `pendente` pela conexão do usuário (RLS valida tenant e papel). */
export async function criarJobRecalculo(args: {
  obraId: string | null;
  tipo: LimiteTipo;
}): Promise<{ ok: true; job: RecalculoJob } | { ok: false; erro: string }> {
  const ctx = await autorizar();
  if (!ctx || !ctx.tenantId || !podeAdministrar(ctx)) return { ok: false, erro: MSG_ERRO.rls };

  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("recalculo_job")
    .insert({ tenant_id: ctx.tenantId, obra_id: args.obraId, tipo: args.tipo, solicitado_por: ctx.userId })
    .select("*")
    .single();
  if (error || !data) return { ok: false, erro: mensagemErroBanco(error, MSG_ERRO) };
  return { ok: true, job: data as RecalculoJob };
}

/** `rodando` sem batimento recente: o processo morreu. */
function travado(j: { iniciado_em: string | null; vivo_em?: string | null }): boolean {
  const ultimo = j.vivo_em ?? j.iniciado_em;
  return Boolean(ultimo) && new Date(ultimo as string).getTime() < Date.now() - RECALCULO_JOB_TIMEOUT_MIN * 60_000;
}

/**
 * Marca `interrompido` os `rodando` travados que `leitura` enxerga (filtrada por tenant quando dado).
 * A gravação é sempre pela conexão do dono, só nos ids achados e só se ainda `rodando`.
 */
async function interromperTravados(leitura: { from: (t: string) => any }, tenantId?: string): Promise<void> {
  let q = leitura.from("recalculo_job").select("id, iniciado_em, vivo_em").eq("status", "rodando");
  if (tenantId) q = q.eq("tenant_id", tenantId);
  const { data } = await q;
  const velhos = ((data ?? []) as { id: string; iniciado_em: string | null; vivo_em: string | null }[]).filter(travado).map((j) => j.id);
  if (velhos.length === 0) return;
  await createAdminClient()
    .from("recalculo_job")
    .update({ status: "interrompido", concluido_em: new Date().toISOString() })
    .in("id", velhos)
    .eq("status", "rodando");
}

/**
 * Pendentes do CLIENTE pedidos por `solicitadoPor` (DECISÃO-49 e), do mais antigo ao mais novo, só os que a
 * trava deixa rodar agora (DECISÃO-50): escopo cliente exige tenant sem `rodando`; obra exige que não haja
 * `rodando` de escopo cliente nem da mesma obra. Antes, interrompe os `rodando` travados (fila nunca presa).
 * Leitura só para escolher candidatos; quem decide é `marcarRodando` (função do banco, sob lock). Conexão do dono.
 */
export async function jobsPendentesProntos(tenantId: string, solicitadoPor: string): Promise<RecalculoJob[]> {
  const admin = createAdminClient();
  await interromperTravados(admin, tenantId);
  const rodando = await admin.from("recalculo_job").select("id, obra_id").eq("tenant_id", tenantId).eq("status", "rodando");
  if (rodando.error) throw new Error(rodando.error.message);
  const rod = (rodando.data ?? []) as { obra_id: string | null }[];

  const { data, error } = await admin
    .from("recalculo_job")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("solicitado_por", solicitadoPor)
    .eq("status", "pendente")
    .order("criado_em", { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as RecalculoJob[]).filter((j) =>
    j.obra_id === null ? rod.length === 0 : !rod.some((r) => r.obra_id === null || r.obra_id === j.obra_id)
  );
}

/**
 * Fila parada? Se o usuário logado tem `pendente` que pode rodar agora, devolve quem deve disparar o
 * processador (DECISÃO-49 d). Chamada pela listagem da tela, que agenda o `after()`.
 */
export async function filaPendenteDoUsuario(): Promise<{ tenantId: string; userId: string } | null> {
  const ctx = await autorizar();
  if (!ctx || !ctx.tenantId || !podeAdministrar(ctx)) return null;
  const jobs = await jobsPendentesProntos(ctx.tenantId, ctx.userId);
  return jobs.length > 0 ? { tenantId: ctx.tenantId, userId: ctx.userId } : null;
}

/**
 * pendente → rodando pela função `recalculo_job_marcar_rodando` (0121, DECISÃO-50): ela aplica a trava
 * (um por obra, escopo cliente exclusivo) sob lock por tenant. `false` se não pôde rodar ou a chamada falhou.
 */
export async function marcarRodando(id: string): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("recalculo_job_marcar_rodando", { p_job: id });
  return !error && data === true;
}

/** Batimento: marca o job vivo e grava o total de fichas. Só sobre `rodando`. */
export async function registrarBatimento(id: string, total: number): Promise<void> {
  const { error } = await createAdminClient()
    .from("recalculo_job")
    .update({ vivo_em: new Date().toISOString(), total })
    .eq("id", id)
    .eq("status", "rodando");
  if (error) throw new Error(error.message);
}

/** Só escreve sobre `rodando`: um job já `interrompido` não é ressuscitado (DECISÃO-49 c). */
export async function concluirJob(id: string, r: { recalculadas: number; falhas: number }): Promise<void> {
  const { error } = await createAdminClient()
    .from("recalculo_job")
    .update({ status: "concluido", recalculadas: r.recalculadas, falhas: r.falhas, concluido_em: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "rodando");
  if (error) throw new Error(error.message);
}

export async function falharJob(id: string, erro: string): Promise<void> {
  const { error } = await createAdminClient()
    .from("recalculo_job")
    .update({ status: "falhou", erro, concluido_em: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "rodando");
  if (error) throw new Error(error.message);
}

/**
 * Jobs recentes do escopo, do mais novo ao mais antigo. Antes de listar, marca
 * `interrompido` todo `rodando` travado (sem batimento há `RECALCULO_JOB_TIMEOUT_MIN`).
 */
export async function listarJobsRecentes(obraId: string | null, limite = 10): Promise<RecalculoJob[]> {
  const supabase = await createServerClient();
  // Travados lidos pela conexão do USUÁRIO: a RLS limita ao tenant dele.
  await interromperTravados(supabase);

  let q = supabase.from("recalculo_job").select("*");
  q = obraId ? q.eq("obra_id", obraId) : q.is("obra_id", null);
  const { data, error } = await q.order("criado_em", { ascending: false }).limit(limite);
  if (error) throw new Error(error.message);
  return (data ?? []) as RecalculoJob[];
}

/** E-mail de quem pediu; falha aqui nunca muda o status do job (só log). */
async function avisarSolicitante(
  job: RecalculoJob,
  status: "concluido" | "falhou",
  r: { recalculadas: number; falhas: number; erro?: string }
) {
  try {
    const admin = createAdminClient();
    const { data: u } = await admin.from("app_user").select("email").eq("id", job.solicitado_por).maybeSingle();
    const para = (u as { email?: string } | null)?.email;
    if (!para) return;
    let escopo = "Cliente";
    if (job.obra_id) {
      const { data: o } = await admin.from("obra").select("nome").eq("id", job.obra_id).maybeSingle();
      escopo = (o as { nome?: string } | null)?.nome ?? "Obra";
    }
    await notificarRecalculoConcluido({ para, escopo, tipo: job.tipo, status, ...r });
  } catch (err) {
    logger.warn({ err, jobId: job.id }, "[recalculo_job] e-mail de fim do recálculo não enviado");
  }
}

/** Erro de bookkeeping (gravar status/batimento) é só log: não troca o resultado do recálculo nem derruba o laço. */
async function semDerrubar(jobId: string, o: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    logger.warn({ err, jobId }, `[recalculo_job] ${o} não gravado`);
  }
}

/**
 * Processa a fila do cliente (C34/C36 + DECISÃO-49/50): um `pendente` por vez, do mais antigo que a trava deixa
 * rodar, só os pedidos por `solicitadoPor` (o JWT em uso é o dele; os de outros usuários são disparados pela tela
 * deles). Pendente que não pode rodar agora (obra ocupada, cliente exclusivo) é pulado, não trava os demais.
 * Obras diferentes rodam em paralelo (um processador por `after()`). Roda dentro de `after()`.
 * ponytail: o JWT pode vencer num recálculo muito longo; o job então falha com mensagem e a pessoa pede de novo.
 */
export async function processarFilaRecalculo(tenantId: string, solicitadoPor: string): Promise<void> {
  for (;;) {
    // Candidatos na ordem de criação; quem a trava recusa agora fica pendente e o laço tenta o seguinte.
    let job: RecalculoJob | null = null;
    for (const c of await jobsPendentesProntos(tenantId, solicitadoPor)) {
      if (await marcarRodando(c.id)) {
        job = c;
        break;
      }
    }
    if (!job) return;
    let r: { recalculadas: number; falhas: number } | null = null;
    let erro = "";
    try {
      r = await recalcularFichasAbertas({
        obraId: job.obra_id,
        tipo: job.tipo as LimiteTipo,
        // Batimento a cada 10 fichas (e no início, que grava o total); falha de gravação não para o recálculo.
        aoProgresso: (feito, total) =>
          feito % 10 === 0 ? semDerrubar(job.id, "batimento", () => registrarBatimento(job.id, total)) : undefined,
      });
    } catch (err) {
      erro = err instanceof Error ? err.message : String(err);
    }
    if (r) {
      const fim = r;
      await semDerrubar(job.id, "status concluido", () => concluirJob(job.id, fim));
      await avisarSolicitante(job, "concluido", fim);
    } else {
      await semDerrubar(job.id, "status falhou", () => falharJob(job.id, erro));
      await avisarSolicitante(job, "falhou", { recalculadas: 0, falhas: 0, erro });
    }
  }
}
