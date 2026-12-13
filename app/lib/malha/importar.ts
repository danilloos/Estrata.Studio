import "server-only";
import type { z } from "zod";
import { createAdminClient } from "@/lib/supabase-admin";
import { logger } from "@/lib/logger";
import { autorizarConcessao, falhaMalha, type FalhaMalha } from "./_autorizacao";
import { renomearEAtualizarHierarquia } from "./_renomear";
import { importarMalhaSchema, type MarcoImportado } from "./schema";

/**
 * Gravação da malha importada (T-169 f3) — chamada pela rota
 * `POST /api/malha/[projetoId]/importar`.
 *
 * Spec — SPECS-Pavicycle.studio.md §T-169-Malha §8. Mesmo invariante das
 * actions admin (lib/admin/_shared.ts): contexto resolvido com RLS, alvo
 * conferido pelo client RLS, e só então escrita com service_role.
 *
 * Devolve status HTTP em vez de lançar: a rota só traduz.
 */

/** Aviso mostrado quando a malha foi gravada mas a hierarquia de trechos homogêneos não pôde ser atualizada. */
export const AVISO_MALHA_HIERARQUIA =
  'A malha foi importada, mas os trechos homogêneos não foram atualizados. Abra Trechos homogêneos e use "Recalcular a partir da malha".';

export type ResultadoImportar =
  | { ok: true; gravados: number; obrasRenomeadas: number; aviso?: string }
  | FalhaMalha;

export async function importarMarcos(projetoId: string, corpo: unknown): Promise<ResultadoImportar> {
  // Concessão visível pela RLS E do tenant efetivo: um id forjado de outro
  // cliente para aqui, antes do service_role.
  const auth = await autorizarConcessao(projetoId);
  if (!auth.ok) return auth;

  const parsed = importarMalhaSchema.safeParse(corpo);
  if (!parsed.success) return falhaMalha(400, descreverErro(parsed.error, corpo));

  const linhas = parsed.data.marcos.map((m) => paraLinha(m, projetoId, auth.tenantId));
  const { error } = await createAdminClient()
    .from("malha_marco")
    .upsert(linhas, { onConflict: "projeto_id,rodovia,km" });

  if (error) {
    // 23505 aqui só pode ser o índice único do endereço coincidente: o
    // principal é a própria chave do upsert.
    if (error.code === "23505") {
      return falhaMalha(400, "Um endereço de leito coincidente do arquivo já pertence a outro marco da malha.");
    }
    logger.error({ err: error, projetoId }, "[malha.importarMarcos]");
    return falhaMalha(500, "Falha ao gravar a malha. Tente de novo; o reenvio é seguro.");
  }

  // T-208: a malha mudou, os nomes automáticos das obras acompanham — uma vez,
  // no último lote, quando a malha já está inteira.
  if (!parsed.data.final) return { ok: true, gravados: linhas.length, obrasRenomeadas: 0 };
  const { renomeadas, aviso } = await renomearEAtualizarHierarquia(projetoId);
  return {
    ok: true,
    gravados: linhas.length,
    obrasRenomeadas: renomeadas,
    ...(aviso ? { aviso: AVISO_MALHA_HIERARQUIA } : {}),
  };
}

function paraLinha(m: MarcoImportado, projetoId: string, tenantId: string) {
  return {
    tenant_id: tenantId,
    projeto_id: projetoId,
    rodovia: m.rodovia,
    uf: m.uf,
    km: m.km,
    rodovia_coincidente: m.rodovia_coincidente,
    km_coincidente: m.km_coincidente,
    // EWKT: o PostGIS aceita texto na entrada de `geometry`.
    geom: `SRID=4326;POINT(${m.lon} ${m.lat})`,
    atributos: m.atributos,
    extras: m.extras,
  };
}

/** Aponta a linha do arquivo quando o problema é num marco específico. */
function descreverErro(erro: z.ZodError, corpo: unknown): string {
  const issue = erro.issues[0];
  const [raiz, indice] = issue.path;
  if (raiz === "marcos" && typeof indice === "number") {
    const linha = (corpo as { marcos?: { linha?: unknown }[] }).marcos?.[indice]?.linha;
    return `Marco inválido (linha ${typeof linha === "number" ? linha : indice + 1}): ${issue.message}.`;
  }
  return `Envio inválido: ${issue.message}.`;
}
