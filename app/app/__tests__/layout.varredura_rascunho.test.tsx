import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-nonce": "abc123" }) }));
vi.mock("../../instrumentation-client", () => ({}));
vi.mock("../globals.css", () => ({}));
vi.mock("@/components/ui/TopProgressBar", () => ({ TopProgressBar: () => null }));
vi.mock("@/components/rascunho/VarreduraRascunho", () => ({ VarreduraRascunho: () => <i data-testid="varredura-rascunho" /> }));

import RootLayout from "../layout";

describe("layout raiz — varredura dos rascunhos vencidos", () => {
  it("monta em toda página (login e /obras inclusive), porque está no layout raiz", async () => {
    const html = renderToStaticMarkup(await RootLayout({ children: <main>conteudo</main> }));
    expect(html).toContain('data-testid="varredura-rascunho"');
  });
});
