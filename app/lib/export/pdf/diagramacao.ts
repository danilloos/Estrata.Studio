/**
 * Contas de diagramação dos documentos em PDF, sem react-pdf: quais campos dividem a mesma linha e a largura de cada coluna.
 */
export interface CampoImpresso {
  readonly chave: string;
  readonly rotulo: string;
  readonly valor: string;
}

/** Cabe em meia folha: valor de número, data ou palavra curta. Texto livre ocupa a linha inteira. */
const VALOR_CURTO = 16;
const PAR_CURTO = 46;

const curto = (c: CampoImpresso) => c.valor.length <= VALOR_CURTO || c.rotulo.length + c.valor.length <= PAR_CURTO;

/** Dois campos curtos seguidos dividem a linha; o texto longo fica sozinho. A ordem do catálogo não muda. */
export function linhasDeCampos<T extends CampoImpresso>(campos: readonly T[]): T[][] {
  const linhas: T[][] = [];
  for (const c of campos) {
    const ultima = linhas.at(-1);
    if (ultima?.length === 1 && curto(ultima[0]) && curto(c)) ultima.push(c);
    else linhas.push([c]);
  }
  return linhas;
}

const temTextoLongo = (linha?: readonly CampoImpresso[]) => linha?.length === 1 && !curto(linha[0]);

/** Quais linhas usam a largura toda: o texto longo e o campo curto que ficou sozinho ao lado dele, para os valores alinharem. */
export const linhasInteiras = (linhas: readonly (readonly CampoImpresso[])[]): boolean[] =>
  linhas.map((l, i) => l.length === 1 && [l, linhas[i - 1], linhas[i + 1]].some(temTextoLongo));

/** Colunas que cabem lado a lado na folha deitada; acima de LINHAS_NUMA_FOLHA, a tabela estreita continua ao lado. */
const COLUNAS_NA_FOLHA = 10;
const LINHAS_NUMA_FOLHA = 20;

/** Quantos blocos a tabela ocupa na largura e as linhas de cada faixa da folha (uma linha por bloco, na ordem). */
export function blocosDaTabela<T>(colunas: number, linhas: readonly T[]): { blocos: number; faixas: T[][] } {
  const blocos = Math.max(1, Math.floor(COLUNAS_NA_FOLHA / colunas));
  const porFaixa = linhas.length > LINHAS_NUMA_FOLHA ? blocos : 1;
  const faixas: T[][] = [];
  for (let i = 0; i < linhas.length; i += porFaixa) faixas.push(linhas.slice(i, i + porFaixa));
  return { blocos, faixas };
}

const maiorPalavra = (t: string) => Math.max(0, ...t.split(/\s+/).map((p) => p.length));
/** Texto mais largo que isto quebra em mais linhas em vez de tomar o espaço das outras colunas. */
const TETO_CARACTERES = 26;

/** O título encosta no da coluna vizinha quando um alinha à direita e o outro à esquerda: sobra para o vão. */
const RESPIRO = 2;

/**
 * Peso (`flex`) de cada coluna, em caracteres: nenhuma fica menor que a sua maior palavra, e a coluna de texto longo ganha mais.
 */
export function pesosDasColunas(colunas: readonly string[], linhas: readonly (readonly string[])[]): number[] {
  return colunas.map((titulo, i) => {
    const celulas = linhas.map((l) => l[i] ?? "");
    const palavra = Math.max(maiorPalavra(titulo) + RESPIRO, ...celulas.map(maiorPalavra));
    const texto = Math.max(titulo.length / 3, ...celulas.map((t) => Math.min(t.length, TETO_CARACTERES)));
    return Math.max(4, Math.min(palavra, TETO_CARACTERES), texto);
  });
}
