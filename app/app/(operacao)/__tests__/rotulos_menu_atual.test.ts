/**
 * Etiquetas das telas usam o nome de grupo do menu atual (lib/nav.ts), nunca
 * um nome do menu antigo ("Database", "Cadeia produtiva", "Gestão").
 * Teste de texto-fonte: as páginas são server components assíncronos.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NAV_GROUP_LABEL, NAV_ITEMS } from "@/lib/nav";

const BASE = resolve(__dirname, "..");

function grupoDe(href: string): string {
  const item = NAV_ITEMS.find((i) => i.href === href);
  if (!item) throw new Error(`sem item de menu para ${href}`);
  return NAV_GROUP_LABEL[item.group];
}

const ETIQUETAS: Array<[string, string]> = [
  ["sondagens/page.tsx", "/sondagens"],
  // T-281: a página do furo mudou para o grupo de rotas que não exige obra ativa.
  ["../(concessao)/sondagens/[id]/page.tsx", "/sondagens"],
  ["sondagens/importar/page.tsx", "/sondagens"],
  ["sondagens/perfil/page.tsx", "/sondagens"],
  ["../(concessao)/cadastro/page.tsx", "/cadastro"],
  ["../(concessao)/cadastro/perfil/page.tsx", "/cadastro/perfil"],
  ["jazidas/page.tsx", "/jazidas"],
  ["jazidas/[id]/page.tsx", "/jazidas"],
  ["nc/page.tsx", "/nc"],
];

describe("etiquetas de tela seguem o grupo do menu atual", () => {
  it.each(ETIQUETAS)("%s mostra o grupo do menu", (arquivo, href) => {
    const src = readFileSync(resolve(BASE, arquivo), "utf8");
    expect(src).toContain(`<div className="pill-category inline-block">${grupoDe(href)}</div>`);
    expect(src).not.toMatch(/>(Database|Cadeia produtiva|Gestão)</);
  });

  it("mapas: título de seção é \"Obra ativa\"", () => {
    const src = readFileSync(resolve(BASE, "mapas/page.tsx"), "utf8");
    expect(src).toMatch(/>\s*Obra ativa\s*<\/h2>/);
    expect(src).not.toContain("Acompanhar — obra ativa");
    expect(src).not.toContain("Gestão — obra ativa");
  });
});
