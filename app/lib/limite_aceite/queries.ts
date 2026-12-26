import "server-only";

import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { ehSoLaboratorio, requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { mensagemErroBanco } from "@/lib/db/erro";
import type { LimiteAceiteRow, LimiteParametro, LimiteTipo, LimiteValores } from "./schema";
import {
  PAR_MEDIA_INDIVIDUAL,
  LIMITE_NORMATIVO_DEFAULTS,
  LIMITE_PARAMETROS,
  LIMITE_VALORES_SCHEMA_BY_TIPO,
  camposFrouxos,
} from "./schema";

/**
 * Queries de Limites de aceite (Fase 4). Cascata tenant→obra espelhando
 * lib/plano_controle/queries.ts — RLS resolve o isolamento.
 */


export async function listLimitesAceite(): Promise<LimiteAceiteRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("limite_aceite")
    .select("id, tenant_id, obra_id, tipo, valores, contrato_ref, criado_em, atualizado_em")
    .order("tipo", { ascending: true })
    .order("obra_id", { ascending: false, nullsFirst: true });
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[limite_aceite.listLimitesAceite]");
    return [];
  }
  return (data ?? []) as unknown as LimiteAceiteRow[];
}

/** Laboratório (0227): limites só da concessão dele, pela visão mínima (o banco filtra); só o que o cálculo usa. */
async function listLimitesLaboratorio(): Promise<LimiteAceiteRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("vw_laboratorio_limite_aceite").select("obra_id, tipo, valores");
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[limite_aceite.listLimitesLaboratorio]");
    return [];
  }
  return data as unknown as LimiteAceiteRow[];
}

/** As linhas de limite que o usuário enxerga: visão mínima para o laboratório, tabela para os demais. */
export async function lerLimitesDoUsuario(): Promise<LimiteAceiteRow[]> {
  return (await ehSoLaboratorio()) ? listLimitesLaboratorio() : listLimitesAceite();
}

/**
 * Limite EFETIVO de um tipo para a obra, em camadas por campo (obra > tenant >
 * normativo). Sempre devolve um valor — o motor nunca fica sem
 * limite. Server-only: consumido por pages/actions que injetam no motor.
 */
export async function getLimiteEfetivo<T extends LimiteTipo>(
  obraId: string | null,
  tipo: T,
  /** Linhas já lidas por `lerLimitesDoUsuario` (quem pede vários tipos lê uma vez só). */
  linhas?: LimiteAceiteRow[]
): Promise<LimiteValores[T]> {
  const rows = linhas ?? (await lerLimitesDoUsuario());
  const doTipo = rows.filter((r) => r.tipo === tipo);
  const override =
    obraId != null ? doTipo.find((r) => r.obra_id === obraId) : undefined;
  const tenant = doTipo.find((r) => r.obra_id === null);
  // DECISÃO-53 c: camadas norma ← tenant ← obra. Campo ausente numa camada (linha gravada
  // antes de campos novos) vem da de baixo; nunca cai na norma por cima do valor do tenant.
  const efetivo: Record<string, number> = {
    ...(LIMITE_VALORES_SCHEMA_BY_TIPO[tipo].parse(LIMITE_NORMATIVO_DEFAULTS[tipo]) as Record<string, number>),
    ...((tenant?.valores ?? {}) as Record<string, number>),
    ...((override?.valores ?? {}) as Record<string, number>),
  };
  // Linha antiga sem o campo da média cai na norma e pode ficar mais frouxa que a individual
  // da própria camada: o efetivo nunca deixa a média passar da individual.
  const par = PAR_MEDIA_INDIVIDUAL[tipo];
  if (par && efetivo[par[0]] > efetivo[par[1]]) efetivo[par[0]] = efetivo[par[1]];
  return efetivo as LimiteValores[T];
}

// T-272 F6: o trigger do banco (0158) recusa obra mais frouxa que o cliente com 23514.
const MSG_OBRA_FROUXA = "A obra só pode apertar o limite do cliente, nunca afrouxar. Revise os valores.";
const MSG_SALVAR_ATUALIZAR = { checagem: MSG_OBRA_FROUXA, padrao: "Falha ao atualizar o limite." };
const MSG_SALVAR_INSERIR = { checagem: MSG_OBRA_FROUXA, padrao: "Falha ao salvar o limite." };

export type LimiteWriteResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * Upsert de limite por escopo (obra_id null = default do tenant).
 * Valida: zod por tipo + justificativa obrigatória (T-227). Tenant (obra null)
 * pode afrouxar a norma; obra só aperta o efetivo do tenant.
 * Mesma técnica select-then-branch da 0034 (índice de expressão não casa
 * com ON CONFLICT simples).
 */
export async function salvarLimiteAceite(args: {
  obraId: string | null;
  tipo: LimiteTipo;
  valores: Record<string, number>;
  justificativa: string;
  contratoRef?: string | null;
}): Promise<LimiteWriteResult> {
  const { obraId, tipo, valores } = args;

  // Validação de forma primeiro — SEM IO: entrada inválida nem chega a
  // resolver sessão/tenant.
  const parsed = LIMITE_VALORES_SCHEMA_BY_TIPO[tipo].safeParse(valores);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }

  const justificativa = (args.justificativa ?? "").trim();
  if (!justificativa) {
    return {
      ok: false,
      error: "Informe a justificativa.",
      fieldErrors: { justificativa: "Justificativa obrigatória." },
    };
  }

  const user = await requireUser();
  const supabase = await createServerClient();
  const tenantId = await resolveTenantId(supabase, user.id);
  if (!tenantId) {
    return { ok: false, error: "Sessão não confirmada. Atualize a página." };
  }

  // T-227: obra só aperta o efetivo do tenant (sem linha do tenant: a norma).
  if (obraId !== null) {
    const { data: tenantRow, error: tenantErr } = await supabase
      .from("limite_aceite")
      .select("valores")
      .eq("tenant_id", tenantId)
      .eq("tipo", tipo)
      .is("obra_id", null)
      .maybeSingle();
    // Sem o limite do cliente não há referência segura: cair para a norma
    // deixaria a obra afrouxar um cliente mais exigente.
    if (tenantErr) {
      logger.warn({ err: tenantErr }, "[limite_aceite.salvarLimiteAceite] limite do tenant");
      return { ok: false, error: "Não foi possível conferir o limite do cliente. Tente novamente." };
    }
    const referencia =
      (tenantRow?.valores as Record<string, number> | undefined) ??
      LIMITE_NORMATIVO_DEFAULTS[tipo];
    const frouxos = camposFrouxos(
      tipo,
      parsed.data as Record<string, number>,
      referencia
    );
    if (frouxos.length > 0) {
      const fieldErrors: Record<string, string> = {};
      for (const c of frouxos) {
        fieldErrors[c] = "A obra só pode apertar o limite do cliente, nunca afrouxar.";
      }
      return {
        ok: false,
        error: `A obra só pode apertar o limite do cliente — revise: ${frouxos.join(", ")}.`,
        fieldErrors,
      };
    }
  }

  // Sem colunas capturado_* (geo-auditoria): limite de aceite é config de
  // contrato (admin em mesa), não captura em campo — molde das tabelas de
  // campo (0037) não se aplica aqui.
  const payload = {
    tenant_id: tenantId,
    obra_id: obraId,
    tipo,
    valores: parsed.data,
    justificativa,
    contrato_ref: args.contratoRef || null,
    criado_por: user.id,
  };

  // T-134: filtro condicional por escopo. O operador `is` do PostgREST só
  // aceita null/true/false — com um UUID ele nunca casa, e o lookup falhava
  // para limite de obra: caía no INSERT abaixo e colidia com o unique index
  // `ux_limite_aceite_escopo_tipo` (0044), deixando o limite por obra
  // criável mas não editável. Mesmo ternário já usado em
  // `fe_habilitada/queries.ts`, `gate/queries.ts` e `plano_controle/actions.ts`.
  let existeQuery = supabase
    .from("limite_aceite")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("tipo", tipo);
  existeQuery =
    obraId === null
      ? existeQuery.is("obra_id", null)
      : existeQuery.eq("obra_id", obraId);
  const { data: existente } = await existeQuery.maybeSingle();

  if (existente) {
    const { error } = await supabase
      .from("limite_aceite")
      .update({ ...payload, criado_por: undefined })
      .eq("id", existente.id as string);
    if (error) {
      logger.warn({ err: error }, "[limite_aceite.salvarLimiteAceite.update]");
      return { ok: false, error: mensagemErroBanco(error, MSG_SALVAR_ATUALIZAR) };
    }
    return { ok: true, id: existente.id as string };
  }

  const { data, error } = await supabase
    .from("limite_aceite")
    .insert(payload)
    .select("id")
    .single();
  if (error) {
    logger.warn({ err: error }, "[limite_aceite.salvarLimiteAceite.insert]");
    return { ok: false, error: mensagemErroBanco(error, MSG_SALVAR_INSERIR) };
  }
  return { ok: true, id: data.id as string };
}

export async function removerLimiteAceite(id: string): Promise<LimiteWriteResult> {
  const supabase = await createServerClient();
  const { error } = await supabase.from("limite_aceite").delete().eq("id", id);
  if (error) {
    logger.warn({ err: error }, "[limite_aceite.removerLimiteAceite]");
    return { ok: false, error: "Falha ao remover o limite." };
  }
  return { ok: true, id };
}

// ----------------------------------------------------------------------------
// T-227 S2.2 — tabela "Calibração de fichas" (DECISÃO-47)
// ----------------------------------------------------------------------------

export type NivelLimite = "norma" | "cliente" | "obra";

export interface CalibracaoRow extends LimiteParametro {
  valorNorma: number;
  valorEfetivo: number;
  nivel: NivelLimite;
}

const EPS = 1e-9;
const iguais = (a: number, b: number) => Math.abs(a - b) < EPS;

/** Valor de um campo no nível de cima do escopo: cliente (se obra) ou norma. */
function valorDeCima(
  rows: LimiteAceiteRow[],
  obraId: string | null,
  tipo: LimiteTipo,
  campo: string
): { valor: number; nivel: NivelLimite } {
  const norma = LIMITE_NORMATIVO_DEFAULTS[tipo][campo];
  if (obraId !== null) {
    const cli = rows.find((r) => r.tipo === tipo && r.obra_id === null)?.valores?.[campo];
    if (typeof cli === "number" && !iguais(cli, norma)) return { valor: cli, nivel: "cliente" };
  }
  return { valor: norma, nivel: "norma" };
}

/** Uma linha por (tipo, campo), com o valor efetivo no escopo e de onde ele vem. */
export async function listCalibracao(obraId: string | null): Promise<CalibracaoRow[]> {
  const rows = await listLimitesAceite();
  return LIMITE_PARAMETROS.map((p) => {
    const valorNorma = LIMITE_NORMATIVO_DEFAULTS[p.tipo][p.campo];
    const cima = valorDeCima(rows, obraId, p.tipo, p.campo);
    const doEscopo = rows.find((r) => r.tipo === p.tipo && r.obra_id === obraId)?.valores?.[p.campo];
    if (typeof doEscopo === "number" && !iguais(doEscopo, cima.valor)) {
      return { ...p, valorNorma, valorEfetivo: doEscopo, nivel: obraId === null ? "cliente" : "obra" };
    }
    return { ...p, valorNorma, valorEfetivo: cima.valor, nivel: cima.nivel };
  });
}

/**
 * Valores do tipo inteiro no escopo, base para trocar um campo só: linha do
 * escopo, senão o nível de cima campo a campo.
 */
export async function getValoresBaseLimite(
  obraId: string | null,
  tipo: LimiteTipo
): Promise<Record<string, number>> {
  const rows = await listLimitesAceite();
  const atual = rows.find((r) => r.tipo === tipo && r.obra_id === obraId)?.valores ?? {};
  const base: Record<string, number> = { ...atual };
  for (const campo of Object.keys(LIMITE_NORMATIVO_DEFAULTS[tipo])) {
    if (typeof base[campo] !== "number") base[campo] = valorDeCima(rows, obraId, tipo, campo).valor;
  }
  return base;
}

/** Devolve o campo ao valor do nível de cima; apaga a linha se nada mais difere. */
export async function restaurarCampoLimite(args: {
  obraId: string | null;
  tipo: LimiteTipo;
  campo: string;
}): Promise<LimiteWriteResult> {
  const { obraId, tipo, campo } = args;
  const rows = await listLimitesAceite();
  const linha = rows.find((r) => r.tipo === tipo && r.obra_id === obraId);
  if (!linha) return { ok: true, id: "" };
  const cima = valorDeCima(rows, obraId, tipo, campo);
  const normativos = Object.keys(LIMITE_NORMATIVO_DEFAULTS[tipo]);
  // Linha antiga sem algum campo do tipo herda o de cima, senão o schema recusa a gravação.
  const herdados = Object.fromEntries(normativos.map((c) => [c, valorDeCima(rows, obraId, tipo, c).valor]));
  const valores: Record<string, number> = {
    ...herdados,
    ...(linha.valores as Record<string, number>),
    [campo]: cima.valor,
  };
  const extras = Object.keys(valores).filter((k) => !normativos.includes(k));
  const tudoIgual =
    extras.length === 0 &&
    normativos.every((c) => iguais(valores[c], valorDeCima(rows, obraId, tipo, c).valor));
  if (tudoIgual) return removerLimiteAceite(linha.id);
  return salvarLimiteAceite({
    obraId,
    tipo,
    valores,
    justificativa: `restaurado ao padrão de ${cima.nivel}`,
  });
}

export interface HistoricoLimiteItem {
  id: string;
  ts: string;
  acao: string;
  userId: string | null;
  justificativa: string | null;
  valoresAntes: Record<string, number> | null;
  valoresDepois: Record<string, number> | null;
}

const HISTORICO_LIMITE_MAX = 20;
const HISTORICO_LIMITE_LEITURA = 400;

/** Histórico do tipo no escopo, lido da trilha `auditoria` (mais recente primeiro). */
export async function listHistoricoLimite(
  tipo: LimiteTipo,
  obraId: string | null
): Promise<HistoricoLimiteItem[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("auditoria")
    .select("id, ts, acao, user_id, antes, depois")
    .eq("entidade_tipo", "limite_aceite")
    .or(`depois->>tipo.eq.${tipo},antes->>tipo.eq.${tipo}`)
    .order("ts", { ascending: false })
    .limit(HISTORICO_LIMITE_LEITURA);
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[limite_aceite.listHistoricoLimite]");
    return [];
  }
  type Snap = { tipo?: string; obra_id?: string | null; valores?: Record<string, number>; justificativa?: string } | null;
  return (data as Array<Record<string, unknown>>)
    .filter((r) => {
      const s = ((r.depois ?? r.antes) as Snap) ?? null;
      return s?.tipo === tipo && (s.obra_id ?? null) === obraId;
    })
    .sort((a, b) => String(b.ts).localeCompare(String(a.ts)))
    .slice(0, HISTORICO_LIMITE_MAX)
    .map((r) => ({
      id: String(r.id),
      ts: String(r.ts),
      acao: String(r.acao),
      userId: (r.user_id as string | null) ?? null,
      justificativa: ((r.depois as Snap)?.justificativa as string | undefined) ?? null,
      valoresAntes: ((r.antes as Snap)?.valores as Record<string, number> | undefined) ?? null,
      valoresDepois: ((r.depois as Snap)?.valores as Record<string, number> | undefined) ?? null,
    }));
}
