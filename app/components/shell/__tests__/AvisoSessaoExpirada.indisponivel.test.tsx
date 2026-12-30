import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { COOKIE_LOGIN_INDISPONIVEL, MSG_SERVICO_INDISPONIVEL } from "@/lib/neon/login-indisponivel";
import { FormPanel } from "@/components/ui/FormPanel";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import { AvisoSessaoExpirada } from "../AvisoSessaoExpirada";

/**
 * Queda do serviço de login: a Server Action recebe o 503 e lança o mesmo erro genérico da sessão expirada. O servidor
 * deixa um cookie curto; o aviso lê o cookie e mostra a mensagem certa. Sem o cookie (ou com ele velho), é sessão expirada.
 */
const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

function limparCookie() {
  document.cookie = `${COOKIE_LOGIN_INDISPONIVEL}=; Max-Age=0; Path=/`;
}

describe("AvisoSessaoExpirada — serviço de login indisponível", () => {
  beforeEach(limparCookie);
  afterEach(() => {
    limparCookie();
    vi.useRealTimers();
  });

  it("com o aviso do servidor: mostra a mensagem de indisponibilidade e NÃO diz que a sessão expirou", () => {
    document.cookie = `${COOKIE_LOGIN_INDISPONIVEL}=${Date.now()}; Path=/`;
    render(<AvisoSessaoExpirada />);
    const aviso = screen.getByRole("alert");
    expect(aviso).toHaveTextContent(MSG_SERVICO_INDISPONIVEL);
    expect(aviso).not.toHaveTextContent("Sua sessão expirou");
    expect(screen.queryByRole("link", { name: "Entrar de novo" })).not.toBeInTheDocument();
  });

  it("a mensagem é a combinada com o dono", () => {
    expect(MSG_SERVICO_INDISPONIVEL).toBe("Serviço indisponível por instantes. Seus dados não foram enviados; tente de novo.");
  });

  it("aviso do servidor velho (mais de 30 s): volta a ser sessão expirada", () => {
    document.cookie = `${COOKIE_LOGIN_INDISPONIVEL}=${Date.now() - 31_000}; Path=/`;
    render(<AvisoSessaoExpirada />);
    expect(screen.getByRole("alert")).toHaveTextContent("Sua sessão expirou");
  });

  it("'Tentar de novo' fecha o aviso quando a tela o controla (o digitado fica onde está)", () => {
    document.cookie = `${COOKIE_LOGIN_INDISPONIVEL}=${Date.now()}; Path=/`;
    const aoFechar = vi.fn();
    render(<AvisoSessaoExpirada aoFechar={aoFechar} />);
    const botao = screen.getByRole("button", { name: "Tentar de novo" });
    expect(botao).toHaveFocus();
    fireEvent.click(botao);
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("Esc não fecha o painel de trás também neste aviso", async () => {
    document.cookie = `${COOKIE_LOGIN_INDISPONIVEL}=${Date.now()}; Path=/`;
    render(
      <PodeEscreverProvider podeEscrever>
        <FormPanel title="Nova usina" defaultOpen>
          <input aria-label="Nome" defaultValue="digitado" />
        </FormPanel>
      </PodeEscreverProvider>,
    );
    render(<AvisoSessaoExpirada aoFechar={() => {}} />);
    await esperar();
    const botao = screen.getByRole("button", { name: "Tentar de novo" });
    expect(fireEvent.keyDown(botao, { key: "Escape" })).toBe(false);
    await esperar();
    expect(screen.getByLabelText("Nome")).toHaveValue("digitado");
  });
});
