import { describe, it, expect, vi, beforeEach } from "vitest";

const postgresMock = vi.hoisted(() => vi.fn(() => ({ end: vi.fn() })));
vi.mock("postgres", () => ({ default: postgresMock }));

import { abrirBancoPostgres, bancoEmNomeDoAdministrador } from "../topografia-banco";

describe("bancoEmNomeDoAdministrador", () => {
  it("conferir devolve `ja_existe` de cada ponto como `jaExiste`", async () => {
    const linhas = [
      { indice: 1, km_conc: "1.05", km_snv: "10.05", trecho_snv: "T1", distancia_m: "2.5", aceito: true, motivo: null, ja_existe: true },
      { indice: 2, km_conc: null, km_snv: null, trecho_snv: null, distancia_m: null, aceito: false, motivo: "sem trecho", ja_existe: false },
    ];
    const tx = Object.assign(async () => linhas, { unsafe: async () => [], json: (x: unknown) => x });
    const sql = { begin: async (f: (t: typeof tx) => Promise<unknown>) => f(tx) };
    const banco = bancoEmNomeDoAdministrador(sql as never, "00000000-0000-0000-0000-000000000001");
    const r = await banco.conferir({ projetoId: "p", eixoId: "e", pontos: [], fuso: 23, hemisferio: "S", limiteM: 30 } as never);
    expect(r.map((l) => l.jaExiste)).toEqual([true, false]);
    expect(r[0]).toMatchObject({ indice: 1, kmSnv: 10.05, aceito: true });
  });
});

describe("abrirBancoPostgres", () => {
  beforeEach(() => postgresMock.mockClear());

  it("pede o próprio limite de tempo da instrução na conexão, sem depender da URL", async () => {
    await abrirBancoPostgres("postgresql://u:senha@db.exemplo.test/estrata_teste", "00000000-0000-0000-0000-000000000001");
    expect(postgresMock).toHaveBeenCalledTimes(1);
    const [url, opcoes] = postgresMock.mock.calls[0] as unknown as [string, { connection?: { statement_timeout?: number }; max?: number }];
    expect(url).toBe("postgresql://u:senha@db.exemplo.test/estrata_teste");
    expect(opcoes.connection?.statement_timeout).toBe(900_000);
    expect(opcoes.max).toBe(1);
  });
});
