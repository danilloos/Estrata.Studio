import "@testing-library/jest-dom/vitest";

// Polyfill ResizeObserver para jsdom — Recharts (ResponsiveContainer) exige
// esta API no mount. jsdom não implementa layout, então um stub no-op que
// reporta dimensões fixas basta para os testes de estrutura.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
// Alguns componentes lêem .width/.height do callback — não precisamos acionar.
globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;

// Polyfill matchMedia para jsdom (T-159 fatia 4) — jsdom não implementa a API,
// e componentes de motion a consultam para respeitar `prefers-reduced-motion`.
//
// O stub responde `matches: true`, ou seja: a suíte inteira roda como um
// usuário que pediu movimento reduzido. É deliberado — motion não é
// comportamento testável (um teste que conta quadros é flake), e assim uma
// animação nunca disputa a asserção com o valor que o componente deve exibir.
//
// `typeof window`: arquivos com `@vitest-environment node` (laudo PDF) não têm `window`.
if (typeof window !== "undefined") {
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
