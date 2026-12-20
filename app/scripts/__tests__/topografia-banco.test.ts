import { describe, it, expect, vi, beforeEach } from "vitest";

const postgresMock = vi.hoisted(() => vi.fn(() => ({ end: vi.fn() })));
vi.mock("postgres", () => ({ default: postgresMock }));

import { abrirBancoPostgres } from "../topografia-banco";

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
