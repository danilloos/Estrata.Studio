import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { AvisoVersaoNova } from "../AvisoVersaoNova";

const MINHA = "20261216.1000";
const NOVA = "20261216.1130";
const resposta = (versao: string) => new Response(JSON.stringify({ versao }), { status: 200, headers: { "content-type": "application/json" } });
const voltarParaAba = () => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  document.dispatchEvent(new Event("visibilitychange"));
};
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

let fetchOriginal: typeof window.fetch;
let fetchFalso: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  fetchOriginal = window.fetch;
  fetchFalso = vi.fn();
  window.fetch = fetchFalso as unknown as typeof window.fetch;
});
afterEach(() => {
  window.fetch = fetchOriginal;
  vi.useRealTimers();
});

describe("AvisoVersaoNova: tela aberta quando sai versão nova", () => {
  it("sem versão nova: nada na tela", async () => {
    fetchFalso.mockResolvedValue(resposta(MINHA));
    render(<AvisoVersaoNova versaoAtual={MINHA} />);
    await act(async () => voltarParaAba());
    await tick(0);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("ao voltar para a aba com versão nova no servidor: faixa não bloqueante (role=status) com botão Recarregar", async () => {
    fetchFalso.mockResolvedValue(resposta(NOVA));
    const recarregar = vi.fn();
    render(<AvisoVersaoNova versaoAtual={MINHA} aoRecarregar={recarregar} />);
    await act(async () => voltarParaAba());
    await tick(0);
    const faixa = screen.getByRole("status");
    expect(faixa).toHaveTextContent(/versão nova/i);
    expect(recarregar, "Nunca recarregar sozinho: a pessoa pode estar digitando.").not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Recarregar" }));
    expect(recarregar).toHaveBeenCalledTimes(1);
  });

  it("a cada N minutos também confere, sem precisar mexer na aba", async () => {
    fetchFalso.mockResolvedValue(resposta(NOVA));
    render(<AvisoVersaoNova versaoAtual={MINHA} intervaloMs={10 * 60_000} />);
    await tick(9 * 60_000);
    expect(fetchFalso).not.toHaveBeenCalled();
    await tick(61_000);
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("não martela o servidor: vários retornos de foco em sequência fazem uma consulta só", async () => {
    fetchFalso.mockResolvedValue(resposta(MINHA));
    render(<AvisoVersaoNova versaoAtual={MINHA} />);
    for (let i = 0; i < 5; i++) await act(async () => voltarParaAba());
    await tick(0);
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });

  it("sem sinal (a consulta falha): em silêncio, sem faixa e sem erro", async () => {
    fetchFalso.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<AvisoVersaoNova versaoAtual={MINHA} />);
    await act(async () => voltarParaAba());
    await tick(0);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("servidor devolve erro (502 no meio da publicação): em silêncio", async () => {
    fetchFalso.mockResolvedValue(new Response("bad gateway", { status: 502 }));
    render(<AvisoVersaoNova versaoAtual={MINHA} />);
    await act(async () => voltarParaAba());
    await tick(0);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("desenvolvimento local (build 'dev'): nem consulta", async () => {
    render(<AvisoVersaoNova versaoAtual="dev" />);
    await act(async () => voltarParaAba());
    await tick(11 * 60_000);
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("falha de 'ação não encontrada' (tela antiga chamando o servidor novo): a faixa aparece na hora, sem consultar a versão", async () => {
    const acaoNaoEncontrada = () => new Response("", { status: 409, headers: { "x-nextjs-action-not-found": "1" } });
    render(<AvisoVersaoNova versaoAtual={MINHA} />);
    // O componente observa o `fetch` da janela; a chamada de ação do Next passa por aqui.
    fetchFalso.mockResolvedValue(acaoNaoEncontrada());
    await act(async () => { await window.fetch("/descarga", { method: "POST", headers: { "Next-Action": "abc123" } }); });
    expect(screen.getByRole("status")).toHaveTextContent(/versão nova/i);
  });

  it("resposta de outra chamada qualquer não vira faixa", async () => {
    render(<AvisoVersaoNova versaoAtual={MINHA} />);
    fetchFalso.mockResolvedValue(new Response("nao achei", { status: 404 }));
    await act(async () => { await window.fetch("/qualquer"); });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("ao sair da tela, devolve o `fetch` como estava", () => {
    const { unmount } = render(<AvisoVersaoNova versaoAtual={MINHA} />);
    expect(window.fetch).not.toBe(fetchFalso);
    unmount();
    expect(window.fetch).toBe(fetchFalso);
  });
});
