/** Rascunho automático da NC: painel REAL (`FormPanel`), para provar Esc, clique fora e "X". */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NcFormPanel } from "../NcFormPanel";
import { definirContextoRascunho } from "@/lib/rascunho/contexto";
import { gravarRascunho, lerRascunho, type ContextoRascunho } from "@/lib/rascunho/armazenamento";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const CTX: ContextoRascunho = { userId: "u-ana", clienteId: "c-1", obraId: "o-1" };

beforeEach(() => {
  window.localStorage.clear();
  definirContextoRascunho(CTX);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  definirContextoRascunho(null);
});

const avancar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const abrir = async (action = vi.fn()) => {
  render(<NcFormPanel action={action} />);
  fireEvent.click(screen.getByRole("button", { name: "+ Nova NC" }));
  await avancar(20);
  return action;
};
const digitar = async (id: string, valor: string) => {
  fireEvent.input(document.getElementById(id)!, { target: { value: valor } });
  await avancar(700);
};
const painelAberto = () => document.querySelector("[data-form-panel-body]") !== null;

describe("NcFormPanel — rascunho automático", () => {
  it("guarda o digitado com atraso e mostra 'Rascunho salvo neste aparelho às HH:MM'", async () => {
    await abrir();
    expect(screen.queryByTestId("rascunho-indicador")).not.toBeInTheDocument();
    fireEvent.input(document.getElementById("nc-titulo")!, { target: { value: "Trinca na pista" } });
    await avancar(300);
    expect(lerRascunho(CTX, "nc", null)).toBeNull();
    await avancar(500);
    expect(lerRascunho(CTX, "nc", null)?.valores).toMatchObject({ titulo: "Trinca na pista", prioridade: "alta" });
    expect(screen.getByTestId("rascunho-indicador")).toHaveTextContent(/Rascunho salvo neste aparelho às \d{2}:\d{2}/);
  });

  it("formulário aberto e intacto não gera rascunho", async () => {
    await abrir();
    await avancar(3000);
    expect(window.localStorage.length).toBe(0);
  });

  it("Esc fecha o painel e NÃO apaga o rascunho; ao reabrir o aviso aparece", async () => {
    await abrir();
    await digitar("nc-titulo", "Trinca");
    fireEvent.keyDown(document.body, { key: "Escape" });
    await avancar(20);
    expect(painelAberto()).toBe(false);
    expect(lerRascunho(CTX, "nc", null)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "+ Nova NC" }));
    await avancar(20);
    expect(screen.getByTestId("rascunho-aviso")).toBeInTheDocument();
  });

  it("clique fora do painel fecha e NÃO apaga o rascunho", async () => {
    await abrir();
    await digitar("nc-titulo", "Trinca");
    await act(async () => void (await new Promise((r) => setImmediate(r)))); // o Radix liga o ouvinte de clique fora num setTimeout(0) real
    const overlay = document.querySelector("[data-form-panel-overlay]")!;
    // o Radix desta versão fecha por clique fora na sequência pointerdown + click com o botão principal
    await act(async () => {
      fireEvent.pointerDown(overlay, { button: 0, pointerType: "mouse" });
      fireEvent.mouseDown(overlay, { button: 0 });
      fireEvent.pointerUp(overlay, { button: 0 });
      fireEvent.mouseUp(overlay, { button: 0 });
      fireEvent.click(overlay, { button: 0 });
    });
    await avancar(20);
    expect(painelAberto()).toBe(false);
    expect(lerRascunho(CTX, "nc", null)).not.toBeNull();
  });

  it("o 'X' do painel fecha e NÃO apaga o rascunho", async () => {
    await abrir();
    await digitar("nc-titulo", "Trinca");
    fireEvent.click(document.querySelector("[data-form-panel-close]")!);
    await avancar(20);
    expect(painelAberto()).toBe(false);
    expect(lerRascunho(CTX, "nc", null)).not.toBeNull();
  });

  it("com rascunho válido avisa antes de preencher; sem escolha o formulário fica vazio", async () => {
    gravarRascunho(CTX, "nc", null, { titulo: "Guardada", descricao: "d", origem_nc: "inspecao_campo", prioridade: "baixa", prazo: "2026-12-31" }, Date.now() - 3600_000);
    await abrir();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(/Você tem um rascunho deste formulário, de \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}\. Continuar de onde parou\?/);
    expect(screen.getByRole("alertdialog")).toHaveFocus();
    expect((document.getElementById("nc-titulo") as HTMLInputElement).value).toBe("");
  });

  it("'Continuar rascunho' preenche os campos e some o aviso", async () => {
    gravarRascunho(CTX, "nc", null, { titulo: "Guardada", descricao: "desc", referencia: "Of. 12", prioridade: "baixa", prazo: "2026-12-31" });
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Continuar rascunho" }));
    await avancar(20);
    expect(screen.queryByTestId("rascunho-aviso")).not.toBeInTheDocument();
    expect((document.getElementById("nc-titulo") as HTMLInputElement).value).toBe("Guardada");
    expect((document.getElementById("nc-descricao") as HTMLTextAreaElement).value).toBe("desc");
    expect((document.getElementById("nc-referencia") as HTMLInputElement).value).toBe("Of. 12");
    expect((document.getElementById("nc-prioridade") as HTMLSelectElement).value).toBe("baixa");
    expect((document.getElementById("nc-prazo") as HTMLInputElement).value).toBe("2026-12-31");
  });

  it("opção que deixou de existir é ignorada, o resto volta", async () => {
    gravarRascunho(CTX, "nc", null, { titulo: "Guardada", origem_nc: "origem_removida", prioridade: "critica" });
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Continuar rascunho" }));
    await avancar(20);
    expect((document.getElementById("nc-titulo") as HTMLInputElement).value).toBe("Guardada");
    expect((document.getElementById("nc-origem") as HTMLSelectElement).value).toBe("inspecao_campo");
    expect((document.getElementById("nc-prioridade") as HTMLSelectElement).value).toBe("alta");
  });

  it("'Descartar rascunho' e esperar o atraso do salvamento: nenhuma chave nasce (controle da regra geral)", async () => {
    gravarRascunho(CTX, "nc", null, { titulo: "Guardada" });
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Descartar rascunho" }));
    await avancar(3000);
    expect(window.localStorage.length).toBe(0);
  });

  it("'Descartar rascunho' apaga e deixa o formulário vazio", async () => {
    gravarRascunho(CTX, "nc", null, { titulo: "Guardada" });
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Descartar rascunho" }));
    await avancar(20);
    expect(lerRascunho(CTX, "nc", null)).toBeNull();
    expect(screen.queryByTestId("rascunho-aviso")).not.toBeInTheDocument();
    expect((document.getElementById("nc-titulo") as HTMLInputElement).value).toBe("");
  });

  it("continuar não pula a validação: o envio segue indo à action, que valida", async () => {
    gravarRascunho(CTX, "nc", null, { titulo: "" , descricao: "x" });
    const action = vi.fn().mockResolvedValue({ ok: false, error: "Verifique os campos.", fieldErrors: { titulo: "Informe o título." } });
    await abrir(action);
    fireEvent.click(screen.getByRole("button", { name: "Continuar rascunho" }));
    await avancar(20);
    await act(async () => void fireEvent.submit(screen.getByTestId("nc-form")));
    expect(action).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Informe o título.")).toBeInTheDocument();
  });

  it("salvar com sucesso apaga o rascunho e fecha o painel", async () => {
    const action = vi.fn().mockResolvedValue({ ok: true });
    await abrir(action);
    await digitar("nc-titulo", "Trinca");
    expect(lerRascunho(CTX, "nc", null)).not.toBeNull();
    await act(async () => void fireEvent.submit(screen.getByTestId("nc-form")));
    await avancar(2000);
    expect(lerRascunho(CTX, "nc", null)).toBeNull();
    expect(painelAberto()).toBe(false);
  });

  it("recusa do servidor mantém o rascunho", async () => {
    const action = vi.fn().mockResolvedValue({ ok: false, error: "Falhou." });
    await abrir(action);
    await digitar("nc-titulo", "Trinca");
    await act(async () => void fireEvent.submit(screen.getByTestId("nc-form")));
    await avancar(2000);
    expect(lerRascunho(CTX, "nc", null)).not.toBeNull();
  });

  it("'Cancelar' sem nada digitado fecha sem perguntar", async () => {
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await avancar(20);
    expect(screen.queryByText("Descartar o que você digitou?")).not.toBeInTheDocument();
    expect(painelAberto()).toBe(false);
  });

  it("'Cancelar' com algo digitado pergunta; 'Continuar preenchendo' mantém tudo", async () => {
    await abrir();
    await digitar("nc-titulo", "Trinca");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await avancar(20);
    expect(screen.getByText("Descartar o que você digitou?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continuar preenchendo" }));
    await avancar(20);
    expect(painelAberto()).toBe(true);
    expect((document.getElementById("nc-titulo") as HTMLInputElement).value).toBe("Trinca");
    expect(lerRascunho(CTX, "nc", null)).not.toBeNull();
  });

  it("'Cancelar' com algo digitado e 'Descartar' apaga o rascunho e fecha", async () => {
    await abrir();
    await digitar("nc-titulo", "Trinca");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await avancar(20);
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    await avancar(2000);
    expect(lerRascunho(CTX, "nc", null)).toBeNull();
    expect(painelAberto()).toBe(false);
  });

  it("'Cancelar' com rascunho esperando resposta também pergunta antes de apagar", async () => {
    gravarRascunho(CTX, "nc", null, { titulo: "Guardada" });
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await avancar(20);
    expect(screen.getByText("Descartar o que você digitou?")).toBeInTheDocument();
    expect(lerRascunho(CTX, "nc", null)).not.toBeNull();
  });

  it("sem contexto (usuário, cliente ou obra desconhecidos): sem aviso e sem rascunho", async () => {
    definirContextoRascunho(null);
    await abrir();
    await digitar("nc-titulo", "Trinca");
    expect(window.localStorage.length).toBe(0);
    expect(screen.queryByTestId("rascunho-indicador")).not.toBeInTheDocument();
  });

  it("armazenamento cheio: o formulário funciona e não mostra erro nem indicador", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("cota", "QuotaExceededError");
    });
    await abrir();
    await digitar("nc-titulo", "Trinca");
    expect(screen.queryByTestId("rascunho-indicador")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("foto, arquivo e senha nunca vão para o rascunho do formulário", async () => {
    await abrir();
    await digitar("nc-titulo", "Trinca");
    const bruto = JSON.stringify(lerRascunho(CTX, "nc", null));
    expect(bruto).not.toMatch(/foto|arquivo|senha|file|gps/i);
  });
});
