/**
 * Leitura paginada pelo Data API (PostgREST), que devolve no máximo `max_rows` linhas por
 * requisição — e pode devolver MENOS que o `range` pedido. Por isso a leitura só termina numa
 * página VAZIA e avança pelas linhas que de fato chegaram; uma página curta não indica o fim.
 *
 * Contrato (T-193, Ruling R24): a ordem é total e termina numa chave única (senão o servidor
 * pode repetir ou pular linhas entre páginas); teto rígido de páginas contra servidor que nunca
 * devolve página vazia; erro em qualquer página ou teto estourado = `{ ok: false }`, nunca uma
 * lista parcial apresentada como completa. Quem chama decide o que mostrar e loga com o contexto.
 */

export const PAGINA = 500;
/** 2000 × 500 = 1 milhão de linhas. */
export const MAX_PAGINAS = 2000;

/** O mínimo do query builder do Data API que a paginação usa. */
export interface ConsultaPaginavel {
  order(coluna: string, opcoes?: { ascending?: boolean }): ConsultaPaginavel;
  range(de: number, ate: number): PromiseLike<{ data: unknown[] | null; error: unknown }>;
}

/** Colunas da ordem (crescente, ou `[coluna, "desc"]`); a ÚLTIMA é a chave única, crescente. */
export type OrdemTotal = readonly [...(string | readonly [string, "desc"])[], string];

export type LeituraPaginada<T> = { ok: true; rows: T[] } | { ok: false; error: unknown };

/** `montar` devolve a consulta já filtrada, sem ordem nem range (é chamado uma vez por página). */
export async function lerPaginado<T>(
  montar: () => ConsultaPaginavel,
  ordem: OrdemTotal,
  opcoes: { maxPaginas?: number } = {}
): Promise<LeituraPaginada<T>> {
  const maxPaginas = opcoes.maxPaginas ?? MAX_PAGINAS;
  const rows: T[] = [];
  for (let pagina = 0; pagina < maxPaginas; pagina++) {
    let q = montar();
    for (const o of ordem) q = typeof o === "string" ? q.order(o, { ascending: true }) : q.order(o[0], { ascending: false });
    const { data, error } = await q.range(rows.length, rows.length + PAGINA - 1);
    if (error || !data) return { ok: false, error: error ?? new Error("leitura paginada sem dados") };
    if (data.length === 0) return { ok: true, rows };
    rows.push(...(data as T[]));
  }
  return { ok: false, error: new Error(`sem página vazia no teto de ${maxPaginas} páginas`) };
}
