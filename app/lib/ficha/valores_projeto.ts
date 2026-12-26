import "server-only";

import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { ehSoLaboratorio } from "@/lib/auth";
import { valoresDaOpcaoFe02, type Fe02Opcao } from "@/lib/ficha/fe02_ref";
import { curvaParaBrutoFe20, linhasParaCurva } from "@/lib/projeto_dosagem/curva";

/**
 * Valores de projeto que a ficha herda do traço (T-227 S3a.4, C13/DECISÃO-51 c).
 * Ficha com `projeto_dosagem_id`: o atributo de projeto vem do `projeto_dosagem`
 * e a grade o trava; sem traço, segue digitado.
 *
 * Mapa: FE -> (atributo da ficha -> coluna do traço). Só entra aqui o que o
 * traço realmente tem: hoje a temperatura da mistura. `teor_projeto` (FE20),
 * RT e estabilidade não entram — `teor_ligante_alvo` é calculado por trigger
 * a partir da composição e o traço não guarda RT/estabilidade.
 */
export const ATRIBUTOS_DE_PROJETO: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  FE18: { temp_mistura_projeto_c: "temperatura_alvo" },
  FE21: { temp_projeto_c: "temperatura_alvo" },
};

/**
 * T-245 (SPECS §Curva-Projeto): FE -> campo `table_9peneiras` de `resultado_bruto` que o traço preenche com a
 * curva de projeto (retida = 100 − passante) quando as 12 peneiras estão no traço. A grade o trava.
 */
export const CURVA_DE_PROJETO: Readonly<Record<string, string>> = { FE20: "gr_projeto" };

/** Puro: `resultado_bruto` herdado do traço a partir das linhas da curva; curva incompleta não herda. */
export function brutoDoTraco(
  feCode: string,
  linhas: ReadonlyArray<{ peneira: string; passante_pct: number | string }>
): Record<string, unknown> {
  const campo = CURVA_DE_PROJETO[feCode];
  if (!campo) return {};
  const bruto = curvaParaBrutoFe20(linhasParaCurva(linhas));
  return bruto ? { [campo]: bruto } : {};
}

/** Lê a curva do traço pela conexão do usuário (RLS). Sem traço ou FE sem mapa não consulta. */
export async function brutoDeProjeto(
  feCode: string,
  dosagemId: string | null | undefined
): Promise<Record<string, unknown>> {
  if (!dosagemId || !CURVA_DE_PROJETO[feCode]) return {};
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from((await ehSoLaboratorio()) ? "vw_laboratorio_projeto_dosagem_curva" : "projeto_dosagem_curva")
    .select("peneira, passante_pct")
    .eq("dosagem_id", dosagemId);
  // DECISÃO-53 d: erro de leitura não vira "traço sem curva" em silêncio.
  if (error) {
    logger.warn({ err: error }, "[valores_projeto.brutoDeProjeto]");
    return {};
  }
  return brutoDoTraco(feCode, (data ?? []) as { peneira: string; passante_pct: number | string }[]);
}

/** Igual a `brutoDeProjeto`, partindo do id da ficha (action de salvar). */
export async function brutoDeProjetoDaFicha(fichaId: string, feCode: string): Promise<Record<string, unknown>> {
  if (!CURVA_DE_PROJETO[feCode]) return {};
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select("projeto_dosagem_id")
    .eq("id", fichaId)
    .maybeSingle();
  if (error) logger.warn({ err: error }, "[valores_projeto.brutoDeProjetoDaFicha]");
  return brutoDeProjeto(feCode, (data as { projeto_dosagem_id: string | null } | null)?.projeto_dosagem_id);
}

type Traco = Readonly<Record<string, unknown>> | null | undefined;

/** Puro: atributos de projeto da ficha a partir da linha do traço (valor nulo não trava). */
export function valoresDoTraco(feCode: string, traco: Traco): Record<string, number> {
  const out: Record<string, number> = {};
  if (!traco) return out;
  for (const [atributo, coluna] of Object.entries(ATRIBUTOS_DE_PROJETO[feCode] ?? {})) {
    const v = traco[coluna];
    if (v === null || v === undefined || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n)) out[atributo] = n;
  }
  return out;
}

/** Lê o traço pela conexão do usuário (RLS). Ficha sem traço ou FE sem mapa não consulta. */
export async function valoresDeProjeto(
  feCode: string,
  dosagemId: string | null | undefined
): Promise<Record<string, number>> {
  if (!dosagemId || !ATRIBUTOS_DE_PROJETO[feCode]) return {};
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from((await ehSoLaboratorio()) ? "vw_laboratorio_projeto_dosagem" : "projeto_dosagem")
    .select("temperatura_alvo")
    .eq("id", dosagemId)
    .maybeSingle();
  // DECISÃO-53 d: erro de leitura não vira "traço sem valor" em silêncio.
  if (error) logger.warn({ err: error }, "[valores_projeto.valoresDeProjeto]");
  return valoresDoTraco(feCode, data as Traco);
}

/** Igual a `valoresDeProjeto`, partindo do id da ficha (action de salvar). */
export async function valoresDeProjetoDaFicha(
  fichaId: string,
  feCode: string
): Promise<Record<string, number>> {
  if (!ATRIBUTOS_DE_PROJETO[feCode]) return {};
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select("projeto_dosagem_id")
    .eq("id", fichaId)
    .maybeSingle();
  if (error) logger.warn({ err: error }, "[valores_projeto.valoresDeProjetoDaFicha]");
  return valoresDeProjeto(feCode, (data as { projeto_dosagem_id: string | null } | null)?.projeto_dosagem_id);
}

/** Temperatura de projeto do traço (tela do lote, DECISÃO-52); null se o traço não tem. */
export async function temperaturaAlvoDoTraco(dosagemId: string): Promise<number | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("projeto_dosagem")
    .select("temperatura_alvo")
    .eq("id", dosagemId)
    .maybeSingle();
  if (error) logger.warn({ err: error }, "[valores_projeto.temperaturaAlvoDoTraco]");
  const v = (data as { temperatura_alvo: unknown } | null)?.temperatura_alvo;
  return v === null || v === undefined ? null : Number(v);
}

/**
 * S3b.3 (DECISÃO-57): a FE04 herda densidade seca máxima e umidade ótima de uma
 * FE02 validada da mesma obra, escolhida em `fe02_ref_id`. Nomes dos outputs da FE02.
 */
const FE02_OUT_DENS = "comp_densidade_seca_max";
const FE02_OUT_UMID = "comp_umidade_otima";

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export const FE02_SEM_CODIGO = "FE02 sem código";

function opcaoDe(r: Record<string, unknown>): Fe02Opcao {
  const calc = (r.resultado_calc ?? {}) as Record<string, unknown>;
  return {
    id: r.id as string,
    // DECISÃO-58: nunca o UUID — seletor, grade e laudo mostram o rótulo neutro.
    codigo: (r.codigo_exibicao as string | null) ?? FE02_SEM_CODIGO,
    densSecaMax: num(calc[FE02_OUT_DENS]),
    umidadeOtima: num(calc[FE02_OUT_UMID]),
  };
}

const fe02Completa = (o: Fe02Opcao): boolean => o.densSecaMax !== null && o.umidadeOtima !== null;

/**
 * FE04 + `fe02_ref_id`: lê a FE02 (RLS) e recusa a excluída, de outra obra, de outra FE ou não validada.
 * `invalida` = havia referência e ela não vale mais (DECISÃO-58: o chamador solta a ligação e destrava
 * os valores). Erro de leitura NÃO é invalida: a ligação fica como está.
 */
export async function resolverFe02Ref(
  feCode: string,
  fe02RefId: unknown,
  obraId: string
): Promise<{ valores: Record<string, number>; invalida: boolean; codigo?: string }> {
  if (feCode !== "FE04" || typeof fe02RefId !== "string" || !fe02RefId) {
    return { valores: {}, invalida: false };
  }
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select("id, codigo_exibicao, fe_code, status, obra_id, resultado_calc")
    .eq("id", fe02RefId)
    .is("excluido_em", null)
    .maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[valores_projeto.resolverFe02Ref]");
    return { valores: {}, invalida: false };
  }
  const r = data as Record<string, unknown> | null;
  if (!r || r.fe_code !== "FE02" || r.status !== "validado" || r.obra_id !== obraId) {
    logger.warn({ fe02RefId, obraId }, "[valores_projeto.resolverFe02Ref] FE02 recusada (excluída, outra obra, outra FE ou não validada)");
    return { valores: {}, invalida: true };
  }
  const opcao = opcaoDe(r);
  // Sem os dois outputs a FE02 travaria só metade dos valores: tratada como inválida.
  if (!fe02Completa(opcao)) return { valores: {}, invalida: true };
  return { valores: valoresDaOpcaoFe02(opcao), invalida: false, codigo: opcao.codigo };
}

/** Seletor da FE04: só FE02 validadas da obra da ficha. */
export async function listarFe02Validadas(obraId: string): Promise<Fe02Opcao[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select("id, codigo_exibicao, resultado_calc")
    .eq("obra_id", obraId)
    .eq("fe_code", "FE02")
    .eq("status", "validado")
    .is("excluido_em", null)
    .order("criado_em", { ascending: false });
  if (error) {
    logger.warn({ err: error }, "[valores_projeto.listarFe02Validadas]");
    return [];
  }
  return ((data ?? []) as Record<string, unknown>[]).map(opcaoDe).filter(fe02Completa);
}
