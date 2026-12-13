import "server-only";

import { brutoDeProjeto, resolverFe02Ref, valoresDeProjeto } from "@/lib/ficha/valores_projeto";
import { getLimitesFichaFlatValues } from "@/lib/limite_aceite/ficha_gates";
import {
  getSpec,
  calcular,
  validar,
  mesclarValoresCalculo,
} from "@/lib/domain/ficha_catalogo/_helpers";

type Inconsistencia = { campo: string; severidade: string; mensagem: string };

export interface CalculoFicha {
  /** Atributos com valor de projeto e FE02 aplicados (a grade grava este; o recálculo não). */
  atributos: Record<string, unknown>;
  /** T-245: resultado bruto com a curva do traço aplicada (a grade grava este; o recálculo não). */
  resultadoBruto: Record<string, unknown>;
  resultadoCalc: Record<string, unknown>;
  inconsistencias: Inconsistencia[];
  limites: Record<string, number>;
  /** DECISÃO-58: FE02 que não vale mais; o chamador solta a ligação. */
  fe02Invalida: boolean;
}

/**
 * Cálculo server-side de uma ficha (T-227 S4.9). Caminho único da grade, do
 * recálculo e da criação/mudança de status. `lim_*` entram por último no merge
 * (um `lim_*` forjado em atributos/bruto nunca vence o limite configurado).
 * `valoresProjeto` = valores do traço, lidos pelo chamador.
 */
export async function calcularFicha(args: {
  feCode: string;
  variante?: string | null;
  obraId: string;
  atributos: Record<string, unknown>;
  resultadoBruto: Record<string, unknown>;
  valoresProjeto: Record<string, number>;
  /** T-245: campos de `resultado_bruto` herdados do traço (curva de projeto); vencem o digitado. */
  brutoProjeto?: Record<string, unknown>;
}): Promise<CalculoFicha> {
  const spec = getSpec(args.feCode, args.variante ?? undefined);
  const limites = await getLimitesFichaFlatValues(args.feCode, args.obraId, args.variante ?? undefined);
  const fe02 = await resolverFe02Ref(args.feCode, args.atributos.fe02_ref_id, args.obraId);
  const atributos = {
    ...args.atributos,
    ...args.valoresProjeto,
    ...fe02.valores,
    ...(fe02.invalida ? { fe02_ref_id: null } : {}),
  };
  const resultadoBruto = { ...args.resultadoBruto, ...(args.brutoProjeto ?? {}) };
  const valores = spec
    ? mesclarValoresCalculo(spec, atributos, resultadoBruto, limites)
    : {};
  return {
    atributos,
    resultadoBruto,
    resultadoCalc: spec ? calcular(spec, valores) : {},
    inconsistencias: spec ? validar(spec, valores) : [],
    limites,
    fe02Invalida: fe02.invalida,
  };
}

/** Os 3 campos de cálculo prontos para gravar (create e mudança de status). */
export async function calcularParaGravar(args: {
  feCode: string;
  variante?: string | null;
  obraId: string;
  projetoDosagemId?: string | null;
  atributos: Record<string, unknown>;
  resultadoBruto: Record<string, unknown>;
}): Promise<{
  resultado_calc: Record<string, unknown>;
  inconsistencias: Inconsistencia[];
  limites_aplicados: Record<string, number>;
}> {
  const c = await calcularFicha({
    feCode: args.feCode,
    variante: args.variante,
    obraId: args.obraId,
    atributos: args.atributos,
    resultadoBruto: args.resultadoBruto,
    valoresProjeto: await valoresDeProjeto(args.feCode, args.projetoDosagemId),
    brutoProjeto: await brutoDeProjeto(args.feCode, args.projetoDosagemId),
  });
  return {
    resultado_calc: c.resultadoCalc,
    inconsistencias: c.inconsistencias,
    limites_aplicados: c.limites,
  };
}
