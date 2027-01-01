/**
 * Route handler `POST /api/sync` (T-60 — PWA offline-first).
 *
 * Drain da fila IndexedDB: **1 operação por request** (retry/backoff
 * individual — ADR-002 D2). Validação (zod + regras TS) idêntica à das
 * Server Actions; persistência via RPCs atômicas idempotentes da
 * migration 0023 (`fn_sync_ensaio_campo`, `fn_sync_aplicacao_cbuq`,
 * `fn_sync_status_update` — security invoker, RLS ativa).
 *
 * Contrato de status (client classifica):
 *   200 ok:true                  → operação resolvida (remove da fila)
 *   400 validation/bad_request   → erro permanente (marca na fila)
 *   401 unauthorized             → transiente (retry após re-login)
 *   403 forbidden                → permanente (obra/RLS)
 *   404 not_found                → permanente (alvo sumiu)
 *   409 stale/transition_invalid → permanente, conflito LWW (server venceu)
 *   5xx                          → transiente (retry com backoff)
 *
 * Auth em API route SEM redirect (padrão do export T-40.C): 401/403
 * explícitos para o client tratar.
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { logger } from "@/lib/logger";
import { classificarErroBanco, OBRA_PARADA_FILA, type ErroBancoEntrada } from "@/lib/db/erro";
import { estourouLimite, respostaRateLimit } from "@/lib/rate-limit";
import { recusarOrigemInvalida } from "@/lib/http/origem";
import { lerJsonLimitado } from "@/lib/malha/corpo";
import { comMomentoDoRegistro, createServerClient } from "@/lib/supabase-server";
import { ACTIVE_OBRA_COOKIE } from "@/lib/auth";
import { getGateEfetivo } from "@/lib/gate/queries";
import { BLOQUEIO_SO_GESTOR, podeBloquearLote } from "@/lib/lote/bloqueio";
import { isLoteStatus } from "@/lib/lote/status";
import { isPeriodoMedicaoStatus } from "@/lib/trecho/status";
import { ENSAIO_CAMPO_FORM_SCHEMA, buildCorposProvaInsert } from "@/lib/ensaio_campo/schema";
import { formLikeFromEntries, parseEnsaioCampoRaw } from "@/lib/ensaio_campo/parse";
import { APLICACAO_FORM_SCHEMA } from "@/lib/trecho/aplicacao/schema";
import { parseAplicacaoRaw } from "@/lib/trecho/parse";
import { PONTO_COLETA_FORM_SCHEMA } from "@/lib/jazida/schema";
import { sincronizarSaidaOffline } from "@/lib/carga/sync";
import { sincronizarDescargaOffline } from "@/lib/descarga/sync";
import {
  LOTE_FROM_STATUSES,
  PERIODO_FROM_STATUSES,
  SYNC_BODY_SCHEMA,
  origemPorUsuario,
  updateExigeJustificativa,
  type PontoColetaCreatePayload,
  type SyncBody,
  type SyncErrorResponse,
  type SyncOkResponse,
} from "@/lib/offline/protocol";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// ----------------------------------------------------------------------------
// Validação do corpo
// ----------------------------------------------------------------------------

// T-158 (c): `SYNC_BODY_SCHEMA` (com os tetos de tamanho) mora em
// `lib/offline/protocol.ts`, junto do `SyncRequest` que ele valida — mesmo
// módulo de contrato compartilhado client↔server, e testável sem montar a
// infra de route handler.
type Body = SyncBody;

/**
 * T-274 A-1: teto de bytes do corpo = 1 MiB. Maior caso legítimo pelo schema: 300 campos `entries` × 2 000
 * caracteres (~0,6 MB) ou 200 camadas de ponto de coleta × ~2,4 KB (~0,5 MB). A saída/descarga offline
 * têm campos curtos. 1 MiB cobre com folga e ainda barra corpo abusivo.
 */
const SYNC_MAX_BYTES_CORPO = 1024 * 1024;

function json(body: SyncErrorResponse | SyncOkResponse, status: number) {
  // T-61.1 (LWW hardening): TODA resposta carrega o relógio do server —
  // o drain do client persiste o offset (ver lib/offline/clock.ts).
  return NextResponse.json(
    { ...body, serverNow: new Date().toISOString() },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

function err(
  status: number,
  code: SyncErrorResponse["code"],
  error: string,
  extra?: Pick<SyncErrorResponse, "fieldErrors" | "currentStatus">
): NextResponse {
  return json({ ok: false, code, error, ...extra }, status);
}

/** Achata issues do zod no mesmo formato das Server Actions. */
function flattenZod(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (key && !fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}

/** Traduz erros do Postgres vindos das RPCs (padrão translatePgError). */
function pgErrorToResponse(error: ErroBancoEntrada): NextResponse {
  // T-158: a RPC agora confirma a escrita via row_count em vez de reportar
  // `inserted: true` às cegas. Se ela levantar, a operação NÃO foi gravada —
  // 400 `validation` é permanente em `isPermanentErrorCode`, então o drain
  // MARCA a pendência na fila em vez de apagá-la. Perder ruidosamente.
  // As RPCs levantam `conflito de identificador` com 23505 (`duplicado`) — classe, não texto.
  const tipo = classificarErroBanco(error);
  if (tipo === "duplicado") {
    return err(
      400,
      "validation",
      "Conflito de identificador: este registro não foi gravado. Não descarte a pendência — reporte ao suporte para recuperar os dados."
    );
  }
  // 42501 cobre RLS e a jazida inexistente/fora do tenant (a RPC usa o mesmo SQLSTATE).
  if (tipo === "rls") {
    return err(403, "forbidden", "Acesso negado: você não tem permissão nesta obra ou na jazida informada.");
  }
  if (tipo === "referencia") {
    return err(
      400,
      "validation",
      "Referência inválida — o registro vínculado (lote, usina ou aplicação) pode ter sido excluído enquanto você estava offline. Verifique online e descarte esta pendência."
    );
  }
  // T-272 F8: trava do período de medição. 400 `validation` é permanente no drain: a operação fica marcada na fila
  // (não é apagada) e o "Tentar de novo" a reenvia depois da reabertura.
  if (tipo === "periodo_nao_aberto") {
    return err(
      400,
      "validation",
      "O período de medição deste mês não está aberto. Peça ao gestor para reabrir; este lançamento continua na fila, toque em 'Tentar de novo' depois."
    );
  }
  if (tipo === "obra_parada") return err(400, "validation", OBRA_PARADA_FILA);
  if (tipo === "periodo_a_escolher") {
    return err(
      400,
      "validation",
      "Este mês tem mais de um período de medição e a aplicação não informou qual. Este lançamento continua na fila; descarte-o e lance de novo escolhendo o período."
    );
  }
  if (tipo === "periodo_com_aplicacao_aberta") {
    return err(
      400,
      "validation",
      "Este período tem aplicação sem área informada, então não pode ser fechado. Informe a área da aplicação em Aplicações e tente de novo."
    );
  }
  if (tipo === "checagem") {
    return err(400, "validation", "Valor inválido para um dos campos.");
  }
  return err(400, "validation", "Falha ao aplicar a operação no servidor.");
}

// ----------------------------------------------------------------------------
// POST /api/sync
// ----------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const origemInvalida = recusarOrigemInvalida(req);
  if (origemInvalida) return origemInvalida;
  // ------------------------------------------------------------------- 1. Auth
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return err(401, "unauthorized", "Não autenticado.");
  }

  // T-137: já é auto-limitado por desenho (1 operação/request, ADR-002 D2),
  // mas o drain de uma fila offline grande pode rajar — teto generoso só
  // pra completar a cobertura dos handlers de `/api`, não pra apertar o
  // fluxo normal.
  if (estourouLimite(`sync:${user.id}`, 120, 60_000)) {
    // "server_error" (não permanente na classificação de `isPermanentErrorCode`)
    // — o client faz retry com backoff, mesmo tratamento de um 5xx real.
    return err(429, "server_error", "Muitas requisições. Tente novamente em instantes.");
  }

  // ------------------------------------------------------------------ 2. Body
  // T-274 A-1: só depois de autenticar e limitar a frequência — anônimo não faz o server ler corpo.
  // 413 com `bad_request` (permanente no drain): repetir o mesmo corpo não adianta.
  const lido = await lerJsonLimitado(req, SYNC_MAX_BYTES_CORPO, "Operação grande demais.");
  if (!lido.ok) {
    return err(lido.status, "bad_request", lido.status === 413 ? lido.erro : "JSON inválido.");
  }
  const parsedBody = SYNC_BODY_SCHEMA.safeParse(lido.corpo);
  if (!parsedBody.success) {
    return err(400, "bad_request", "Payload de sync inválido.", {
      fieldErrors: flattenZod(parsedBody.error),
    });
  }
  const body: Body = parsedBody.data;

  const obraId = (await cookies()).get(ACTIVE_OBRA_COOKIE)?.value;
  if (!obraId) {
    return err(403, "forbidden", "Obra ativa não selecionada.");
  }
  const { data: hasObra } = await supabase.rpc("user_has_obra", {
    p_obra: obraId,
  });
  if (!hasObra) {
    return err(403, "forbidden", "Acesso negado à obra ativa.");
  }

  // T-214 B-01: a operação guarda onde foi feita. Divergiu da sessão → recusa
  // (código não permanente: a op fica pendente), em vez de gravar na obra ativa do momento do envio. Op antiga
  // sem origem segue o caminho de antes.
  if (body.origemUserId && body.origemUserId !== user.id) {
    return err(409, "origem_divergente", "Registro feito por outro usuário neste aparelho. Entre com aquela conta para enviar.");
  }
  // T-250.5b: a saída de carga é da usina — só o usuário precisa bater, não a obra ativa.
  if (body.origemObraId && body.origemObraId !== obraId && !origemPorUsuario(body.kind)) {
    return err(409, "origem_divergente", "Registro feito em outra obra. Entre naquela obra para enviar.");
  }

  // ------------------------------------------------------------------ 3. Dispatch
  return comMomentoDoRegistro(body.registradoEm, async () => {
    switch (body.kind) {
      case "ensaio_campo_create":
        return handleEnsaioCampoCreate(supabase, obraId, body);
      case "aplicacao_create":
        return handleAplicacaoCreate(supabase, obraId, body);
      case "lote_status_update":
        return handleStatusUpdate(supabase, user.id, body, "lote");
      case "periodo_status_update":
        return handleStatusUpdate(supabase, user.id, body, "periodo");
      case "ponto_coleta_create":
        return handlePontoColetaCreate(supabase, body);
      case "saida_create": {
        // T-250 fatia 5 (DECISÃO-83): regra e permissão em lib/carga/sync (mesma função do botão).
        const r = await sincronizarSaidaOffline(body.saida);
        return json(r.body, r.status);
      }
      case "descarga_create": {
        // T-250 fatia 6 (DECISÃO-90): regra e permissão em lib/descarga/sync (mesma função do botão).
        const r = await sincronizarDescargaOffline(body.descarga, body.clientUpdatedAt);
        return json(r.body, r.status);
      }
    }
  });
}

// ----------------------------------------------------------------------------
// ensaio_campo_create
// ----------------------------------------------------------------------------

async function handleEnsaioCampoCreate(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  obraId: string,
  body: Body
): Promise<NextResponse> {
  const { entries, trechoId, entidadeId, cpIds } = body;
  if (!entries || !trechoId || !entidadeId || !cpIds) {
    return err(400, "bad_request", "Payload incompleto para ensaio_campo_create.");
  }

  // Mesmo parse + zod da Server Action (ADR-002 D2).
  const parsed = ENSAIO_CAMPO_FORM_SCHEMA.safeParse(
    parseEnsaioCampoRaw(formLikeFromEntries(entries))
  );
  if (!parsed.success) {
    return err(400, "validation", "Verifique os campos destacados.", {
      fieldErrors: flattenZod(parsed.error),
    });
  }
  const d = parsed.data;
  if (d.corpos_prova.length !== cpIds.length) {
    return err(
      400,
      "bad_request",
      `Divergência de corpos de prova: ${d.corpos_prova.length} no form × ${cpIds.length} ids.`
    );
  }

  // Payload da RPC — gc_percent/conforme computados em TS (buildCorposProvaInsert
  // usa calcGcPercent/avaliarR5 — MESMA função do fluxo online, paridade total).
  const corpos = buildCorposProvaInsert(d, "").map((cp, i) => ({
    id: cpIds[i],
    cp_numero: cp.cp_numero,
    data_extracao: cp.data_extracao,
    densidade_cp_extraido: cp.densidade_cp_extraido,
    densidade_dosagem_laboratorio: cp.densidade_dosagem_laboratorio,
    gc_percent: cp.gc_percent,
    teor_aferido: cp.teor_aferido,
    conforme: cp.conforme,
    observacao: cp.observacao,
  }));

  const p_payload = {
    obra_id: obraId,
    trecho: {
      id: trechoId,
      rodovia: d.rodovia,
      km_inicial: d.km_inicial,
      km_final: d.km_final,
      sentido: d.sentido,
      pista: d.pista,
      faixa: d.faixa,
      latitude: d.latitude,
      longitude: d.longitude,
      // geom computado na RPC via st_makepoint (mesma regra do fluxo online)
    },
    ensaio: {
      id: entidadeId,
      aplicacao_id: d.aplicacao_id ?? "",
      tipo_ensaio: d.tipo_ensaio,
      data_ensaio: d.data_ensaio,
      responsavel: d.responsavel ?? "",
      laboratorio: d.laboratorio ?? "",
      observacao: d.observacao ?? "",
    },
    corpos_prova: corpos,
  };

  const { data, error } = await supabase.rpc("fn_sync_ensaio_campo", {
    p_payload,
  });
  if (error) {
    logger.warn({ err: error, opId: body.id }, "[sync.ensaio_campo_create]");
    return pgErrorToResponse(error);
  }

  revalidatePath("/ensaios_campo");
  return json(
    {
      ok: true,
      inserted: data?.inserted === true,
      ensaioCampoId: entidadeId,
    },
    200
  );
}

// ----------------------------------------------------------------------------
// aplicacao_create
// ----------------------------------------------------------------------------

async function handleAplicacaoCreate(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  obraId: string,
  body: Body
): Promise<NextResponse> {
  const { entries, trechoId, entidadeId } = body;
  if (!entries || !trechoId || !entidadeId) {
    return err(400, "bad_request", "Payload incompleto para aplicacao_create.");
  }

  const parsed = APLICACAO_FORM_SCHEMA.safeParse(
    parseAplicacaoRaw(formLikeFromEntries(entries))
  );
  if (!parsed.success) {
    return err(400, "validation", "Verifique os campos destacados.", {
      fieldErrors: flattenZod(parsed.error),
    });
  }
  const d = parsed.data;

  const p_payload = {
    obra_id: obraId,
    trecho: {
      id: trechoId,
      rodovia: d.rodovia,
      km_inicial: d.km_inicial,
      km_final: d.km_final,
      sentido: d.sentido,
      pista: d.pista,
      faixa: d.faixa,
      latitude: d.latitude,
      longitude: d.longitude,
    },
    aplicacao: {
      id: entidadeId,
      lote_id: d.lote_id ?? "",
      usina_id: d.usina_id ?? "",
      periodo_medicao_id: d.periodo_medicao_id ?? "",
      data_aplicacao: d.data_aplicacao,
      motivo_aplicacao: d.motivo_aplicacao,
      espessura_mm: d.espessura_mm,
      area_m2: d.area_m2,
      quantidade_t: d.quantidade_t,
      temperatura_c: d.temperatura_c ?? "",
      observacao: d.observacao ?? "",
    },
  };

  const { data, error } = await supabase.rpc("fn_sync_aplicacao_cbuq", {
    p_payload,
  });
  if (error) {
    logger.warn({ err: error, opId: body.id }, "[sync.aplicacao_create]");
    return pgErrorToResponse(error);
  }

  revalidatePath("/aplicacoes");
  return json(
    {
      ok: true,
      inserted: data?.inserted === true,
      aplicacaoId: entidadeId,
    },
    200
  );
}

// ----------------------------------------------------------------------------
// lote_status_update | periodo_status_update (LWW)
// ----------------------------------------------------------------------------

async function handleStatusUpdate(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  userId: string,
  body: Body,
  entity: "lote" | "periodo"
): Promise<NextResponse> {
  const { targetId, novoStatus, justificativa, clientUpdatedAt, id } = body;
  if (!targetId || !novoStatus || !clientUpdatedAt) {
    return err(400, "bad_request", `Payload incompleto para ${entity}_status_update.`);
  }

  // Enum por entidade (typeguards das máquinas TS).
  if (entity === "lote" && !isLoteStatus(novoStatus)) {
    return err(400, "validation", "Status de lote inválido.");
  }
  if (entity === "periodo" && !isPeriodoMedicaoStatus(novoStatus)) {
    return err(400, "validation", "Status de período inválido.");
  }

  // Justificativa por destino (regra offline — ADR-002 D3).
  const kind = entity === "lote" ? "lote_status_update" : "periodo_status_update";
  if (updateExigeJustificativa(kind, novoStatus)) {
    if (!justificativa || justificativa.trim().length < 10) {
      return err(400, "validation", "Justificativa obrigatória para esta transição (mínimo 10 caracteres).", {
        fieldErrors: { justificativa: "Descreva o motivo técnico (mínimo 10 caracteres)." },
      });
    }
  }

  // Bloquear lote: mesma regra do botão, lida da obra do lote (a obra ativa do aparelho pode ser outra).
  if (entity === "lote" && novoStatus === "bloqueado") {
    const { data: lote, error: erroLote } = await supabase
      .from("lote_usinagem")
      .select("obra_id")
      .eq("id", targetId)
      .maybeSingle();
    if (erroLote) {
      logger.warn({ err: erroLote, opId: id }, "[sync.lote_status_update.obra]");
      return err(500, "server_error", "Não foi possível conferir o lote. O envio será tentado de novo.");
    }
    if (!lote) return err(404, "not_found", "Lote não encontrado nesta obra.");
    const gate = await getGateEfetivo(lote.obra_id, "bloquear_lote");
    if (!(await podeBloquearLote(supabase, userId, lote.obra_id, gate))) {
      return err(403, "forbidden", BLOQUEIO_SO_GESTOR);
    }
  }

  // From-statuses: mapa inverso da máquina (estado atual do server precisa
  // estar na lista para aplicar — guarda atômica na RPC).
  const fromStatuses =
    entity === "lote"
      ? LOTE_FROM_STATUSES[novoStatus as "rascunho"]
      : PERIODO_FROM_STATUSES[novoStatus as "aberto"];

  const { data, error } = await supabase.rpc("fn_sync_status_update", {
    p_entity: entity,
    p_id: targetId,
    p_novo_status: novoStatus,
    p_justificativa: justificativa?.trim() ? justificativa.trim() : null,
    p_client_op_id: id,
    p_client_updated_at: clientUpdatedAt,
    p_from_statuses: [...fromStatuses],
  });
  if (error) {
    logger.warn({ err: error, opId: body.id }, `[sync.${kind}]`);
    return pgErrorToResponse(error);
  }

  const result = data as {
    applied?: boolean;
    reason?: string;
    replay?: boolean;
    previous_status?: string;
    current_status?: string;
    valor_acumulado?: number | null;
  } | null;

  if (!result) {
    return err(500, "server_error", "RPC sem resposta.");
  }

  if (result.applied) {
    if (entity === "lote") {
      revalidatePath("/lotes");
      revalidatePath(`/lotes/${targetId}`);
    } else {
      revalidatePath(`/producao/${targetId}`);
    }
    return json(
      {
        ok: true,
        applied: true,
        replay: result.replay === true,
        previousStatus: result.previous_status,
        currentStatus: result.current_status,
        valorAcumulado: result.valor_acumulado ?? null,
      },
      200
    );
  }

  // applied:false — conflitos LWW (server venceu) / alvo sumiu.
  if (result.reason === "stale") {
    return err(409, "stale", "Outra atualização mais recente foi aplicada — esta foi descartada.", {
      currentStatus: result.current_status,
    });
  }
  if (result.reason === "transition_invalid") {
    return err(409, "transition_invalid", `Transição não permitida a partir do status atual (${result.current_status ?? "?"}).`, {
      currentStatus: result.current_status,
    });
  }
  if (result.reason === "not_found") {
    return err(404, "not_found", entity === "lote" ? "Lote não encontrado nesta obra." : "Período não encontrado nesta obra.");
  }
  return err(500, "server_error", "Resposta inesperada da RPC de sync.");
}

// ----------------------------------------------------------------------------
// ponto_coleta_create (T-125) — ficha de campo Etapa 1
// ----------------------------------------------------------------------------

async function handlePontoColetaCreate(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  body: Body
): Promise<NextResponse> {
  const p = body.pontoColeta;
  if (!p) {
    return err(400, "bad_request", "Payload incompleto para ponto_coleta_create.");
  }

  // Mesmo schema da Server Action online (PONTO_COLETA_FORM_SCHEMA) —
  // lat/lng chegam como string (payload offline serializa tudo em string),
  // convertidas antes do parse.
  const parsed = PONTO_COLETA_FORM_SCHEMA.safeParse({
    jazida_id: p.jazidaId,
    codigo: p.codigo,
    data_coleta: p.dataColeta,
    etapa: p.etapa || undefined,
    campanha: p.campanha,
    tipo_ponto: p.tipoPonto,
    latitude: Number(p.latitude),
    longitude: Number(p.longitude),
    profundidade_m: p.profundidadeM,
    nivel_agua_m: p.nivelAguaM,
    observacao: p.observacao,
  });
  if (!parsed.success) {
    return err(400, "validation", "Verifique os campos destacados.", {
      fieldErrors: flattenZod(parsed.error),
    });
  }

  const p_payload = {
    jazida_id: p.jazidaId,
    ponto: {
      id: p.pontoColetaId,
      codigo: parsed.data.codigo,
      data_coleta: parsed.data.data_coleta,
      etapa: parsed.data.etapa ?? "",
      campanha: parsed.data.campanha ?? "",
      tipo_ponto: parsed.data.tipo_ponto ?? "",
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      profundidade_m: parsed.data.profundidade_m ?? "",
      nivel_agua_m: parsed.data.nivel_agua_m ?? "",
      observacao: parsed.data.observacao ?? "",
      capturado_lat: p.capturadoLat ?? "",
      capturado_lng: p.capturadoLng ?? "",
    },
    camadas: p.camadas.map((c: PontoColetaCreatePayload["camadas"][number]) => ({
      id: c.id,
      ordem: c.ordem,
      cota_inicial_m: c.cotaInicialM,
      cota_final_m: c.cotaFinalM,
      espessura_m: c.espessuraM,
      horizonte_aproveitavel: c.horizonteAproveitavel,
      descricao: c.descricao,
    })),
    evidencias_ambientais: p.evidenciasAmbientais.map(
      (e: PontoColetaCreatePayload["evidenciasAmbientais"][number]) => ({
        item_key: e.itemKey,
        status: e.status,
      })
    ),
  };

  const { data, error } = await supabase.rpc("fn_sync_ponto_coleta", { p_payload });
  if (error) {
    logger.warn({ err: error, opId: body.id }, "[sync.ponto_coleta_create]");
    return pgErrorToResponse(error);
  }

  revalidatePath(`/jazidas/${p.jazidaId}`);
  return json(
    { ok: true, inserted: data?.inserted === true, pontoColetaId: p.pontoColetaId },
    200
  );
}
