import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { EscolhaObraLista } from "../EscolhaObraLista";
import type { ObraEscolha } from "@/lib/domain/obra/escolha";

/** Contrato de movimento da T-216 (SPECS §Home-Obras §16.4): só transform/opacidade, tokens do DS, desligado em movimento reduzido. */

const OBRA: ObraEscolha = {
  id: "a", nome: "Obra A", codigo: null, role: "gestor", situacao: "ativo", projeto_id: "p1", projeto_nome: "C",
  ponto: null, faixas: [], tipo_rotulo: null, tipo_chave: null,
};

function lista(extra: Partial<Parameters<typeof EscolhaObraLista>[0]> = {}) {
  return render(
    <EscolhaObraLista obras={[OBRA]} total={1} destacada={null} onDestacar={vi.fn()} onEntrar={vi.fn()}
      entrando={null} erro={null} onLimpar={vi.fn()} {...extra} />,
  );
}

describe("movimento T-216", () => {
  it("Entrar é o botão preenchido do DS, com seta que herda a cor do texto do botão e avança no hover", () => {
    lista();
    const botao = screen.getByRole("button", { name: "Entrar na obra Obra A" });
    expect(botao.className).toMatch(/\bbtn-fill\b/);
    expect(botao.className).toMatch(/min-h-\[44px\]/);
    expect(botao).toHaveTextContent("Entrar");
    const seta = botao.querySelector('[data-icone-ui="seta"]')!;
    const c = seta.getAttribute("class")!;
    expect(c).not.toMatch(/\btext-/); // herda a cor do botão (currentColor)
    expect(c).toMatch(/transition-transform/);
    expect(c).toMatch(/group-hover\/entrar:translate-x-0\.5/);
    expect(c).toMatch(/motion-reduce:transition-none/);
  });

  it("ao entrar, o botão avisa que está ocupado e troca a seta pelo indicador de carga", () => {
    lista({ entrando: "a" });
    const botao = screen.getByRole("button", { name: "Entrar na obra Obra A" });
    expect(botao).toBeDisabled();
    expect(botao).toHaveAttribute("aria-busy", "true");
    expect(botao).toHaveTextContent("Entrar");
    expect(botao.querySelector('[data-icone-ui="seta"]')).toBeNull();
    const carga = botao.querySelector('[data-icone-ui="carregando"]')!;
    expect(carga.getAttribute("class")).toMatch(/animate-spin/);
    expect(carga.getAttribute("class")).not.toMatch(/\btext-/); // herda a cor do botão
    expect(carga.getAttribute("class")).toMatch(/motion-reduce:animate-none/);
  });

  it("cartão destacado ganha barra lateral que cresce só com transform", () => {
    lista({ destacada: "a" });
    const item = document.querySelector('[data-obra-item="a"]')!;
    expect(item).toHaveAttribute("data-destacada", "true");
    expect(item.className).toMatch(/before:scale-y-0/);
    expect(item.className).toMatch(/data-\[destacada=true\]:before:scale-y-100/);
    expect(item.className).toMatch(/before:transition-transform/);
    expect(item.className).toMatch(/motion-reduce:before:transition-none/);
  });

  it("Limpar filtros (lista vazia) tem ícone e resposta ao toque", () => {
    lista({ obras: [] });
    const botao = screen.getByRole("button", { name: "Limpar filtros" });
    expect(botao.querySelector('[data-icone-ui="limpar"]')).not.toBeNull();
    expect(botao.className).toMatch(/active:scale-\[0\.97\]/);
    expect(botao.className).toMatch(/motion-reduce:transition-none/);
  });
});
