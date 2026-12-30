import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-nonce": "abc123" }),
}));
vi.mock("../../instrumentation-client", () => ({}));
vi.mock("../globals.css", () => ({}));
vi.mock("@/components/ui/TopProgressBar", () => ({ TopProgressBar: () => null }));

import RootLayout from "../layout";
import { AvisoNavegador, CSS_ESCONDER_AVISO, ID_AVISO_NAVEGADOR } from "@/components/ui/AvisoNavegador";

/**
 * Aviso de navegador sem suporte ao CSS do app (Tailwind 4). O jsdom não avalia
 * `@supports`; aqui se confere o que o servidor entrega: o aviso está no layout raiz
 * (toda página, `/login` inclusive), é um `role="alert"`, usa só `style` em atributo e
 * a regra que o esconde cobre os três motores. Verificação real: ver
 * TAILWIND4.ajustes.md (Playwright em Chromium, Firefox e WebKit).
 */
describe("aviso de navegador sem suporte", () => {
  it("o layout raiz inclui o aviso, com o nonce da CSP na regra de esconder", async () => {
    const html = renderToStaticMarkup(await RootLayout({ children: <main>conteudo</main> }));
    expect(html).toContain(`id="${ID_AVISO_NAVEGADOR}"`);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Atualize o navegador para usar o sistema");
    expect(html).toContain("<style");
    expect(html).toContain('nonce="abc123"');
    // o aviso vem antes do conteúdo da página
    expect(html.indexOf(ID_AVISO_NAVEGADOR)).toBeLessThan(html.indexOf("conteudo"));
  });

  it("a ajuda diz as versões mínimas", () => {
    const html = renderToStaticMarkup(<AvisoNavegador />);
    expect(html).toMatch(/111/);
    expect(html).toMatch(/16\.4/);
    expect(html).toMatch(/128/);
  });

  it("nasce visível: nenhum `display` no atributo style, só a regra @supports o esconde", () => {
    const html = renderToStaticMarkup(<AvisoNavegador />);
    const estilo = /id="aviso-navegador"[^>]*style="([^"]*)"/.exec(html)?.[1] ?? "";
    expect(estilo).not.toMatch(/display|var\(|calc\(|oklch|color-mix/);
    expect(CSS_ESCONDER_AVISO).toMatch(/^@supports /);
    expect(CSS_ESCONDER_AVISO).toContain("display:none");
  });

  it("a condição cobre Chrome (color-mix), Safari (lh) e Firefox (cor relativa)", () => {
    expect(CSS_ESCONDER_AVISO).toContain("color-mix(");
    expect(CSS_ESCONDER_AVISO).toContain("1lh");
    expect(CSS_ESCONDER_AVISO).toContain("-moz-orient");
    expect(CSS_ESCONDER_AVISO).toContain("rgb(from red r g b)");
  });

  it("não usa JavaScript", () => {
    const html = renderToStaticMarkup(<AvisoNavegador />);
    expect(html).not.toContain("<script");
  });
});
