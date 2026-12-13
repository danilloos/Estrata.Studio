import { TIPOS_SONDAGEM, type TipoSondagem } from "@/lib/domain/sondagem/nbr6484";
import { lerKm } from "@/lib/domain/malha/numeros";
import { ORIGENS_DADO, type FiltroSondagem, type OrigemDado } from "@/lib/sondagem/schema";

/**
 * Filtros da lista de sondagens (SPECS §Sondagens §7) lidos dos search params
 * `?tipo=&status=&rodovia=&km_de=&km_ate=&data_de=&data_ate=&executora=`.
 * Valor ilegível não filtra, mas vira aviso visível (não some em silêncio).
 */

export type Params = Record<string, string | string[] | undefined>;

export const texto = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

function dataValida(v: string): boolean {
  if (!DATA_ISO.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function lerFiltro(sp: Params): { filtro: FiltroSondagem; avisos: string[] } {
  const avisos: string[] = [];

  const km = (campo: string, rotulo: string) => {
    const bruto = texto(sp[campo]);
    if (!bruto) return undefined;
    const v = lerKm(bruto);
    if (v === null) avisos.push(`${rotulo} “${bruto}” não reconhecido (use 56+300 ou 56,300): filtro ignorado.`);
    return v ?? undefined;
  };
  const data = (campo: string, rotulo: string) => {
    const bruto = texto(sp[campo]);
    if (!bruto) return undefined;
    if (dataValida(bruto)) return bruto;
    avisos.push(`${rotulo} “${bruto}” inválida: filtro ignorado.`);
    return undefined;
  };

  const tipo = texto(sp.tipo);
  const status = texto(sp.status);
  const origem = texto(sp.origem);
  const filtro: FiltroSondagem = {
    tipo: (TIPOS_SONDAGEM as readonly string[]).includes(tipo) ? (tipo as TipoSondagem) : undefined,
    status: status === "rascunho" || status === "conferida" ? status : undefined,
    rodovia: texto(sp.rodovia) || undefined,
    kmDe: km("km_de", "Km de"),
    kmAte: km("km_ate", "Km até"),
    dataDe: data("data_de", "Data de"),
    dataAte: data("data_ate", "Data até"),
    executora: texto(sp.executora) || undefined,
    origemDado: (ORIGENS_DADO as readonly string[]).includes(origem) ? (origem as OrigemDado) : undefined,
  };
  return { filtro, avisos };
}
