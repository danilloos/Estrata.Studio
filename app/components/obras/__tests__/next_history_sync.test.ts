import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it, expect } from "vitest";

/**
 * T-281: a escolha por níveis troca de nível com `history.pushState` e lê o nível de `useSearchParams`.
 * Isso só funciona se o Next sincronizar o push nativo com o roteador, como faz com `replaceState`
 * (comentário em `EscolhaObraPainel`). Este teste lê o código do Next instalado e falha se uma
 * atualização tirar esse remendo (aí é preciso trocar por `router.push`).
 */
describe("Next sincroniza pushState nativo com useSearchParams", () => {
  const caminho = createRequire(import.meta.url).resolve("next/dist/client/components/app-router.js");
  const fonte = readFileSync(caminho, "utf8");

  it("pushState e replaceState são remendados do mesmo jeito (ACTION_RESTORE com a nova URL)", () => {
    for (const nome of ["pushState", "replaceState"]) {
      const inicio = fonte.indexOf(`window.history.${nome} = function ${nome}(`);
      expect(inicio, `window.history.${nome} remendado`).toBeGreaterThan(-1);
      const corpo = fonte.slice(inicio, inicio + 700);
      expect(corpo).toContain("applyUrlFromHistoryPushReplace(url)");
    }
    expect(fonte).toContain("ACTION_RESTORE");
  });

  it("o botão Voltar (popstate) leva a URL anterior ao roteador (traverse)", () => {
    // Next 15: o listener chamava `dispatchTraverseAction(window.location.href, ...)` direto.
    // Next 16: o listener chama `handlePopState(event.state)`, que chama `traverse(window.location.href, ...)`.
    const inicio = fonte.indexOf("const onPopState");
    expect(inicio).toBeGreaterThan(-1);
    expect(fonte.slice(inicio, inicio + 300)).toContain("handlePopState(event.state)");
    const funcao = fonte.indexOf("function handlePopState(");
    expect(funcao).toBeGreaterThan(-1);
    expect(fonte.slice(funcao, funcao + 1500)).toMatch(/traverse\)?\(window\.location\.href/);
  });
});
