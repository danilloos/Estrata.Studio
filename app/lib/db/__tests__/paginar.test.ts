import { describe, it, expect } from "vitest";
import { lerPaginado, PAGINA } from "../paginar";

/** "Data API" falso: devolve no máximo `teto` linhas por requisição e registra as chamadas. */
function servidor(dados: { i: number }[], o: { teto?: number; erroNaPagina?: number; nuncaVazia?: boolean } = {}) {
  const chamadas: { ordem: [string, unknown][]; range?: [number, number] }[] = [];
  const montar = () => {
    const c: { ordem: [string, unknown][]; range?: [number, number] } = { ordem: [] };
    chamadas.push(c);
    const q = {
      order(col: string, opts?: { ascending?: boolean }) {
        c.ordem.push([col, opts]);
        return q;
      },
      range(de: number, ate: number) {
        c.range = [de, ate];
        const n = chamadas.length;
        if (o.erroNaPagina === n) return Promise.resolve({ data: null, error: { message: "boom" } });
        if (o.nuncaVazia) return Promise.resolve({ data: [{ i: 0 }], error: null });
        return Promise.resolve({ data: dados.slice(de, Math.min(ate + 1, de + (o.teto ?? Infinity))), error: null });
      },
    };
    return q;
  };
  return { montar, chamadas };
}

const dados = (n: number) => Array.from({ length: n }, (_, i) => ({ i }));

describe("lerPaginado", () => {
  it("servidor com teto menor que a página: lê até a página VAZIA, avançando pelo que chegou", async () => {
    const s = servidor(dados(10), { teto: 3 });
    const r = await lerPaginado<{ i: number }>(s.montar, ["id"]);
    expect(r).toEqual({ ok: true, rows: dados(10) });
    expect(s.chamadas.map((c) => c.range?.[0])).toEqual([0, 3, 6, 9, 10]);
    expect(s.chamadas[0].range).toEqual([0, PAGINA - 1]);
  });

  it("aplica a ordem total pedida, terminando na chave única; desc só onde pedido", async () => {
    const s = servidor(dados(2));
    await lerPaginado(s.montar, [["data", "desc"], "id"]);
    expect(s.chamadas[0].ordem).toEqual([
      ["data", { ascending: false }],
      ["id", { ascending: true }],
    ]);
  });

  it("servidor que nunca devolve página vazia: erro no teto de páginas, nunca lista parcial", async () => {
    const s = servidor([], { nuncaVazia: true });
    const r = await lerPaginado(s.montar, ["id"], { maxPaginas: 5 });
    expect(r.ok).toBe(false);
    expect(s.chamadas).toHaveLength(5);
  });

  it("erro no meio da leitura: erro, sem as linhas já lidas", async () => {
    const s = servidor(dados(10), { teto: 3, erroNaPagina: 2 });
    const r = await lerPaginado(s.montar, ["id"]);
    expect(r).toEqual({ ok: false, error: { message: "boom" } });
  });

  it("vazio de primeira = lista vazia completa", async () => {
    expect(await lerPaginado(servidor([]).montar, ["id"])).toEqual({ ok: true, rows: [] });
  });
});
