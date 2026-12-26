/**
 * As telas não repetem o nome do grupo do menu acima do título (DESIGN.md) nem usam nome do menu antigo.
 * Teste de texto-fonte: as páginas são server components assíncronos.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const BASE = resolve(__dirname, "..");

const PAGINAS = [
  "sondagens/page.tsx",
  // T-281: a página do furo mudou para o grupo de rotas que não exige obra ativa.
  "../(concessao)/sondagens/[id]/page.tsx",
  "sondagens/importar/page.tsx",
  "sondagens/perfil/page.tsx",
  "../(concessao)/cadastro/page.tsx",
  "../(concessao)/cadastro/perfil/page.tsx",
  "jazidas/page.tsx",
  "jazidas/[id]/page.tsx",
  "nc/page.tsx",
];

describe("telas sem rótulo de grupo acima do título", () => {
  it.each(PAGINAS)("%s", (arquivo) => {
    const src = readFileSync(resolve(BASE, arquivo), "utf8");
    expect(src).not.toContain("pill-category");
    expect(src).not.toMatch(/>(Database|Cadeia produtiva|Gestão)</);
  });

  it("mapas: título de seção é \"Obra ativa\"", () => {
    const src = readFileSync(resolve(BASE, "mapas/page.tsx"), "utf8");
    expect(src).toMatch(/>\s*Obra ativa\s*<\/h2>/);
    expect(src).not.toContain("Acompanhar — obra ativa");
    expect(src).not.toContain("Gestão — obra ativa");
  });
});
