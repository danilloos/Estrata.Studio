import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const h = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push, back: h.back }) }));

import { VoltarComHistorico } from "../VoltarComHistorico";

function referrer(valor: string) {
  Object.defineProperty(document, "referrer", { value: valor, configurable: true });
}

beforeEach(() => {
  h.push.mockReset();
  h.back.mockReset();
});

describe("VoltarComHistorico", () => {
  it("veio de outra tela do app: volta pelo histórico", () => {
    referrer(`${window.location.origin}/obras?vista=materiais`);
    render(<VoltarComHistorico fallbackHref="/sondagens" />);
    fireEvent.click(screen.getByRole("button", { name: /Voltar/ }));
    expect(h.back).toHaveBeenCalledTimes(1);
    expect(h.push).not.toHaveBeenCalled();
  });

  it("aberto direto (sem referência): vai ao destino da página", () => {
    referrer("");
    render(<VoltarComHistorico fallbackHref="/obras?vista=materiais&camadas=furos" />);
    fireEvent.click(screen.getByRole("button", { name: /Voltar/ }));
    expect(h.push).toHaveBeenCalledWith("/obras?vista=materiais&camadas=furos");
    expect(h.back).not.toHaveBeenCalled();
  });

  it("veio de outro site: não volta para fora do app", () => {
    referrer("https://exemplo.com/pagina");
    render(<VoltarComHistorico fallbackHref="/sondagens" />);
    fireEvent.click(screen.getByRole("button", { name: /Voltar/ }));
    expect(h.push).toHaveBeenCalledWith("/sondagens");
    expect(h.back).not.toHaveBeenCalled();
  });

  it("o rótulo padrão é Voltar e dá para trocar", () => {
    referrer("");
    render(<VoltarComHistorico fallbackHref="/x" rotulo="Voltar ao mapa" />);
    expect(screen.getByRole("button", { name: /Voltar ao mapa/ })).toBeInTheDocument();
  });
});
