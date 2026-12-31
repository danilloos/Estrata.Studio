import "server-only";

import { createServerClient } from "@/lib/supabase-server";
import { ehSoLaboratorio, requireUser } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { mensagemErroBanco } from "@/lib/db/erro";
import { formatPercentVariavel } from "@/lib/domain/format";
import { calcularFicha } from "./calculo";
import { contextoGmm } from "./gmm_leitura";
import { CAMPO_GMM, MSG_GMM } from "./gmm_ref";
import { FICHA_STATUS_TERMINAIS, feLigaTraco, isFichaStatusTerminal } from "./status";
import { brutoDeProjeto, valoresDeProjeto } from "./valores_projeto";

/**
 * Traço da ficha de mistura asfáltica (DECISÃO-474 item 4). Quem escreve lê o cadastro da concessão; o laboratório lê a
 * visão mínima da obra (nome, faixa e teor de projeto).
 */
export interface TracoOpcao {
  id: string;
  rotulo: string;
}

type Linha = { id: string; numero: string; faixa: string | null; teor_ligante_alvo: number | string | null; ativo: boolean; status: string };
const COLUNAS = "id, numero, faixa, teor_ligante_alvo, ativo, status";

const MSG_FORA_DA_OBRA = "Mistura não encontrada na concessão desta obra.";
const MSG_ERRO = {
  rls: "Você não pode mudar a mistura desta ficha.",
  padrao: "Não foi possível gravar a mistura da ficha. Tente de novo.",
};

export function rotuloDoTraco(t: Pick<Linha, "numero" | "faixa" | "teor_ligante_alvo">): string {
  const teor = t.teor_ligante_alvo === null || t.teor_ligante_alvo === "" ? null : Number(t.teor_ligante_alvo);
  return [t.numero, t.faixa ? `faixa ${t.faixa}` : null, teor === null ? null : `teor de projeto ${formatPercentVariavel(teor)}`]
    .filter(Boolean)
    .join(", ");
}

/** Traços da concessão da obra; `null` = a leitura falhou. */
export async function lerTracos(obraId: string): Promise<Linha[] | null> {
  const supabase = await createServerClient();
  let consulta;
  if (await ehSoLaboratorio()) {
    consulta = supabase.from("vw_laboratorio_traco_obra").select(COLUNAS).eq("obra_id", obraId);
  } else {
    const { data: obra, error } = await supabase.from("obra").select("projeto_id").eq("id", obraId).maybeSingle();
    if (error) {
      logger.warn({ err: error, obraId }, "[ficha.traco] obra");
      return null;
    }
    const projetoId = (obra as { projeto_id: string | null } | null)?.projeto_id;
    if (!projetoId) return [];
    consulta = supabase.from("projeto_dosagem").select(COLUNAS).eq("project_id", projetoId);
  }
  const { data, error } = await consulta.order("numero", { ascending: true });
  if (error) {
    logger.warn({ err: error, obraId }, "[ficha.traco] lista");
    return null;
  }
  return (data ?? []) as unknown as Linha[];
}

/** Opções do seletor: traços em uso da concessão, e sempre o traço que a ficha já tem. */
export async function listTracosParaFicha(obraId: string, atualId?: string | null): Promise<TracoOpcao[]> {
  return ((await lerTracos(obraId)) ?? [])
    .filter((t) => t.id === atualId || (t.ativo && t.status !== "obsoleto"))
    .map((t) => ({ id: t.id, rotulo: rotuloDoTraco(t) }));
}

/** Confere o traço na concessão da obra (o banco confere de novo). `naoLido`: a leitura falhou, vale tentar de novo. */
export async function conferirTraco(obraId: string, tracoId: string): Promise<{ erro?: string; naoLido?: true }> {
  const tracos = await lerTracos(obraId);
  if (!tracos) return { erro: MSG_ERRO.padrao, naoLido: true };
  return tracos.some((t) => t.id === tracoId) ? {} : { erro: MSG_FORA_DA_OBRA };
}

const sem = (dado: Record<string, unknown>, chaves: readonly string[]) =>
  Object.fromEntries(Object.entries(dado).filter(([k]) => !chaves.includes(k)));

/**
 * Troca o traço da ficha e recalcula na mesma gravação. O que veio do traço anterior (temperatura e curva de projeto,
 * densidade máxima automática) sai: é de outra mistura. O que foi digitado fica.
 */
export async function updateFichaTraco(fichaId: string, obraId: string, tracoId: string | null): Promise<{ error?: string; loteId?: string | null }> {
  const user = await requireUser();
  const supabase = await createServerClient();
  const { data, error: erroLer } = await supabase
    .from("ficha_en_saio")
    .select("id, status, fe_code, variante, versao, projeto_dosagem_id, lote_usinagem_id, atributos, resultado_bruto")
    .eq("id", fichaId)
    .eq("obra_id", obraId)
    .is("excluido_em", null)
    .maybeSingle();
  if (erroLer) {
    logger.warn({ err: erroLer, fichaId }, "[ficha.updateFichaTraco] ficha");
    return { error: mensagemErroBanco(erroLer, MSG_ERRO) };
  }
  if (!data) return { error: "Ficha não encontrada nesta obra ou acesso negado." };
  const feCode = data.fe_code as string;
  const anterior = (data.projeto_dosagem_id as string | null) ?? null;
  const loteId = (data.lote_usinagem_id as string | null) ?? null;
  if (isFichaStatusTerminal(String(data.status))) return { error: "Esta ficha foi finalizada (somente leitura); a mistura não pode mudar." };
  if (!feLigaTraco(feCode)) return { error: "Só as fichas de mistura asfáltica se ligam a um traço." };
  if (tracoId === anterior) return { loteId };
  if (tracoId) {
    const { erro } = await conferirTraco(obraId, tracoId);
    if (erro) return { error: erro };
  }
  const gmm = await contextoGmm(feCode, obraId, tracoId);
  // Sem a lista, a ficha ficaria com a mistura nova e sem a densidade máxima dela.
  if (tracoId && CAMPO_GMM[feCode] && !gmm) return { error: MSG_GMM.leitura };

  const guardados = (data.atributos ?? {}) as Record<string, unknown>;
  const gmmAutomatica = CAMPO_GMM[feCode] && !guardados.gmm_ref_id && guardados.gmm_ref_origem_id;
  const atributos = sem(guardados, [
    ...Object.keys(await valoresDeProjeto(feCode, anterior)),
    ...(gmmAutomatica ? ["gmm_ref_origem_id"] : []),
  ]);
  const resultadoBruto = sem((data.resultado_bruto ?? {}) as Record<string, unknown>, [
    ...Object.keys(await brutoDeProjeto(feCode, anterior)),
    ...(gmmAutomatica ? [CAMPO_GMM[feCode]] : []),
  ]);
  const c = await calcularFicha({
    feCode,
    variante: (data.variante as string | null) ?? null,
    obraId,
    atributos,
    resultadoBruto,
    valoresProjeto: await valoresDeProjeto(feCode, tracoId),
    brutoProjeto: await brutoDeProjeto(feCode, tracoId),
    gmm,
  });

  const { data: gravada, error } = await supabase
    .from("ficha_en_saio")
    .update({
      projeto_dosagem_id: tracoId,
      atributos: c.atributos,
      resultado_bruto: c.resultadoBruto,
      resultado_calc: c.resultadoCalc,
      inconsistencias: c.inconsistencias,
      limites_aplicados: c.limites,
      atualizado_por: user.id,
    })
    .eq("id", fichaId)
    .eq("obra_id", obraId)
    .eq("versao", data.versao as number)
    .is("excluido_em", null)
    .not("status", "in", `(${FICHA_STATUS_TERMINAIS.join(",")})`)
    .select("id")
    .maybeSingle();
  if (error) {
    logger.warn({ err: error, fichaId }, "[ficha.updateFichaTraco]");
    return { error: mensagemErroBanco(error, MSG_ERRO) };
  }
  if (!gravada) return { error: "A ficha mudou enquanto você trabalhava. Recarregue a página e tente de novo." };
  return { loteId };
}
