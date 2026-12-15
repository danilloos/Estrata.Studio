import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { EVENTO_SESSAO_EXPIRADA, INACTIVITY_TIMEOUT_MS } from "@/lib/session-timeout";

const logoutAction = vi.fn();
vi.mock("@/lib/logout", () => ({ logoutAction: (...a: unknown[]) => logoutAction(...a) }));
vi.mock("@/lib/offline/db", () => ({ limparAoExpirarSessao: vi.fn().mockResolvedValue(undefined) }));

const { InactivityWatchdog } = await import("../InactivityWatchdog");

/** O Next lança este erro quando a action recebe o HTML do login no lugar da resposta. */
const ERRO_DO_NEXT = new Error("An unexpected response was received from the server.");

function rejeicaoNaoTratada(reason: unknown) {
  const ev = new Event("unhandledrejection");
  Object.assign(ev, { reason });
  window.dispatchEvent(ev);
}

describe("InactivityWatchdog — aviso de sessão expirada", () => {
  beforeEach(() => {
    logoutAction.mockClear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("não mostra aviso enquanto a sessão está viva", () => {
    render(<InactivityWatchdog />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("ação que falha por falta de sessão (erro não tratado do Next) mostra o aviso", () => {
    render(<InactivityWatchdog />);
    act(() => rejeicaoNaoTratada(ERRO_DO_NEXT));
    expect(screen.getByRole("alert")).toHaveTextContent("Sua sessão expirou");
  });

  it("F8: formulário que tratou o erro de sessão repassa ao aviso pelo evento comum", () => {
    render(<InactivityWatchdog />);
    act(() => {
      window.dispatchEvent(new Event(EVENTO_SESSAO_EXPIRADA));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Sua sessão expirou");
  });

  it("outro erro não tratado NÃO mostra o aviso de sessão", () => {
    render(<InactivityWatchdog />);
    act(() => rejeicaoNaoTratada(new Error("Network failed")));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("SEGURANÇA: ao completar 1 h sem uso o temporizador chama logoutAction (encerra a sessão e sai da tela), com a tela atual para voltar", async () => {
    window.history.pushState({}, "", "/lotes/abc?aba=2");
    render(<InactivityWatchdog />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS + 1000);
    });
    expect(logoutAction).toHaveBeenCalledTimes(1);
    expect(logoutAction).toHaveBeenCalledWith("/lotes/abc?aba=2");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a saída por inatividade NÃO apaga o rascunho do aparelho (a pessoa o encontra ao entrar de novo)", async () => {
    const chave = "pavicycle.rascunho.u-ana.c-1.o-1.nc.novo";
    window.localStorage.setItem(chave, JSON.stringify({ v: 1, salvoEm: Date.now(), valores: { titulo: "a" } }));
    render(<InactivityWatchdog />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS + 1000);
    });
    expect(logoutAction).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(chave)).not.toBeNull();
    window.localStorage.clear();
  });

  it("antes de completar 1 h não chama logoutAction", async () => {
    render(<InactivityWatchdog />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INACTIVITY_TIMEOUT_MS - 5000);
    });
    expect(logoutAction).not.toHaveBeenCalled();
  });
});
