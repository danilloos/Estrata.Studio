/**
 * Planilha da malha: export e diff da reimportação (T-169 f4).
 *
 * Spec — SPECS-Pavicycle.studio.md §T-169-Malha §7. Funções puras; o xlsx em
 * si (exceljs) fica em lib/malha/planilha_xlsx.ts, no servidor.
 *
 * Regras da reimportação (decididas com o usuário):
 *   - casa por Rodovia + Km e SÓ ATUALIZA — marco que não existe é erro
 *     (marco novo entra pelo KMZ, que traz a geometria);
 *   - endereços e coordenadas (`COLUNAS_FIXAS`) são somente leitura;
 *   - célula vazia APAGA o valor; coluna ausente não mexe no campo;
 *   - coluna desconhecida vira extra.
 */
import { formatKm } from "@/lib/domain/format";
import { CAMPOS_RECONHECIDOS, campoPorRotulo, type TipoCampo } from "./campos";
import { lerKm, lerNumero, lerSimNao } from "./numeros";

export const COLUNAS_FIXAS = [
  "Rodovia",
  "UF",
  "Km",
  "Latitude",
  "Longitude",
  "Rodovia coincidente",
  "Km coincidente",
] as const;

const SOMENTE_LEITURA = new Set<string>(COLUNAS_FIXAS);

export type ValorCelula = string | number | boolean | null;
type ValorAtributo = string | number | boolean;

export interface MarcoPlanilha {
  rodovia: string;
  uf: string;
  km: number;
  rodovia_coincidente: string | null;
  km_coincidente: number | null;
  lon: number;
  lat: number;
  atributos: Record<string, ValorAtributo>;
  extras: Record<string, string>;
}

export function montarPlanilha(marcos: MarcoPlanilha[]): {
  cabecalho: string[];
  linhas: ValorCelula[][];
} {
  const chavesExtras = [...new Set(marcos.flatMap((m) => Object.keys(m.extras)))].sort((a, b) =>
    a.localeCompare(b, "pt-BR")
  );
  const cabecalho = [...COLUNAS_FIXAS, ...CAMPOS_RECONHECIDOS.map((c) => c.rotulo), ...chavesExtras];

  const linhas = marcos.map((m) => [
    m.rodovia,
    m.uf,
    formatKm(m.km),
    m.lat,
    m.lon,
    m.rodovia_coincidente,
    m.km_coincidente === null ? null : formatKm(m.km_coincidente),
    ...CAMPOS_RECONHECIDOS.map((c) => paraCelula(m.atributos[c.chave])),
    ...chavesExtras.map((k) => m.extras[k] ?? null),
  ]);

  return { cabecalho, linhas };
}

/** Sim/Não volta no vocabulário do KMZ, para a edição no Excel ser natural. */
function paraCelula(v: ValorAtributo | undefined): ValorCelula {
  if (v === undefined) return null;
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  return v;
}

export interface LinhaPlanilha {
  /** Linha no Excel (a 1 é o cabeçalho). */
  linha: number;
  valores: Record<string, ValorCelula>;
}

export interface MarcoExistente {
  id: string;
  rodovia: string;
  km: number;
  atributos: Record<string, ValorAtributo>;
  extras: Record<string, string>;
}

export interface Mudanca {
  campo: string;
  antes: ValorCelula;
  depois: ValorCelula;
}

export interface Alteracao {
  id: string;
  linha: number;
  rodovia: string;
  km: number;
  mudancas: Mudanca[];
  /** Estado final completo (existente + mudanças), pronto para gravar. */
  atributos: Record<string, ValorAtributo>;
  extras: Record<string, string>;
}

export interface ResultadoDiff {
  alteracoes: Alteracao[];
  erros: { linha: number; mensagem: string }[];
  semMudanca: number;
}

const vazia = (v: ValorCelula | undefined) =>
  v === null || v === undefined || (typeof v === "string" && /^\s*(—)?\s*$/.test(v));

export function calcularDiff(
  cabecalho: string[],
  linhas: LinhaPlanilha[],
  existentes: MarcoExistente[]
): ResultadoDiff {
  if (!cabecalho.includes("Rodovia") || !cabecalho.includes("Km")) {
    return {
      alteracoes: [],
      erros: [{ linha: 1, mensagem: "A planilha precisa das colunas Rodovia e Km." }],
      semMudanca: 0,
    };
  }

  const porEndereco = new Map(existentes.map((e) => [`${e.rodovia}|${e.km}`, e]));
  const editaveis = cabecalho.filter((h) => h.trim() !== "" && !SOMENTE_LEITURA.has(h));
  const vistos = new Set<string>();
  const resultado: ResultadoDiff = { alteracoes: [], erros: [], semMudanca: 0 };

  for (const { linha, valores } of linhas) {
    if (Object.values(valores).every(vazia)) continue;

    const erro = (mensagem: string) => resultado.erros.push({ linha, mensagem });
    const rodovia = String(valores.Rodovia ?? "").trim();
    const km = lerKmCelula(valores.Km);
    if (!rodovia || km === null) {
      erro("Rodovia ou Km ilegível.");
      continue;
    }

    const endereco = `${rodovia}|${km}`;
    if (vistos.has(endereco)) {
      erro(`${rodovia} km ${formatKm(km)} repetido na planilha.`);
      continue;
    }
    vistos.add(endereco);

    const existente = porEndereco.get(endereco);
    if (!existente) {
      erro(`${rodovia} km ${formatKm(km)} não existe na malha — marcos novos entram pelo KMZ.`);
      continue;
    }

    const aplicado = aplicarLinha(existente, editaveis, valores);
    if ("erro" in aplicado) {
      erro(aplicado.erro);
      continue;
    }
    if (aplicado.mudancas.length === 0) {
      resultado.semMudanca += 1;
      continue;
    }
    resultado.alteracoes.push({ id: existente.id, linha, rodovia, km, ...aplicado });
  }

  return resultado;
}

function lerKmCelula(v: ValorCelula | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? Math.round(v * 1000) / 1000 : null;
  return typeof v === "string" ? lerKm(v) : null;
}

function aplicarLinha(
  existente: MarcoExistente,
  editaveis: string[],
  valores: Record<string, ValorCelula>
):
  | { mudancas: Mudanca[]; atributos: Record<string, ValorAtributo>; extras: Record<string, string> }
  | { erro: string } {
  const atributos = { ...existente.atributos };
  const extras = { ...existente.extras };
  const mudancas: Mudanca[] = [];

  for (const coluna of editaveis) {
    const bruto = valores[coluna];
    const campo = campoPorRotulo(coluna);

    if (campo) {
      const novo = vazia(bruto) ? null : converter(campo.tipo, bruto as ValorAtributo);
      if (novo === undefined) return { erro: `Valor "${String(bruto)}" ilegível na coluna ${coluna}.` };
      const antes = existente.atributos[campo.chave] ?? null;
      if (antes === novo) continue;
      mudancas.push({ campo: coluna, antes, depois: novo });
      if (novo === null) delete atributos[campo.chave];
      else atributos[campo.chave] = novo;
    } else {
      const novo = vazia(bruto) ? null : String(bruto).trim();
      const antes = existente.extras[coluna] ?? null;
      if (antes === novo) continue;
      mudancas.push({ campo: coluna, antes, depois: novo });
      if (novo === null) delete extras[coluna];
      else extras[coluna] = novo;
    }
  }

  return { mudancas, atributos, extras };
}

/** `undefined` = ilegível para o tipo do campo. */
function converter(tipo: TipoCampo, v: ValorAtributo): ValorAtributo | undefined {
  if (tipo === "numero") {
    if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
    return lerNumero(String(v)) ?? undefined;
  }
  if (tipo === "sim_nao") {
    if (typeof v === "boolean") return v;
    return lerSimNao(String(v)) ?? undefined;
  }
  return String(v).trim();
}
