import "server-only";
import { classificarErroBanco, mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";

/**
 * Helpers compartilhados pelos três sub-domínios de `lib/trecho`
 * (aplicação · período · produção) — T-53 fatia 1.
 *
 * Só entra aqui o que tem mais de um consumidor entre os três. Helper de um
 * sub-domínio só mora no arquivo dele.
 *
 * **2-query pattern (client-side join):** `fetchTrechoMap` existe porque os
 * atributos do trecho vivem em tabela normalizada (Option C) e lat/lng são
 * colunas numéricas (não extraídas de geom via ST_X). Espelha
 * `pilha.listPilhas`. Consumido por `aplicacao.listAplicacoes` e
 * `producao.listProducaoByPeriodo`.
 */

// ----------------------------------------------------------------------------
// Helpers internos — busca trechos em batch (compartilhado T-28 + T-29)
// ----------------------------------------------------------------------------

export interface TrechoJoinRow {
  id: string;
  rodovia: string;
  km_inicial: number;
  km_final: number;
  sentido: string;
  pista: string;
  faixa: string;
  latitude: number | null;
  longitude: number | null;
}

/**
 * Busca trechos por ids em 1 query; retorna Map<trecho_id, TrechoJoinRow>.
 *
 * Reusado por listAplicacoes e listProducaoByPeriodo para o join client-side
 * dos atributos do trecho (Option C — atributos vivem no pai).
 */
export async function fetchTrechoMap(
  trechoIds: string[]
): Promise<Map<string, TrechoJoinRow>> {
  const map = new Map<string, TrechoJoinRow>();
  if (trechoIds.length === 0) return map;

  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("trecho")
    .select(
      "id, rodovia, km_inicial, km_final, sentido, pista, faixa, latitude, longitude"
    )
    .in("id", trechoIds)
    .is("excluido_em", null);

  if (error) {
    logger.warn({ err: error }, "[trecho.fetchTrechoMap]");
    return map;
  }

  for (const r of data ?? []) {
    const row = r as TrechoJoinRow;
    if (!row.id) continue;
    map.set(row.id, {
      id: row.id,
      rodovia: row.rodovia,
      km_inicial: Number(row.km_inicial),
      km_final: Number(row.km_final),
      sentido: row.sentido,
      pista: row.pista,
      faixa: row.faixa,
      latitude: row.latitude !== null ? Number(row.latitude) : null,
      longitude: row.longitude !== null ? Number(row.longitude) : null,
    });
  }

  return map;
}

/** Traduz mensagens comuns do Postgres para pt-BR amigável ao usuário. */
const MSG_ERRO: MensagensErroBanco = {
  rls: "Acesso negado: você não tem permissão nesta obra.",
  duplicado: "Já existe um lançamento para este trecho e etapa neste período.",
  referencia: "Referência inválida (obra, lote, usina ou empreiteira não existe).",
  checagem: "Valor inválido para sentido, pista, faixa, motivo, etapa ou unidade.",
  padrao: "Falha ao salvar lançamento.",
};

export function translatePgError(err: ErroBancoEntrada | null | undefined): string {
  // Sem SQLSTATE próprio: só a coluna citada na mensagem identifica o caso.
  if (classificarErroBanco(err ?? {}) === "outro" && /treno|km_final|km_inicial/i.test(err?.message ?? "")) {
    return "KM final deve ser maior ou igual ao KM inicial.";
  }
  return mensagemErroBanco(err, MSG_ERRO);
}

