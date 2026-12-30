import { describe, it, expect, afterEach } from "vitest";
import { GET } from "../route";

const original = process.env.NEXT_PUBLIC_BUILD_NUMBER;
afterEach(() => {
  if (original === undefined) delete process.env.NEXT_PUBLIC_BUILD_NUMBER;
  else process.env.NEXT_PUBLIC_BUILD_NUMBER = original;
});

describe("GET /api/versao", () => {
  it("devolve o número de build do servidor, sem cache", async () => {
    process.env.NEXT_PUBLIC_BUILD_NUMBER = "20261216.1130";
    const r = await GET();
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ versao: "20261216.1130" });
  });
});
