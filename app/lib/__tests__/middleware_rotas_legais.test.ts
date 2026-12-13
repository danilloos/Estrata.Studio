import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** T-259 (DECISÃO-89): /privacidade e /termos abrem sem login. */
describe("middleware — textos legais públicos", () => {
  const src = readFileSync(join(__dirname, "../../middleware.ts"), "utf8");
  const bloco = /const PUBLIC_PATHS = new Set\(\[([\s\S]*?)\]\);/.exec(src)?.[1] ?? "";

  it("T-269: a política de cada cliente (/privacidade/<slug>) abre sem login", () => {
    expect(src).toMatch(/pathname\.startsWith\("\/privacidade\/"\)/);
    expect(src).toMatch(/ehPoliticaPublicaDeCliente\(pathname\);/);
  });

  it("PUBLIC_PATHS inclui /privacidade e /termos, e /aceite continua protegida", () => {
    expect(bloco).toContain('"/privacidade"');
    expect(bloco).toContain('"/termos"');
    expect(bloco).not.toContain('"/aceite"');
  });
});
