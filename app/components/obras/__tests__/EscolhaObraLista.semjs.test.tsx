import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { EscolhaObraLista } from "../EscolhaObraLista";
import type { ObraEscolha } from "@/lib/domain/obra/escolha";

vi.mock("@/lib/obra/entrar_form", () => ({ entrarNaObraDoForm: vi.fn() }));

const obra = (id: string): ObraEscolha => ({
  id, nome: `Obra ${id}`, codigo: null, role: "operador", situacao: "ativo",
  projeto_id: "p1", projeto_nome: "Concessão Exemplo", ponto: null, faixas: [], tipo_rotulo: null, tipo_chave: null,
});

const props = () => ({
  obras: [obra("a")], total: 1, destacada: null, entrando: null, erro: null,
  onDestacar: vi.fn(), onEntrar: vi.fn(), onLimpar: vi.fn(), destino: "/fichas",
});

describe("EscolhaObraLista: Entrar funciona antes de a parte interativa carregar", () => {
  it("o HTML do servidor traz um formulário com a obra e o destino e um botão de envio", () => {
    const html = renderToString(<EscolhaObraLista {...props()} />);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const form = doc.querySelector("form");
    expect(form, "Esperava um <form> em volta do botão Entrar (sem ele, o toque antes da hidratação se perde).").not.toBeNull();
    expect(form!.querySelector('input[type="hidden"][name="obraId"]')?.getAttribute("value")).toBe("a");
    expect(form!.querySelector('input[type="hidden"][name="destino"]')?.getAttribute("value")).toBe("/fichas");
    expect(form!.querySelector('button[type="submit"][aria-label="Entrar na obra Obra a"]')).not.toBeNull();
  });

  it("depois de carregar, o toque segue o caminho da tela (onEntrar uma vez) e não envia o formulário", () => {
    const p = props();
    render(<EscolhaObraLista {...p} />);
    const enviou = vi.fn();
    document.addEventListener("submit", (e) => { if (!e.defaultPrevented) enviou(); });
    fireEvent.click(screen.getByRole("button", { name: "Entrar na obra Obra a" }));
    expect(p.onEntrar).toHaveBeenCalledTimes(1);
    expect(p.onEntrar).toHaveBeenCalledWith("a");
    expect(enviou).not.toHaveBeenCalled();
  });
});
