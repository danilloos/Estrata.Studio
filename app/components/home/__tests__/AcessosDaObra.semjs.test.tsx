import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { renderToString } from "react-dom/server";

const h = vi.hoisted(() => ({ acao: vi.fn() }));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: (...a: unknown[]) => h.acao(...a) }));
vi.mock("@/lib/obra/entrar_form", () => ({ entrarNaObraDoForm: vi.fn() }));

import { AcessosDaObra, AvisoAcesso } from "../AcessosDaObra";

const acessos = [{ id: "a2", nome: "Acesso Sul", km: null }];
const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");

describe("Troca de obra pela home funciona antes de a parte interativa carregar", () => {
  it("'Abrir' (acesso) vem do servidor como formulário com a obra e o destino /home", () => {
    const form = doc(renderToString(<AcessosDaObra acessos={acessos} />)).querySelector("form");
    expect(form, "Esperava <form> em volta do botão Abrir.").not.toBeNull();
    expect(form!.querySelector('input[name="obraId"]')?.getAttribute("value")).toBe("a2");
    expect(form!.querySelector('input[name="destino"]')?.getAttribute("value")).toBe("/home");
    expect(form!.querySelector('button[type="submit"]')).not.toBeNull();
  });

  it("'Voltar para a obra principal' também é formulário", () => {
    const form = doc(renderToString(<AvisoAcesso principal={{ id: "p1", nome: "Obra Mãe" }} />)).querySelector("form");
    expect(form!.querySelector('input[name="obraId"]')?.getAttribute("value")).toBe("p1");
  });

  it("depois de carregar, o toque segue o caminho da tela (uma troca) e cancela o envio do formulário", () => {
    render(<AcessosDaObra acessos={acessos} />);
    const enviou = vi.fn();
    document.addEventListener("submit", (e) => { if (!e.defaultPrevented) enviou(); });
    fireEvent.click(screen.getByRole("button", { name: "Abrir Acesso Sul" }));
    expect(h.acao).toHaveBeenCalledTimes(1);
    expect(enviou).not.toHaveBeenCalled();
  });
});
