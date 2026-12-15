import { describe, it, expect, vi } from "vitest";
import {
  EVENTO_SESSAO_EXPIRADA,
  avisarSeSessaoExpirada,
  INACTIVITY_TIMEOUT_MS,
  LAST_SEEN_COOKIE_OPTS,
  MSG_SESSAO_EXPIRADA,
  URL_LOGIN_INATIVIDADE,
  ehErroSessaoExpirada,
  sessaoExpiradaPorInatividade,
} from "@/lib/session-timeout";

const AGORA = 1_760_000_000_000;

describe("sessaoExpiradaPorInatividade", () => {
  it("expira quando o carimbo passa de 1h", () => {
    const carimbo = String(AGORA - INACTIVITY_TIMEOUT_MS - 1);
    expect(sessaoExpiradaPorInatividade(carimbo, AGORA)).toBe(true);
  });

  it("não expira exatamente na borda de 1h", () => {
    const carimbo = String(AGORA - INACTIVITY_TIMEOUT_MS);
    expect(sessaoExpiradaPorInatividade(carimbo, AGORA)).toBe(false);
  });

  it("não expira com atividade recente", () => {
    const carimbo = String(AGORA - 59 * 60 * 1000);
    expect(sessaoExpiradaPorInatividade(carimbo, AGORA)).toBe(false);
  });

  it("não expira sem carimbo (primeiro request após o login)", () => {
    expect(sessaoExpiradaPorInatividade(undefined, AGORA)).toBe(false);
  });

  it("não expira com carimbo ilegível — o request seguinte reescreve", () => {
    expect(sessaoExpiradaPorInatividade("abacaxi", AGORA)).toBe(false);
    expect(sessaoExpiradaPorInatividade("", AGORA)).toBe(false);
    expect(sessaoExpiradaPorInatividade("-1", AGORA)).toBe(false);
  });

  it("não expira com carimbo no futuro (relógio divergente)", () => {
    expect(sessaoExpiradaPorInatividade(String(AGORA + 60_000), AGORA)).toBe(false);
  });

  it("aceita janela customizada", () => {
    const carimbo = String(AGORA - 5_000);
    expect(sessaoExpiradaPorInatividade(carimbo, AGORA, 1_000)).toBe(true);
    expect(sessaoExpiradaPorInatividade(carimbo, AGORA, 10_000)).toBe(false);
  });
});

describe("ehErroSessaoExpirada (P-03)", () => {
  it("reconhece o erro genérico do Next quando a action recebe o HTML do login", () => {
    expect(
      ehErroSessaoExpirada(new Error("An unexpected response was received from the server."))
    ).toBe(true);
  });

  it("não confunde outros erros", () => {
    expect(ehErroSessaoExpirada(new Error("Network failed"))).toBe(false);
    expect(ehErroSessaoExpirada("texto")).toBe(false);
    expect(ehErroSessaoExpirada(null)).toBe(false);
  });

  it("aponta para o login com o motivo de inatividade", () => {
    expect(URL_LOGIN_INATIVIDADE).toBe("/login?motivo=inatividade");
    expect(MSG_SESSAO_EXPIRADA).toMatch(/sessão expirou/i);
  });
});

describe("LAST_SEEN_COOKIE_OPTS", () => {
  it("é httpOnly — JS da página não forja carimbo", () => {
    expect(LAST_SEEN_COOKIE_OPTS.httpOnly).toBe(true);
    expect(LAST_SEEN_COOKIE_OPTS.sameSite).toBe("lax");
  });

  it("sobrevive à janela de inatividade — senão o carimbo velho sumiria do request e viraria 'primeiro acesso'", () => {
    expect(LAST_SEEN_COOKIE_OPTS.maxAge * 1000).toBeGreaterThan(INACTIVITY_TIMEOUT_MS);
  });
});

describe("avisarSeSessaoExpirada (F8: formulário que trata o erro repassa o de sessão ao aviso)", () => {
  it("erro de sessão: dispara o evento do aviso e devolve true", () => {
    const ouvinte = vi.fn();
    window.addEventListener(EVENTO_SESSAO_EXPIRADA, ouvinte);
    expect(avisarSeSessaoExpirada(new Error("An unexpected response was received from the server."))).toBe(true);
    expect(ouvinte).toHaveBeenCalledTimes(1);
    window.removeEventListener(EVENTO_SESSAO_EXPIRADA, ouvinte);
  });

  it("outro erro: não dispara nada e devolve false", () => {
    const ouvinte = vi.fn();
    window.addEventListener(EVENTO_SESSAO_EXPIRADA, ouvinte);
    expect(avisarSeSessaoExpirada(new Error("Network failed"))).toBe(false);
    expect(ouvinte).not.toHaveBeenCalled();
    window.removeEventListener(EVENTO_SESSAO_EXPIRADA, ouvinte);
  });
});
