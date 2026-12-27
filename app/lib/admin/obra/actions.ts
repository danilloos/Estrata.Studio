"use server";

import { revalidatePath } from "next/cache";
import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { geometriaParam } from "@/lib/db/sql-builder";
import { logger } from "@/lib/logger";
import { classificarErroBanco } from "@/lib/db/erro";
import {
  buildTrechoCadastroInsert,
  TRECHO_CADASTRO_SCHEMA,
} from "@/lib/trecho/schema";
import {
  buildSegmentoInsert,
  SEGMENTO_CADASTRO_SCHEMA,
} from "@/lib/segmento/schema";
import { erroDeCampo } from "@/lib/form/field-errors";
import { tipoObraPorChave } from "@/lib/domain/malha/tipos_obra";
import { derivarGeometriaFaixa } from "@/lib/malha/geometria";
import {
  etapaObraFormSchema,
  obraFormSchema,
  obraWizardFormSchema,
  projetoFormSchema,
} from "../schema";
import { NEGADO, type AdminActionState } from "../_shared";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { linhaNovoProjeto } from "../projeto/linha";

/**
 * Actions de Obra, contexto da obra (trechos/etapas/segmentos) e Projeto —
 * T-88 (T-76). Extraído de `lib/admin/actions.ts` (902 linhas) na fatia 3 do
 * T-53.
 *
 * O racional de autorização vale integralmente aqui: ver `../_shared.ts`.
 * `obraNoTenant` é o passo 2 (confirmar que o alvo é do tenant efetivo) para
 * todas as actions deste arquivo.
 */

// ---------------------------------------------------------------------------
// Obra (Task usuário 2026-08-22 #2/#5) — não existia CRUD algum antes.
// ---------------------------------------------------------------------------

/** Cria uma obra na concessão selecionada. */
/**
 * T-166 — o lote informado precisa (a) ser visível ao autor pelo client com
 * RLS, senão é de outro tenant e a resposta é NEGADO, e (b) pertencer à MESMA
 * concessão da obra, senão é erro de preenchimento (tipicamente: trocou a
 * concessão e o lote antigo ficou selecionado). A mig 0081 garante (b) no
 * banco com FK composta; esta checagem existe para o usuário receber um erro
 * legível em vez de um 23503 cru — a FK é a rede, não o primeiro aviso.
 *
 * Não exportada: módulo `"use server"` só pode exportar funções async de
 * action (ver `../_shared.ts`).
 */
async function validarLote(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  loteId: string | null,
  projetoId: string
): Promise<AdminActionState | null> {
  if (!loteId) return null;
  const { data: lote } = await supabase
    .from("lote_concessao")
    .select("id, projeto_id")
    .eq("id", loteId)
    .maybeSingle();
  if (!lote) return NEGADO;
  if ((lote as { projeto_id: string }).projeto_id !== projetoId) {
    return {
      ok: false,
      error: "O lote selecionado pertence a outra concessão.",
      fieldErrors: { lote_concessao_id: "Este lote pertence a outra concessão." },
    };
  }
  return null;
}

/** 23503 aqui é a FK composta obra↔lote (mig 0081): projeto e tenant já foram validados antes da escrita. */
const ERRO_LOTE_FK: AdminActionState = {
  ok: false,
  error: "O lote precisa ser da mesma concessão da obra.",
  fieldErrors: { lote_concessao_id: "Lote incompatível com a concessão da obra." },
};

export async function criarObraAction(input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!ctx!.tenantId) return NEGADO;

  const parsed = obraFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  // O projeto (concessão) alvo tem que ser do tenant efetivo — mesma trava
  // já usada em criarProjetoAction/salvarMembershipAction.
  const supabase = await createServerClient();
  const { data: projeto } = await supabase
    .from("projeto")
    .select("id")
    .eq("id", parsed.data.projeto_id)
    .maybeSingle();
  if (!projeto) return NEGADO;

  const erroLote = await validarLote(supabase, parsed.data.lote_concessao_id, parsed.data.projeto_id);
  if (erroLote) return erroLote;

  const admin = createAdminClient();
  const { error } = await admin.from("obra").insert({
    tenant_id: ctx!.tenantId,
    projeto_id: parsed.data.projeto_id,
    nome: parsed.data.nome,
    codigo: parsed.data.codigo,
    status: parsed.data.status,
    lote_concessao_id: parsed.data.lote_concessao_id,
    ...(parsed.data.contrato ? { contrato: parsed.data.contrato } : {}),
  });

  if (error) {
    logger.error({ err: error }, "[admin.criarObraAction]");
    if ((error as { code?: string }).code === "23503") return ERRO_LOTE_FK;
    if ((error as { code?: string }).code === "23505") {
      return { ok: false, error: "Já existe uma obra com este código nesta concessão.", fieldErrors: { codigo: "Código já em uso." } };
    }
    return { ok: false, error: "Falha ao criar a obra. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath("/admin/obras");
  return { ok: true };
}

/**
 * Obra + 1ª faixa numa action só (T-169 f6, etapa Obras do wizard). Estende o
 * fluxo de `criarObraAction` com tipo (catálogo OU cliente — a XOR vem do
 * schema; que o tipo do cliente exista e esteja vivo é checado aqui, pois o
 * CHECK do banco não conhece o catálogo TS nem o soft-delete), ano e faixa.
 * Faixas extras entram depois por `adicionarFaixaObraAction`.
 */
export async function criarObraComFaixaAction(input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!ctx!.tenantId) return NEGADO;

  const parsed = obraWizardFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);
  const dados = parsed.data;

  const supabase = await createServerClient();
  const { data: projeto } = await supabase
    .from("projeto")
    .select("id")
    .eq("id", dados.projeto_id)
    .maybeSingle();
  if (!projeto) return NEGADO;

  const erroLote = await validarLote(supabase, dados.lote_concessao_id, dados.projeto_id);
  if (erroLote) return erroLote;

  if (dados.tipo_catalogo !== null && !tipoObraPorChave(dados.tipo_catalogo)) {
    return {
      ok: false,
      error: "Tipo de obra desconhecido.",
      fieldErrors: { tipo_catalogo: "Este tipo não existe no catálogo fixo." },
    };
  }
  if (dados.tipo_cliente_id !== null) {
    const { data: tipoCliente } = await supabase
      .from("tipo_obra_cliente")
      .select("id")
      .eq("id", dados.tipo_cliente_id)
      .maybeSingle();
    if (!tipoCliente) {
      return {
        ok: false,
        error: "Tipo de obra do cliente indisponível.",
        fieldErrors: { tipo_cliente_id: "Este tipo não existe ou foi arquivado." },
      };
    }
  }

  const admin = createAdminClient();

  // Geometria da faixa e da obra é derivada no banco (triggers da 0086, §5);
  // aqui só barramos intervalo sem malha → erro de campo, não obra oca.
  const geometria = await derivarGeometriaFaixa(
    supabase,
    dados.projeto_id,
    dados.faixa_rodovia,
    dados.faixa_km_inicial,
    dados.faixa_km_final
  );
  if (!geometria.ponto) {
    return {
      ok: false,
      error: "Não há malha cadastrada neste intervalo.",
      fieldErrors: { faixa_km_inicial: "Nenhum marco da malha entre o km inicial e o final informados." },
    };
  }

  const { data: criada, error } = await admin
    .from("obra")
    .insert({
      tenant_id: ctx!.tenantId,
      projeto_id: dados.projeto_id,
      nome: dados.nome,
      codigo: dados.codigo,
      status: dados.status,
      lote_concessao_id: dados.lote_concessao_id,
      ...(dados.contrato ? { contrato: dados.contrato } : {}),
      ...(dados.tipo_catalogo !== null ? { tipo_catalogo: dados.tipo_catalogo } : {}),
      ...(dados.tipo_cliente_id !== null ? { tipo_cliente_id: dados.tipo_cliente_id } : {}),
      ano_concessao: dados.ano_concessao,
    })
    .select("id")
    .single();

  if (error || !criada) {
    logger.error({ err: error }, "[admin.criarObraComFaixaAction]");
    if ((error as { code?: string })?.code === "23503") return ERRO_LOTE_FK;
    if ((error as { code?: string })?.code === "23505") {
      return { ok: false, error: "Já existe uma obra com este código nesta concessão.", fieldErrors: { codigo: "Código já em uso." } };
    }
    return { ok: false, error: "Falha ao criar a obra. Tente novamente; se persistir, contate o suporte." };
  }

  const { error: erroFaixa } = await admin.from("obra_faixa").insert({
    tenant_id: ctx!.tenantId,
    projeto_id: dados.projeto_id,
    obra_id: criada.id,
    ordem: 1,
    rodovia: dados.faixa_rodovia,
    km_inicial: dados.faixa_km_inicial,
    km_final: dados.faixa_km_final,
    sentido: dados.faixa_sentido,
    criado_por: ctx!.userId,
  });

  if (erroFaixa) {
    // A obra já existe: o usuário completa a faixa na própria etapa em vez de
    // perder o que digitou (a ação é reexecutável sem duplicar obra — sem a
    // faixa a obra fica visível na listagem para editar).
    logger.error({ err: erroFaixa }, "[admin.criarObraComFaixaAction] obra_faixa");
    return {
      ok: false,
      error: `Obra "${dados.nome}" criada, mas a faixa não gravou — adicione-a na listagem abaixo.`,
    };
  }

  revalidatePath("/admin/implantacao");
  revalidatePath("/admin/obras");
  return { ok: true };
}

export async function salvarObraAction(obraId: string, input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;

  const parsed = obraFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  const supabase = await createServerClient();
  const [{ data: obraAlvo }, { data: projeto }] = await Promise.all([
    supabase.from("obra").select("id, nome, nome_base").eq("id", obraId).maybeSingle(),
    supabase.from("projeto").select("id").eq("id", parsed.data.projeto_id).maybeSingle(),
  ]);
  if (!obraAlvo || !projeto) return NEGADO;
  // T-208/T-210: o formulário edita a parte digitada (nome_base) — o prefixo
  // Zona · TH vem da malha. Mudou: vira manual e o banco recalcula o título.
  const alvo = obraAlvo as { nome: string; nome_base?: string | null };
  const nomeMudou = parsed.data.nome !== (alvo.nome_base ?? alvo.nome);

  const erroLote = await validarLote(supabase, parsed.data.lote_concessao_id, parsed.data.projeto_id);
  if (erroLote) return erroLote;

  const admin = createAdminClient();
  const { error } = await admin
    .from("obra")
    .update({
      ...(nomeMudou ? { nome: parsed.data.nome, nome_base: parsed.data.nome, nome_automatico: false } : {}),
      codigo: parsed.data.codigo,
      projeto_id: parsed.data.projeto_id,
      status: parsed.data.status,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      lote_concessao_id: parsed.data.lote_concessao_id,
      // 0198: ausente = não toca; "" = limpa (nulo).
      ...(parsed.data.contrato !== undefined ? { contrato: parsed.data.contrato } : {}),
      // 0239: mesma regra; o banco refaz o nome automático.
      ...(parsed.data.tipo_detalhe !== undefined ? { tipo_detalhe: parsed.data.tipo_detalhe } : {}),
      // T-281: só toca no lado da pista nova quando o formulário o envia (duplicação).
      ...(parsed.data.lado_pista_nova !== undefined ? { lado_pista_nova: parsed.data.lado_pista_nova } : {}),
      atualizado_em: new Date().toISOString(),
    })
    .eq("id", obraId);

  if (error) {
    logger.error({ err: error }, "[admin.salvarObraAction]");
    if ((error as { code?: string }).code === "23503") return ERRO_LOTE_FK;
    if ((error as { code?: string }).code === "23505") {
      return { ok: false, error: "Já existe uma obra com este código nesta concessão.", fieldErrors: { codigo: "Código já em uso." } };
    }
    return { ok: false, error: "Falha ao salvar a obra. Tente novamente; se persistir, contate o suporte." };
  }
  if (nomeMudou) await aplicarNomePadrao(admin, obraId);

  revalidatePath("/admin/obras");
  revalidatePath(`/admin/obras/${obraId}`);
  return { ok: true };
}

/**
 * T-210 — grava em obra.nome o título calculado pela malha (prefixo Zona · TH).
 * Sem título (malha sem zona nem TH), o nome fica como foi gravado. Falha só
 * vai para o log: o nome digitado já está salvo e o botão "Recalcular" refaz.
 */
async function aplicarNomePadrao(admin: ReturnType<typeof createAdminClient>, obraId: string): Promise<string | null> {
  const { data: nome, error } = await admin.rpc("obra_nome_padrao", { p_obra: obraId });
  if (error) {
    logger.error({ err: error }, "[admin.aplicarNomePadrao] rpc");
    return null;
  }
  if (!nome) return null;
  const { error: erroUpdate } = await admin.from("obra").update({ nome }).eq("id", obraId);
  if (erroUpdate) {
    logger.error({ err: erroUpdate }, "[admin.aplicarNomePadrao] update");
    return null;
  }
  return nome as string;
}

/**
 * T-208/T-210 — "Voltar ao nome automático": limpa nome_base, religa a
 * renomeação automática e grava o título padrão da malha. Sem zona nem TH no
 * trecho não há título: a obra volta a ser manual como estava.
 */
export async function restaurarNomeAutomaticoAction(obraId: string): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  const supabase = await createServerClient();
  const { data: obra } = await supabase.from("obra").select("id, nome, nome_base").eq("id", obraId).maybeSingle();
  if (!obra) return NEGADO;
  const antes = obra as { nome: string; nome_base?: string | null };

  const admin = createAdminClient();
  const { error } = await admin
    .from("obra")
    .update({ nome_base: null, nome_automatico: true, atualizado_em: new Date().toISOString() })
    .eq("id", obraId);
  if (error) {
    logger.error({ err: error }, "[admin.restaurarNomeAutomaticoAction]");
    return { ok: false, error: "Falha ao salvar o nome. Tente novamente; se persistir, contate o suporte." };
  }

  if (!(await aplicarNomePadrao(admin, obraId))) {
    const { error: erroVolta } = await admin
      .from("obra")
      .update({ nome: antes.nome, nome_base: antes.nome_base ?? antes.nome, nome_automatico: false })
      .eq("id", obraId);
    if (erroVolta) logger.error({ err: erroVolta }, "[admin.restaurarNomeAutomaticoAction] reverter");
    return { ok: false, error: "A malha não tem zona nem TH no trecho desta obra." };
  }

  revalidatePath("/admin/obras");
  revalidatePath(`/admin/obras/${obraId}`);
  revalidatePath("/admin/implantacao");
  return { ok: true };
}

/** T-208 — botão "Recalcular nomes das obras" da etapa Obras: devolve quantas mudaram. */
export async function recalcularNomesObrasAction(
  projetoId: string
): Promise<AdminActionState & { renomeadas?: number }> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;

  const supabase = await createServerClient();
  const { data: projeto } = await supabase.from("projeto").select("id").eq("id", projetoId).maybeSingle();
  if (!projeto) return NEGADO;

  const { data, error } = await createAdminClient().rpc("obra_renomear_automaticas", { p_projeto: projetoId });
  if (error) {
    logger.error({ err: error }, "[admin.recalcularNomesObrasAction]");
    return { ok: false, error: "Falha ao recalcular os nomes. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath("/admin/obras");
  revalidatePath("/admin/implantacao");
  return { ok: true, renomeadas: Number(data) || 0 };
}

// ---------------------------------------------------------------------------
// Contexto da obra (funil Control, 2026-08-24) — trechos + catálogo de etapas.
// Mesmo padrão de autorização/escrita de obra acima: `podeAdministrar` cobre
// Admin Cliente OU Admin Master (superadmin em impersonação), e a escrita
// real vai por `service_role` — a RLS de `etapa_obra`/`trecho` só enxerga
// `is_tenant_admin()` da linha PRÓPRIA do usuário (não do tenant impersonado),
// então bloquearia o superadmin sem o bypass, igual ao resto deste arquivo.
// ---------------------------------------------------------------------------

/** Confirma que a obra pertence ao tenant efetivo (lido com RLS ligada). */
async function obraNoTenant(obraId: string): Promise<boolean> {
  const supabase = await createServerClient();
  const { data } = await supabase.from("obra").select("id").eq("id", obraId).maybeSingle();
  return Boolean(data);
}

/** Cadastra um trecho (linear ou pontual) na obra. */
export async function criarTrechoCadastroAction(
  obraId: string,
  input: unknown
): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!ctx!.tenantId) return NEGADO;
  if (!(await obraNoTenant(obraId))) return NEGADO;

  const parsed = TRECHO_CADASTRO_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  const payload = buildTrechoCadastroInsert(parsed.data, obraId);
  const admin = createAdminClient();
  const { error } = await admin.from("trecho").insert({
    tenant_id: ctx!.tenantId,
    obra_id: obraId,
    tipo: payload.tipo,
    rodovia: payload.rodovia,
    km_inicial: payload.km_inicial,
    km_final: payload.km_final,
    sentido: payload.sentido,
    pista: payload.pista,
    faixa: payload.faixa,
    latitude: payload.latitude,
    longitude: payload.longitude,
    geom: geometriaParam(payload.geom),
    criado_por: ctx!.userId,
  });

  if (error) {
    logger.error({ err: error }, "[admin.criarTrechoCadastroAction]");
    return { ok: false, error: "Falha ao cadastrar o trecho. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath(`/admin/obras/${obraId}`);
  return { ok: true };
}

/** Cadastra uma etapa no catálogo da obra. */
export async function criarEtapaObraAction(
  obraId: string,
  input: unknown
): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!ctx!.tenantId) return NEGADO;
  if (!(await obraNoTenant(obraId))) return NEGADO;

  const parsed = etapaObraFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  const admin = createAdminClient();
  const { error } = await admin.from("etapa_obra").insert({
    tenant_id: ctx!.tenantId,
    obra_id: obraId,
    nome: parsed.data.nome,
    ordem: parsed.data.ordem,
    criado_por: ctx!.userId,
  });

  if (error) {
    logger.error({ err: error }, "[admin.criarEtapaObraAction]");
    if ((error as { code?: string }).code === "23505") {
      return {
        ok: false,
        error: "Já existe uma etapa com este nome nesta obra.",
        fieldErrors: { nome: "Nome já em uso." },
      };
    }
    return { ok: false, error: "Falha ao cadastrar a etapa. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath(`/admin/obras/${obraId}`);
  return { ok: true };
}

/** Cadastra um segmento homogêneo dentro de um trecho (Fase 7, 2026-08-25). */
export async function criarSegmentoAction(
  obraId: string,
  input: unknown
): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!ctx!.tenantId) return NEGADO;
  if (!(await obraNoTenant(obraId))) return NEGADO;

  const parsed = SEGMENTO_CADASTRO_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  const payload = buildSegmentoInsert(parsed.data, obraId);
  const admin = createAdminClient();
  const { error } = await admin.from("segmento").insert({
    tenant_id: ctx!.tenantId,
    obra_id: obraId,
    trecho_id: payload.trecho_id,
    ordem: payload.ordem,
    km_ref_inicial: payload.km_ref_inicial,
    km_ref_final: payload.km_ref_final,
    tipo_pista: payload.tipo_pista,
    previsao_duplicacao: payload.previsao_duplicacao,
    marginal_sul_existe: payload.marginal_sul_existe,
    marginal_norte_existe: payload.marginal_norte_existe,
    previsao_marginal_sul: payload.previsao_marginal_sul,
    previsao_marginal_norte: payload.previsao_marginal_norte,
    criado_por: ctx!.userId,
  });

  if (error) {
    logger.error({ err: error }, "[admin.criarSegmentoAction]");
    return { ok: false, error: "Falha ao cadastrar o segmento. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath(`/admin/obras/${obraId}`);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Projeto
// ---------------------------------------------------------------------------

const MSG_NOME_PROJETO_REPETIDO = "Já existe um projeto com este nome neste cliente. Escolha outro nome.";

/**
 * Corrige o nome de um projeto (concessão) do cliente do autor. A troca fica na auditoria pelo gatilho
 * `trg_audit_projeto` (antes/depois). Mesmo schema de nome da criação; nome igual ao atual não grava.
 */
export async function renomearProjetoAction(projetoId: string, input: unknown): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!ctx!.tenantId) return NEGADO;

  const parsed = projetoFormSchema.pick({ nome: true }).safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  // O projeto alvo tem que ser do cliente efetivo (RLS esconde o de outro cliente e o excluído).
  const supabase = await createServerClient();
  const { data: atual } = await supabase.from("projeto").select("id, nome").eq("id", projetoId).maybeSingle();
  if (!atual) return NEGADO;
  if ((atual as { nome: string }).nome === parsed.data.nome) return { ok: true };

  // Grava pelo client do USUÁRIO (não pelo dono): a política `projeto_update` admite o administrador do cliente
  // e o da plataforma no cliente assumido, e o gatilho de auditoria grava o autor (`auth.uid()`).
  const { data: mudadas, error } = await supabase
    .from("projeto")
    .update({ nome: parsed.data.nome })
    .eq("id", projetoId)
    .eq("tenant_id", ctx!.tenantId)
    .select("id");

  if (error) {
    logger.error({ err: error }, "[admin.renomearProjetoAction]");
    // Só o nome muda: a única unicidade que pode estourar é a do nome (migration 0177).
    if (classificarErroBanco(error) === "duplicado") {
      return { ok: false, error: MSG_NOME_PROJETO_REPETIDO, fieldErrors: { nome: MSG_NOME_PROJETO_REPETIDO } };
    }
    return { ok: false, error: "Falha ao renomear o projeto. Tente novamente; se persistir, contate o suporte." };
  }
  // Zero linhas sem erro: a RLS não deixou gravar (e não houve autor para auditar).
  if (!mudadas || mudadas.length === 0) return NEGADO;

  revalidatePath("/admin/projetos");
  revalidatePath("/obras");
  return { ok: true };
}

/** Cria um projeto (concessão) no tenant efetivo do autor. */
export async function criarProjetoAction(
  input: unknown
): Promise<AdminActionState> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) return NEGADO;
  if (!ctx!.tenantId) return NEGADO;

  const parsed = projetoFormSchema.safeParse(input);
  if (!parsed.success) return erroDeCampo<AdminActionState>(parsed.error);

  const admin = createAdminClient();
  const { error } = await admin.from("projeto").insert(linhaNovoProjeto(ctx!.tenantId, parsed.data));

  if (error) {
    logger.error({ err: error }, "[admin.criarProjetoAction]");
    if (classificarErroBanco(error) === "duplicado") {
      // Duas unicidades: (cliente, código) e (cliente, nome normalizado). O SQLSTATE é o mesmo;
      // quem repetiu o nome se descobre comparando com os projetos ativos do cliente.
      const { data: ativos } = await admin
        .from("projeto")
        .select("nome")
        .eq("tenant_id", ctx!.tenantId)
        .is("excluido_em", null);
      const normalizar = (s: string) => s.trim().toLowerCase();
      const nomeRepetido = ((ativos ?? []) as { nome: string }[]).some(
        (p) => normalizar(p.nome) === normalizar(parsed.data.nome)
      );
      if (nomeRepetido) {
        return { ok: false, error: MSG_NOME_PROJETO_REPETIDO, fieldErrors: { nome: MSG_NOME_PROJETO_REPETIDO } };
      }
      return {
        ok: false,
        error: "Já existe um projeto com este código no tenant.",
        fieldErrors: { codigo: "Código já em uso." },
      };
    }
    return { ok: false, error: "Falha ao criar o projeto. Tente novamente; se persistir, contate o suporte." };
  }

  revalidatePath("/admin/projetos");
  return { ok: true };
}
