import { z } from "@/lib/zod";
import { lerKm, lerNumero } from "@/lib/domain/malha/numeros";
import type { SelecaoFuros } from "@/lib/sondagem/perfil_queries";
import { texto, type Params } from "../filtro";

/**
 * Parâmetros do perfil longitudinal, todos na URL (link compartilhável):
 * `?rodovia=&km_de=&km_ate=&corredor=` ou `?ids=a,b,c`, mais `exagero=` e `vao=`.
 * Valor inválido volta ao padrão com aviso visível — nunca some em silêncio.
 */

export const PADRAO = { corredorM: 50, exagero: 10, vaoMaxM: 500 } as const;

const FAIXAS = {
  corredor: { min: 0, max: 500, padrao: PADRAO.corredorM, rotulo: "Corredor", unid: " m" },
  exagero: { min: 1, max: 50, padrao: PADRAO.exagero, rotulo: "Exagero vertical", unid: "×" },
  vao: { min: 50, max: 5000, padrao: PADRAO.vaoMaxM, rotulo: "Vão máximo", unid: " m" },
} as const;

const UUID = z.string().guid();

export interface ParametrosPerfil {
  sel: SelecaoFuros | null;
  corredorM: number;
  exagero: number;
  vaoMaxM: number;
  avisos: string[];
}

export function lerParametrosPerfil(sp: Params): ParametrosPerfil {
  const avisos: string[] = [];
  const faixa = (campo: keyof typeof FAIXAS): number => {
    const f = FAIXAS[campo];
    const bruto = texto(sp[campo]);
    if (!bruto) return f.padrao;
    const r = z.number().min(f.min).max(f.max).safeParse(lerNumero(bruto));
    if (r.success) return r.data;
    avisos.push(`${f.rotulo} “${bruto}” fora da faixa (${f.min} a ${f.max}${f.unid}): usado ${f.padrao}${f.unid}.`);
    return f.padrao;
  };
  const corredorM = faixa("corredor");
  const exagero = faixa("exagero");
  const vaoMaxM = faixa("vao");

  const idsBrutos = texto(sp.ids).split(",").map((s) => s.trim()).filter(Boolean);
  if (idsBrutos.length) {
    const validos = idsBrutos.filter((id) => UUID.safeParse(id).success);
    const invalidos = idsBrutos.length - validos.length;
    if (invalidos) avisos.push(`${invalidos} identificador${invalidos === 1 ? "" : "es"} de furo inválido${invalidos === 1 ? "" : "s"} no link: ignorado${invalidos === 1 ? "" : "s"}.`);
    return { sel: { ids: Array.from(new Set(validos)) }, corredorM, exagero, vaoMaxM, avisos };
  }

  const rodovia = texto(sp.rodovia);
  const deBruto = texto(sp.km_de);
  const ateBruto = texto(sp.km_ate);
  const kmDe = deBruto ? lerKm(deBruto) : null;
  const kmAte = ateBruto ? lerKm(ateBruto) : null;
  if (rodovia && kmDe !== null && kmAte !== null) {
    return {
      sel: { rodovia, kmDe: Math.min(kmDe, kmAte), kmAte: Math.max(kmDe, kmAte), corredorM },
      corredorM, exagero, vaoMaxM, avisos,
    };
  }
  if (rodovia || deBruto || ateBruto) {
    avisos.push("Para o perfil de um trecho informe rodovia, km inicial e km final (ex.: 50+000 e 60+000).");
  }
  return { sel: null, corredorM, exagero, vaoMaxM, avisos };
}

export type ParamsUrlPerfil = {
  exagero?: number;
  vao?: number;
} & ({ ids: string[] } | { rodovia: string; km_de: string; km_ate: string; corredor?: number });

/** Link compartilhável; mesma grafia dos parâmetros lidos acima. */
export function urlPerfil(p: ParamsUrlPerfil): string {
  const q = new URLSearchParams();
  if ("ids" in p) q.set("ids", p.ids.join(","));
  else {
    q.set("rodovia", p.rodovia);
    q.set("km_de", p.km_de);
    q.set("km_ate", p.km_ate);
    if (p.corredor !== undefined) q.set("corredor", String(p.corredor));
  }
  if (p.exagero !== undefined) q.set("exagero", String(p.exagero));
  if (p.vao !== undefined) q.set("vao", String(p.vao));
  return `/sondagens/perfil?${q}`;
}
