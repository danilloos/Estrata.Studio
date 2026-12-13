import "server-only";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase-admin";
import { logger } from "@/lib/logger";
import { calcularDiff, type Alteracao, type ResultadoDiff } from "@/lib/domain/malha/planilha";
import { autorizarConcessao, falhaMalha, type FalhaMalha } from "./_autorizacao";
import { renomearEAtualizarHierarquia } from "./_renomear";
import { AVISO_MALHA_HIERARQUIA } from "./importar";
import { ErroPlanilha, lerPlanilhaMalha } from "./planilha_xlsx";
import { lerMarcosCompletos } from "./queries";

/**
 * Reimportação da planilha da malha (T-169 f4) — chamada pela rota
 * `POST /api/malha/[projetoId]/reimport`. Spec §T-169-Malha §7.
 *
 * Duas fases, sem estado no servidor:
 *   1. prévia: lê a planilha, calcula o diff contra o banco e devolve as
 *      mudanças + um hash delas. Não grava nada.
 *   2. confirmar: o cliente reenvia o MESMO arquivo com o hash. O diff é
 *      recalculado; se o hash não bate, a malha ou a planilha mudou desde a
 *      prévia e nada é gravado — o usuário nunca grava algo diferente do que viu.
 */

export type AlteracaoPrevia = Omit<Alteracao, "id" | "atributos" | "extras">;

export type ResultadoReimport =
  | {
      ok: true;
      fase: "previa";
      alteracoes: AlteracaoPrevia[];
      erros: ResultadoDiff["erros"];
      semMudanca: number;
      hash: string;
    }
  | { ok: true; fase: "gravado"; gravados: number; obrasRenomeadas: number; aviso?: string }
  | FalhaMalha;

export async function reimportarPlanilha(
  projetoId: string,
  bytes: Buffer,
  opcoes: { confirmar?: boolean; hash?: string }
): Promise<ResultadoReimport> {
  const auth = await autorizarConcessao(projetoId);
  if (!auth.ok) return auth;

  let planilha: Awaited<ReturnType<typeof lerPlanilhaMalha>>;
  try {
    planilha = await lerPlanilhaMalha(bytes);
  } catch (e) {
    if (e instanceof ErroPlanilha) return falhaMalha(400, e.message);
    throw e;
  }

  const existentes = await lerMarcosCompletos(projetoId);
  if (!existentes) return falhaMalha(500, "Não foi possível ler a malha atual. Tente de novo.");

  const diff = calcularDiff(planilha.cabecalho, planilha.linhas, existentes);
  const hash = hashDoDiff(diff.alteracoes);

  if (!opcoes.confirmar) {
    return {
      ok: true,
      fase: "previa",
      alteracoes: diff.alteracoes.map(({ linha, rodovia, km, mudancas }) => ({ linha, rodovia, km, mudancas })),
      erros: diff.erros,
      semMudanca: diff.semMudanca,
      hash,
    };
  }

  if (opcoes.hash !== hash) {
    return falhaMalha(409, "A malha ou a planilha mudou desde a prévia. Gere a prévia de novo.");
  }
  if (diff.alteracoes.length === 0) return { ok: true, fase: "gravado", gravados: 0, obrasRenomeadas: 0 };

  const { data, error } = await createAdminClient().rpc("malha_marco_atualizar_atributos", {
    p_projeto_id: projetoId,
    p_alteracoes: diff.alteracoes.map(({ id, atributos, extras }) => ({ id, atributos, extras })),
  });
  if (error) {
    logger.error({ err: error, projetoId }, "[malha.reimportarPlanilha]");
    return falhaMalha(500, "Falha ao gravar as alterações. Nada foi aplicado; tente de novo.");
  }
  const { renomeadas, aviso } = await renomearEAtualizarHierarquia(projetoId);
  return {
    ok: true,
    fase: "gravado",
    gravados: Number(data),
    obrasRenomeadas: renomeadas,
    ...(aviso ? { aviso: AVISO_MALHA_HIERARQUIA } : {}),
  };
}

/** Só o que seria gravado entra no hash: id + estado final de cada marco. */
function hashDoDiff(alteracoes: Alteracao[]): string {
  const conteudo = JSON.stringify(alteracoes.map((a) => [a.id, a.atributos, a.extras]));
  return createHash("sha256").update(conteudo).digest("hex");
}
