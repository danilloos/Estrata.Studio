import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { FormPanel } from "@/components/ui/FormPanel";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import { AvisoSessaoExpirada } from "../AvisoSessaoExpirada";

/**
 * R6-1: teclado com o aviso aberto por cima de um painel flutuante (Radix FocusScope em `trapped`).
 * O projeto não tem `@testing-library/user-event`, e o jsdom NÃO move o foco com Tab: aqui o Tab é
 * simulado com `keyDown` e o que se prova é o que o NOSSO código faz com ele (foco e `preventDefault`).
 * A ordem real de Tab do navegador só o navegador prova.
 */
const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

function montar() {
  const aoEnviar = vi.fn((e: React.FormEvent) => e.preventDefault());
  render(
    <PodeEscreverProvider podeEscrever>
      <FormPanel title="Nova usina" defaultOpen>
        <form onSubmit={aoEnviar}>
          <input aria-label="Nome" defaultValue="digitado" />
          <button type="submit">Salvar</button>
        </form>
      </FormPanel>
    </PodeEscreverProvider>,
  );
  return { aoEnviar };
}

describe("AvisoSessaoExpirada — teclado", () => {
  it("ao aparecer o foco vai para o botão 'Entrar de novo' (não para a caixa) e o aviso segue como alert", async () => {
    montar();
    screen.getByRole("button", { name: "Salvar" }).focus();
    render(<AvisoSessaoExpirada />);
    await esperar();
    expect(screen.getByRole("link", { name: "Entrar de novo" })).toHaveFocus();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("Tab com o foco no botão de salvar do painel leva ao 'Entrar de novo' e não escapa para outro lugar", async () => {
    montar();
    render(<AvisoSessaoExpirada />);
    await esperar();
    const salvar = screen.getByRole("button", { name: "Salvar" });
    salvar.focus(); // por exemplo, depois de um clique do mouse no painel
    const seguiu = fireEvent.keyDown(salvar, { key: "Tab" });
    await esperar();
    expect(seguiu).toBe(false); // o Tab padrão do navegador foi cancelado
    expect(screen.getByRole("link", { name: "Entrar de novo" })).toHaveFocus();
  });

  it("Shift+Tab também volta ao 'Entrar de novo', a partir do painel e do próprio botão", async () => {
    montar();
    render(<AvisoSessaoExpirada />);
    await esperar();
    const botao = screen.getByRole("link", { name: "Entrar de novo" });
    const campo = screen.getByLabelText("Nome");
    campo.focus();
    expect(fireEvent.keyDown(campo, { key: "Tab", shiftKey: true })).toBe(false);
    await esperar();
    expect(botao).toHaveFocus();
    expect(fireEvent.keyDown(botao, { key: "Tab", shiftKey: true })).toBe(false);
    expect(fireEvent.keyDown(botao, { key: "Tab" })).toBe(false);
    await esperar();
    expect(botao).toHaveFocus();
  });

  it("Enter fora do aviso é cancelado (o formulário de trás não é reenviado); no botão do aviso não", async () => {
    const { aoEnviar } = montar();
    render(<AvisoSessaoExpirada />);
    await esperar();
    const campo = screen.getByLabelText("Nome");
    campo.focus();
    expect(fireEvent.keyDown(campo, { key: "Enter" })).toBe(false);
    expect(aoEnviar).not.toHaveBeenCalled();
    const botao = screen.getByRole("link", { name: "Entrar de novo" });
    expect(fireEvent.keyDown(botao, { key: "Enter" })).toBe(true); // o Enter normal do link segue
  });

  it("Esc fora do aviso não fecha o painel de trás (o digitado não se perde)", async () => {
    montar();
    render(<AvisoSessaoExpirada />);
    await esperar();
    const campo = screen.getByLabelText("Nome");
    campo.focus();
    expect(fireEvent.keyDown(campo, { key: "Escape" })).toBe(false);
    await esperar();
    expect(document.querySelector("[data-form-panel-body]")).not.toBeNull();
    expect(screen.getByLabelText("Nome")).toHaveValue("digitado");
  });

  it("Esc com o foco no próprio botão do aviso também não fecha o painel de trás; Enter segue valendo no botão", async () => {
    montar();
    render(<AvisoSessaoExpirada />);
    await esperar();
    const botao = screen.getByRole("link", { name: "Entrar de novo" });
    expect(botao).toHaveFocus();
    expect(fireEvent.keyDown(botao, { key: "Escape" })).toBe(false);
    await esperar();
    expect(document.querySelector("[data-form-panel-body]")).not.toBeNull();
    expect(screen.getByLabelText("Nome")).toHaveValue("digitado");
    expect(fireEvent.keyDown(botao, { key: "Enter" })).toBe(true);
  });

  it("Espaço no botão ativa o link (um <a> não reage a Espaço sozinho)", async () => {
    render(<AvisoSessaoExpirada />);
    await esperar();
    const botao = screen.getByRole("link", { name: "Entrar de novo" });
    const clique = vi.fn((e: Event) => e.preventDefault());
    botao.addEventListener("click", clique);
    fireEvent.keyDown(botao, { key: " " });
    expect(clique).toHaveBeenCalledTimes(1);
  });

  it("sem o aviso, painel e teclado seguem como sempre (Tab e Enter não são cancelados)", async () => {
    montar();
    const campo = screen.getByLabelText("Nome");
    campo.focus();
    expect(fireEvent.keyDown(campo, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(campo, { key: "Tab" })).toBe(true);
  });

  it("ao sair da tela (aviso desmontado) o teclado volta ao normal", async () => {
    montar();
    const { unmount } = render(<AvisoSessaoExpirada />);
    await esperar();
    unmount();
    const campo = screen.getByLabelText("Nome");
    expect(fireEvent.keyDown(campo, { key: "Tab" })).toBe(true);
  });
});
