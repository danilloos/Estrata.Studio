import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { AvisoSessaoExpirada, urlLoginDeVolta } from "../AvisoSessaoExpirada";

describe("urlLoginDeVolta", () => {
  it("leva a tela atual (caminho e busca) como destino depois do login", () => {
    expect(urlLoginDeVolta("/lotes/abc", "?aba=2")).toBe("/login?motivo=inatividade&next=%2Flotes%2Fabc%3Faba%3D2");
  });

  it("só aceita caminho interno do app: endereço externo vira /home", () => {
    expect(urlLoginDeVolta("//evil.example/x", "")).toBe("/login?motivo=inatividade&next=%2Fhome");
    expect(urlLoginDeVolta("https://evil.example", "")).toBe("/login?motivo=inatividade&next=%2Fhome");
    expect(urlLoginDeVolta("/\\evil.example", "")).toBe("/login?motivo=inatividade&next=%2Fhome");
  });
});

describe("AvisoSessaoExpirada", () => {
  afterEach(() => vi.useRealTimers());

  it("anuncia o aviso a leitor de tela e diz que o que foi digitado não foi salvo", () => {
    render(<AvisoSessaoExpirada />);
    const aviso = screen.getByRole("alert");
    expect(aviso).toHaveTextContent("Sua sessão expirou. Entre de novo para continuar.");
    expect(aviso).toHaveTextContent("O que você digitou nesta tela não foi salvo.");
  });

  it("o foco vai para o botão 'Entrar de novo' ao aparecer (mudança de propósito: antes ia para a caixa)", () => {
    render(<AvisoSessaoExpirada />);
    expect(screen.getByRole("link", { name: "Entrar de novo" })).toHaveFocus();
  });

  it("tem o botão 'Entrar de novo', alcançável por teclado, que leva ao login e volta para esta tela", () => {
    window.history.pushState({}, "", "/lotes/abc?aba=2");
    render(<AvisoSessaoExpirada />);
    const botao = screen.getByRole("link", { name: "Entrar de novo" });
    expect(botao).toHaveAttribute("href", "/login?motivo=inatividade&next=%2Flotes%2Fabc%3Faba%3D2");
    expect(botao).not.toHaveAttribute("tabindex", "-1");
  });

  it("usa ícone e palavra de status, sem depender só de cor", () => {
    render(<AvisoSessaoExpirada />);
    expect(screen.getByText("Sessão expirada")).toBeInTheDocument();
    expect(screen.getByTestId("aviso-sessao-icone")).toHaveAttribute("aria-hidden", "true");
  });

  it("não some sozinho com o passar do tempo", () => {
    vi.useFakeTimers();
    render(<AvisoSessaoExpirada />);
    act(() => {
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
