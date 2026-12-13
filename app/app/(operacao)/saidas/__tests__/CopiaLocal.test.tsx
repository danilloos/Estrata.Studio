import { describe, it, expect, vi, afterEach } from "vitest";
import { render } from "@testing-library/react";
import { CopiaLocal } from "../CopiaLocal";

/** 5b: a cópia local não pré-carrega a página atual nem a guardada há menos de 10 min. */
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("CopiaLocal", () => {
  it("pede ao SW só as páginas novas e não repete na volta da rede dentro de 10 min", () => {
    const postMessage = vi.fn();
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { controller: { postMessage } } });
    window.history.pushState({}, "", "/saidas?usina=u&lote=a");
    render(<CopiaLocal urls={["/saidas?usina=u&lote=a", "/saidas?usina=u&lote=b"]} />);
    expect(postMessage).toHaveBeenCalledWith({ type: "GUARDAR_PAGINAS", urls: ["/saidas?usina=u&lote=b"] });
    window.dispatchEvent(new Event("online"));
    expect(postMessage).toHaveBeenCalledTimes(1);
  });
});
