import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ENDOSSO_FABRICANTE, FABRICANTE } from "@/lib/brand";

/**
 * T-213 — a marca do fabricante passou de "VDC Engenharia" para `vdc.studio`
 * (brandbook 2026-11-14). Guarda contra resto da assinatura antiga no app.
 */
const RAIZ = join(__dirname, "..", "..");
const PASTAS = ["app", "components", "lib", "public"];
const EXT = /\.(tsx?|css|html|webmanifest|json|mjs)$/;

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (nome === "node_modules" || nome === "__tests__") return [];
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho];
  });
}

describe("marca do fabricante", () => {
  it("nome e endosso seguem a regra da marca (minúsculas, 'by', sem travessão)", () => {
    expect(FABRICANTE).toBe("vdc.studio");
    expect(ENDOSSO_FABRICANTE).toBe("PaviTrack.Studio by vdc.studio");
  });

  it("nenhum arquivo do app cita a assinatura antiga 'VDC Engenharia'", () => {
    const restos = PASTAS.flatMap((p) => arquivos(join(RAIZ, p)))
      .filter((f) => EXT.test(f))
      // T-259 (DECISÃO-99): a razão social "VDC ENGENHARIA E PLANEJAMENTO LTDA" é dado legal dos textos públicos.
      .filter((f) => !relative(RAIZ, f).split("\\").join("/").startsWith("lib/lgpd/textos/"))
      .filter((f) => /VDC Engenharia/i.test(readFileSync(f, "utf-8")))
      .map((f) => relative(RAIZ, f));
    expect(restos).toEqual([]);
  });
});
