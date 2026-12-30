import "server-only";

import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { lerPaginado, type ConsultaPaginavel } from "@/lib/db/paginar";
import { formatTimestamp, FUSO_PADRAO } from "@/lib/domain/format";
import { CAMPO_GMM, GMM_MANUAL, ordenarOpcoesGmm, situacaoDaOrigem, type GmmOpcao } from "@/lib/ficha/gmm_ref";

/** O que `calcularFicha` precisa para achar a densidade máxima da ficha. */
export type ContextoGmm = { tracoId: string | null; opcoes: GmmOpcao[] };

type Linha = { id: string; codigo_exibicao: string | null; gmm: unknown; validado_em: string | null; projeto_dosagem_id: string | null };

/** Ensaios de densidade máxima validados da obra (RLS), o mais recente primeiro. `null` = a leitura falhou. */
export async function listarGmmValidadas(obraId: string): Promise<GmmOpcao[] | null> {
  const supabase = await createServerClient();
  const r = await lerPaginado<Linha>(
    () =>
      supabase
        .from("ficha_en_saio")
        .select("id, codigo_exibicao, gmm:resultado_calc->gmm, validado_em, projeto_dosagem_id")
        .eq("obra_id", obraId)
        .eq("fe_code", "FE34")
        .eq("status", "validado")
        .is("excluido_em", null) as unknown as ConsultaPaginavel,
    ["id"]
  );
  if (!r.ok) {
    logger.warn({ err: r.error, obraId }, "[ficha.listarGmmValidadas]");
    return null;
  }
  return ordenarOpcoesGmm(
    r.rows.map((l) => ({
      id: l.id,
      codigo: l.codigo_exibicao ?? "FE34 sem código",
      gmm: l.gmm as number,
      validadoEm: l.validado_em,
      tracoId: l.projeto_dosagem_id,
    }))
  );
}

/** Para recálculo de várias fichas: os ensaios de cada obra são lidos uma vez só. */
export function leitorGmm() {
  const porObra = new Map<string, GmmOpcao[] | null>();
  return async (feCode: string, obraId: string, tracoId: string | null | undefined): Promise<ContextoGmm | undefined> => {
    if (!CAMPO_GMM[feCode]) return undefined;
    if (!porObra.has(obraId)) porObra.set(obraId, await listarGmmValidadas(obraId));
    const opcoes = porObra.get(obraId);
    return opcoes ? { tracoId: tracoId ?? null, opcoes } : undefined;
  };
}

/** Ficha que não usa densidade máxima, ou leitura que falhou: `undefined`, e o valor gravado fica como está. */
export async function contextoGmm(feCode: string, obraId: string, tracoId: string | null | undefined): Promise<ContextoGmm | undefined> {
  return leitorGmm()(feCode, obraId, tracoId);
}

/**
 * Origem da densidade máxima para o laudo: o código do ensaio e, se ele ainda está validado com o valor impresso, o dia
 * da validação. A data de uma correção posterior não sai ao lado do valor antigo. Leitura que falha lança: o laudo não sai
 * calado sobre a origem.
 */
export async function origemGmmParaLaudo(
  ficha: { fe_code: string; atributos: Record<string, unknown> | null; resultado_bruto: Record<string, unknown> | null },
  obraId: string
): Promise<string | undefined> {
  const campo = CAMPO_GMM[ficha.fe_code];
  const origemId = ficha.atributos?.gmm_ref_origem_id;
  if (!campo) return undefined;
  if (ficha.atributos?.gmm_ref_id === GMM_MANUAL) return "valor digitado";
  if (typeof origemId !== "string" || !origemId) return undefined;
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select("codigo_exibicao, status, validado_em, gmm:resultado_calc->gmm")
    .eq("id", origemId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .maybeSingle();
  if (error) throw new Error(`Origem da densidade máxima não lida: ${error.message}`);
  if (!data) return "ensaio de origem retirado";
  const codigo = (data.codigo_exibicao as string | null) ?? "FE34 sem código";
  const opcao: GmmOpcao = { id: origemId, codigo, gmm: data.gmm as number, validadoEm: data.validado_em as string | null, tracoId: null };
  const emDia = data.status === "validado" && situacaoDaOrigem(origemId, ficha.resultado_bruto?.[campo], [opcao]) === "em_dia";
  const dia = emDia ? formatTimestamp(opcao.validadoEm, FUSO_PADRAO)?.slice(0, 10) : null;
  return dia ? `${codigo}, validado em ${dia}` : codigo;
}

type LinhaUso = { id: string; codigo_exibicao: string | null; fe_code: string; origem: string } & Record<string, unknown>;

/** Fichas validadas da obra cujo ensaio de origem mudou de valor ou deixou de valer: elas não mudam, e o gestor é avisado. */
export async function fichasComGmmMudada(obraId: string): Promise<{ id: string; codigo: string }[]> {
  const supabase = await createServerClient();
  const campos = [...new Set(Object.values(CAMPO_GMM))].map((c) => `${c}:resultado_bruto->${c}`).join(", ");
  const r = await lerPaginado<LinhaUso>(
    () =>
      supabase
        .from("ficha_en_saio")
        .select(`id, codigo_exibicao, fe_code, origem:atributos->>gmm_ref_origem_id, ${campos}`)
        .eq("obra_id", obraId)
        .in("fe_code", Object.keys(CAMPO_GMM))
        .eq("status", "validado")
        .not("atributos->>gmm_ref_origem_id", "is", null)
        .is("excluido_em", null) as unknown as ConsultaPaginavel,
    ["id"]
  );
  if (!r.ok) {
    logger.warn({ err: r.error, obraId }, "[ficha.fichasComGmmMudada]");
    return [];
  }
  const opcoes = r.rows.length > 0 ? await listarGmmValidadas(obraId) : null;
  if (!opcoes) return [];
  return r.rows
    .filter((f) => situacaoDaOrigem(f.origem, f[CAMPO_GMM[f.fe_code]], opcoes) !== "em_dia")
    .map((f) => ({ id: f.id, codigo: f.codigo_exibicao ?? f.fe_code }));
}
