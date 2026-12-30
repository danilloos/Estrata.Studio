/**
 * Leitura da colagem de pontos do greide (cálculo puro): linhas copiadas do Excel, em três colunas, km, cota e
 * comprimento da curva. Separador: tabulação ou ponto e vírgula. Decimal com vírgula ou ponto. A primeira linha é
 * cabeçalho quando nenhuma célula dela é número. Linha vazia é ignorada.
 *
 * Aqui só se confere o que dá para ver sem banco. O banco é a autoridade: `cadastro_greide_gravar` confere de novo e
 * recusa o lote inteiro se uma linha for inválida. Os motivos seguem a mesma redação do banco, para a pessoa ler a
 * mesma frase nos dois casos. A numeração (`linha`) conta só as linhas de dados, a mesma do banco ("linha 2: ...").
 */

import { formatDecimal } from "../format";

export interface LinhaColada {
  /** Posição entre as linhas de dados (a partir de 1); é a numeração que o banco usa. */
  linha: number;
  km: number | null;
  cota: number | null;
  /** Em branco vale zero (sem curva). Nulo só quando a linha tem erro nessa coluna. */
  compCurvaM: number | null;
  /** Motivo do primeiro problema da linha; nulo se a linha está boa. */
  erro: string | null;
}

export interface ResultadoColagem {
  linhas: LinhaColada[];
  /** Quantas linhas têm problema. */
  erros: number;
}

export interface LimitesDoTrecho {
  kmIni: number;
  kmFim: number;
}

/** Número com vírgula ou ponto decimal. Milhar com ponto não é aceito: seria ambíguo (1.234 é mil ou um e meio?). */
const NUMERO = /^[+-]?\d+(?:[.,]\d+)?$/;

function lerNumero(celula: string | undefined): { vazio: boolean; valor: number | null } {
  const t = (celula ?? "").trim();
  if (t === "") return { vazio: true, valor: null };
  if (!NUMERO.test(t)) return { vazio: false, valor: null };
  return { vazio: false, valor: Number(t.replace(",", ".")) };
}

const celulas = (linha: string): string[] => linha.split(linha.includes("\t") ? "\t" : ";");

/** A linha é cabeçalho se tem texto e nenhuma célula é número. */
const ehCabecalho = (linha: string): boolean => {
  const cs = celulas(linha).map((c) => c.trim()).filter((c) => c !== "");
  return cs.length > 0 && cs.every((c) => !NUMERO.test(c));
};

const km3 = (v: number): string => formatDecimal(v, 3);

export function lerColagem(texto: string, limites?: LimitesDoTrecho): ResultadoColagem {
  const brutas = texto.split(/\r?\n/).filter((l) => l.trim() !== "");
  const dados = brutas.length > 0 && ehCabecalho(brutas[0]) ? brutas.slice(1) : brutas;

  const vistos = new Map<number, number>();
  const linhas: LinhaColada[] = dados.map((bruta, i) => {
    const n = i + 1;
    const cs = celulas(bruta);
    const km = lerNumero(cs[0]);
    const cota = lerNumero(cs[1]);
    const comp = lerNumero(cs[2]);

    let erro: string | null = null;
    if (cs.length > 3 && cs.slice(3).some((c) => c.trim() !== "")) {
      erro = "colunas demais (use km, cota e comprimento da curva)";
    } else if (km.vazio) erro = "km ausente";
    else if (km.valor === null) erro = "km não é número";
    else if (limites && (km.valor < Math.min(limites.kmIni, limites.kmFim) || km.valor > Math.max(limites.kmIni, limites.kmFim))) {
      erro = `km fora do trecho (${km3(Math.min(limites.kmIni, limites.kmFim))} a ${km3(Math.max(limites.kmIni, limites.kmFim))})`;
    } else if (vistos.has(km.valor)) erro = `km repetido (já na linha ${vistos.get(km.valor)})`;
    else if (cota.vazio) erro = "cota ausente";
    else if (cota.valor === null) erro = "cota não é número";
    else if (!comp.vazio && comp.valor === null) erro = "comprimento da curva não é número";
    else if (comp.valor !== null && comp.valor < 0) erro = "comprimento da curva negativo";

    if (km.valor !== null && !vistos.has(km.valor)) vistos.set(km.valor, n);
    return {
      linha: n,
      km: km.valor,
      cota: cota.valor,
      compCurvaM: comp.vazio ? 0 : comp.valor,
      erro,
    };
  });

  return { linhas, erros: linhas.filter((l) => l.erro !== null).length };
}
