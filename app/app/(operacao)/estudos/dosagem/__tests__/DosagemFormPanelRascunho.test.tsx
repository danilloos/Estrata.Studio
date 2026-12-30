/** Rascunho automático da dosagem (painel REAL). Alvo: "novo" ou o id da dosagem em edição. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { DosagemFormPanel } from "../DosagemFormPanel";
import type { DosagemDetalhe } from "@/lib/projeto_dosagem/schema";
import { definirContextoRascunho } from "@/lib/rascunho/contexto";
import { gravarRascunho, lerRascunho, type ContextoRascunho } from "@/lib/rascunho/armazenamento";

const h = vi.hoisted(() => ({ criar: vi.fn(), atualizar: vi.fn(), push: vi.fn() }));
vi.mock("../actions", () => ({ criarDosagemAction: h.criar, atualizarDosagemAction: h.atualizar }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push, refresh: vi.fn() }) }));

const CTX: ContextoRascunho = { userId: "u-ana", clienteId: "c-1", obraId: "o-1" };
const LIG = "00000000-0000-0000-0000-0000000000a1";
const MAT = "00000000-0000-0000-0000-0000000000b2";
const JAZ = "00000000-0000-0000-0000-0000000000c3";
const LIGANTES = [{ id: LIG, nome: "CAP 50/70" }] as never;
const MATERIAIS = [{ id: MAT, nome: "Brita 1" }] as never;
const ORIGENS = [{ id: JAZ, codigo: "JZ-01", nome_curto: "Jazida Primavera" }] as never;

const EDIT: DosagemDetalhe = {
  id: "dos-1", project_id: "p-1", numero: "DOS-1", tipo_ligante: "CAP 50/70", faixa: "B", teor_ligante_alvo: 5.5, teor_rap_alvo: 0,
  temperatura_alvo: 155, mistura_tipo: "cbuq_tradicional", status: "rascunho", ativo: true, criado_em: "2026-08-30T12:00:00Z",
  aprovado_por: null, aprovado_em: null, justificativa: null, curva: {},
  componentes: [{ id: "c1", classe: "CAP", ligante_id: LIG, material_petreo_id: null, percentual: 5.5, origem_id: null, ordem: 1 }],
};

beforeEach(() => {
  window.localStorage.clear();
  definirContextoRascunho(CTX);
  h.criar.mockReset().mockResolvedValue({ ok: true, id: "dos-new" });
  h.atualizar.mockReset().mockResolvedValue({ ok: true, id: "dos-1" });
  h.push.mockReset();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  definirContextoRascunho(null);
});

const avancar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const painelAberto = () => document.querySelector("[data-form-panel-body]") !== null;
async function abrir(dosagem?: DosagemDetalhe) {
  render(<DosagemFormPanel ligantes={LIGANTES} materiaisPetreos={MATERIAIS} origens={ORIGENS} dosagem={dosagem} />);
  fireEvent.click(screen.getByRole("button", { name: dosagem ? "Editar dosagem" : "+ Nova dosagem" }));
  await avancar(20);
}
const digitar = async (testId: string, valor: string) => {
  fireEvent.change(screen.getByTestId(testId), { target: { value: valor } });
  await avancar(700);
};

const GUARDADO = {
  numero: "DOS-9", tipo_ligante: "CAP 30/45", faixa: "C", temperatura_alvo: 160, mistura_tipo: "wma", ativo: false,
  componentes: [
    { classe: "AGREGADO", material_petreo_id: MAT, percentual: 94.5, origem_id: JAZ },
    { classe: "CAP", ligante_id: LIG, percentual: 5.5 },
  ],
  curva: { "200": "5,5" },
};

describe("DosagemFormPanel — rascunho automático", () => {
  it("guarda o digitado com atraso, no alvo 'novo', e mostra o indicador", async () => {
    await abrir();
    await digitar("dosagem-input-numero", "DOS-7");
    const r = lerRascunho(CTX, "dosagem", null);
    expect(r?.valores).toMatchObject({ numero: "DOS-7" });
    expect(screen.getByTestId("rascunho-indicador")).toHaveTextContent(/Rascunho salvo neste aparelho às \d{2}:\d{2}/);
  });

  it("não guarda campo calculado (teores) nem nada além da lista de campos", async () => {
    await abrir();
    await digitar("dosagem-input-numero", "DOS-7");
    const chaves = Object.keys(lerRascunho(CTX, "dosagem", null)!.valores);
    for (const c of chaves) expect(["numero", "tipo_ligante", "faixa", "temperatura_alvo", "mistura_tipo", "ativo", "componentes", "curva"]).toContain(c);
    expect(JSON.stringify(window.localStorage)).not.toMatch(/teor|foto|arquivo|senha/i);
  });

  it("Esc e 'X' fecham sem apagar; o aviso aparece ao reabrir", async () => {
    await abrir();
    await digitar("dosagem-input-numero", "DOS-7");
    fireEvent.keyDown(document.body, { key: "Escape" });
    await avancar(20);
    expect(painelAberto()).toBe(false);
    expect(lerRascunho(CTX, "dosagem", null)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "+ Nova dosagem" }));
    await avancar(20);
    // o que está na tela já é o rascunho (mesmo componente montado): sem aviso inútil
    expect(screen.queryByTestId("rascunho-aviso")).not.toBeInTheDocument();
    fireEvent.click(document.querySelector("[data-form-panel-close]")!);
    await avancar(20);
    expect(lerRascunho(CTX, "dosagem", null)).not.toBeNull();
  });

  it("clique fora do painel fecha e NÃO apaga o rascunho (controle: faltava para a dosagem)", async () => {
    await abrir();
    await digitar("dosagem-input-numero", "DOS-7");
    await act(async () => void (await new Promise((r) => setImmediate(r)))); // o Radix liga o ouvinte de clique fora num setTimeout(0) real
    await avancar(20);
    const overlay = document.querySelector("[data-form-panel-overlay]")!;
    await act(async () => {
      fireEvent.pointerDown(overlay, { button: 0, pointerType: "mouse" });
      fireEvent.mouseDown(overlay, { button: 0 });
      fireEvent.pointerUp(overlay, { button: 0 });
      fireEvent.mouseUp(overlay, { button: 0 });
      fireEvent.click(overlay, { button: 0 });
    });
    await avancar(20);
    expect(painelAberto()).toBe(false);
    expect(lerRascunho(CTX, "dosagem", null)).not.toBeNull();
  });

  it("com rascunho válido avisa antes de preencher (nada preenche sozinho)", async () => {
    gravarRascunho(CTX, "dosagem", null, GUARDADO, Date.now() - 3600_000);
    await abrir();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(/Você tem um rascunho deste formulário, de \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}/);
    expect((screen.getByTestId("dosagem-input-numero") as HTMLInputElement).value).toBe("");
  });

  it("'Continuar rascunho' preenche mestre, componentes e curva", async () => {
    gravarRascunho(CTX, "dosagem", null, GUARDADO);
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Continuar rascunho" }));
    await avancar(20);
    expect((screen.getByTestId("dosagem-input-numero") as HTMLInputElement).value).toBe("DOS-9");
    expect((screen.getByTestId("dosagem-input-tipo_ligante") as HTMLInputElement).value).toBe("CAP 30/45");
    expect((screen.getByTestId("dosagem-input-mistura_tipo") as HTMLSelectElement).value).toBe("wma");
    expect((screen.getByTestId("dosagem-input-temperatura_alvo") as HTMLInputElement).value).toBe("160");
    expect((screen.getByTestId("dosagem-input-ativo") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByTestId("dosagem-comp-0-material_petreo_id") as HTMLSelectElement).value).toBe(MAT);
    expect((screen.getByTestId("dosagem-comp-1-ligante_id") as HTMLSelectElement).value).toBe(LIG);
    expect((screen.getByTestId("dosagem-comp-1-percentual") as HTMLInputElement).value).toBe("5.5");
    expect((screen.getByTestId("dosagem-curva-200") as HTMLInputElement).value).toBe("5,5");
    expect(screen.queryByTestId("rascunho-aviso")).not.toBeInTheDocument();
  });

  it("ligante, material e jazida que deixaram de existir são ignorados campo a campo, sem quebrar", async () => {
    gravarRascunho(CTX, "dosagem", null, {
      numero: "DOS-9", mistura_tipo: "tipo_removido",
      componentes: [{ classe: "AGREGADO", material_petreo_id: "sumiu", percentual: 10, origem_id: "sumiu" }],
    });
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Continuar rascunho" }));
    await avancar(20);
    expect((screen.getByTestId("dosagem-input-numero") as HTMLInputElement).value).toBe("DOS-9");
    expect((screen.getByTestId("dosagem-input-mistura_tipo") as HTMLSelectElement).value).toBe("");
    expect((screen.getByTestId("dosagem-comp-0-material_petreo_id") as HTMLSelectElement).value).toBe("");
    expect((screen.getByTestId("dosagem-comp-0-percentual") as HTMLInputElement).value).toBe("10");
  });

  it("'Descartar rascunho' apaga e deixa o formulário como estava", async () => {
    gravarRascunho(CTX, "dosagem", null, GUARDADO);
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Descartar rascunho" }));
    await avancar(20);
    expect(lerRascunho(CTX, "dosagem", null)).toBeNull();
    expect((screen.getByTestId("dosagem-input-numero") as HTMLInputElement).value).toBe("");
  });

  it("A1 (navegador r13): 'Descartar rascunho' e esperar o atraso do salvamento NÃO regrava um rascunho vazio", async () => {
    gravarRascunho(CTX, "dosagem", null, { numero: "DOS-7", tipo_ligante: "", faixa: "", mistura_tipo: "" });
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Descartar rascunho" }));
    await avancar(3000);
    expect(lerRascunho(CTX, "dosagem", null)).toBeNull();
    expect(Object.keys(window.localStorage).filter((k) => k.startsWith("estrata.rascunho."))).toEqual([]);
    expect(screen.queryByTestId("rascunho-indicador")).not.toBeInTheDocument();
  });

  it("A1: passos do navegador (digitar, Esc, 'recarregar', reabrir, descartar, esperar): nenhuma chave sobra", async () => {
    const { unmount } = render(<DosagemFormPanel ligantes={LIGANTES} materiaisPetreos={MATERIAIS} origens={ORIGENS} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova dosagem" }));
    await avancar(20);
    await digitar("dosagem-input-numero", "DOS-7");
    fireEvent.keyDown(document.body, { key: "Escape" });
    await avancar(20);
    expect(lerRascunho(CTX, "dosagem", null)).not.toBeNull();
    unmount(); // recarregar a página
    await abrir();
    expect(screen.getByTestId("rascunho-aviso")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Descartar rascunho" }));
    await avancar(3000);
    expect(lerRascunho(CTX, "dosagem", null)).toBeNull();
    expect(Object.keys(window.localStorage).filter((k) => k.startsWith("estrata.rascunho."))).toEqual([]);
  });

  it("A1: abrir e não digitar nada nunca grava; salvar e 'Cancelar' confirmado não deixam rascunho vazio", async () => {
    await abrir();
    await avancar(3000);
    expect(window.localStorage.length).toBe(0);
    await digitar("dosagem-input-numero", "DOS-7");
    expect(lerRascunho(CTX, "dosagem", null)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await avancar(20);
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    await avancar(3000);
    expect(window.localStorage.length).toBe(0);
  });

  it("continuar não pula a validação: rascunho incompleto continua barrado ao salvar", async () => {
    gravarRascunho(CTX, "dosagem", null, { numero: "", tipo_ligante: "CAP" });
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Continuar rascunho" }));
    await avancar(20);
    await act(async () => void fireEvent.click(screen.getByTestId("dosagem-btn-salvar")));
    await avancar(50);
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("salvar com sucesso apaga o rascunho", async () => {
    await abrir();
    await digitar("dosagem-input-numero", "DOS-7");
    await digitar("dosagem-input-tipo_ligante", "CAP 50/70");
    await digitar("dosagem-comp-0-percentual", "100");
    fireEvent.change(screen.getByTestId("dosagem-comp-0-material_petreo_id"), { target: { value: MAT } });
    await avancar(700);
    expect(lerRascunho(CTX, "dosagem", null)).not.toBeNull();
    await act(async () => void fireEvent.click(screen.getByTestId("dosagem-btn-salvar")));
    await avancar(2000);
    expect(h.criar).toHaveBeenCalledTimes(1);
    expect(lerRascunho(CTX, "dosagem", null)).toBeNull();
  });

  it("recusa do servidor mantém o rascunho", async () => {
    h.criar.mockResolvedValue({ ok: false, error: "Número repetido." });
    await abrir();
    await digitar("dosagem-input-numero", "DOS-7");
    await digitar("dosagem-input-tipo_ligante", "CAP 50/70");
    await digitar("dosagem-comp-0-percentual", "100");
    fireEvent.change(screen.getByTestId("dosagem-comp-0-material_petreo_id"), { target: { value: MAT } });
    await avancar(700);
    await act(async () => void fireEvent.click(screen.getByTestId("dosagem-btn-salvar")));
    await avancar(2000);
    expect(h.criar).toHaveBeenCalledTimes(1);
    expect(lerRascunho(CTX, "dosagem", null)).not.toBeNull();
  });

  it("edição usa o alvo da dosagem: rascunho de 'novo' não aparece na edição, nem o contrário", async () => {
    gravarRascunho(CTX, "dosagem", null, GUARDADO);
    await abrir(EDIT);
    expect(screen.queryByTestId("rascunho-aviso")).not.toBeInTheDocument();
    await digitar("dosagem-input-numero", "DOS-1-ED");
    expect(lerRascunho(CTX, "dosagem", "dos-1")?.valores).toMatchObject({ numero: "DOS-1-ED" });
    expect(lerRascunho(CTX, "dosagem", null)?.valores).toMatchObject({ numero: "DOS-9" }); // intacto
  });

  it("edição: o rascunho da própria dosagem avisa e continua", async () => {
    gravarRascunho(CTX, "dosagem", "dos-1", { numero: "DOS-1-ED" });
    await abrir(EDIT);
    fireEvent.click(screen.getByRole("button", { name: "Continuar rascunho" }));
    await avancar(20);
    expect((screen.getByTestId("dosagem-input-numero") as HTMLInputElement).value).toBe("DOS-1-ED");
    // o resto do formulário continua o da dosagem
    expect((screen.getByTestId("dosagem-input-tipo_ligante") as HTMLInputElement).value).toBe("CAP 50/70");
  });

  it("dosagem aprovada ou obsoleta (só leitura) não oferece rascunho", async () => {
    gravarRascunho(CTX, "dosagem", "dos-1", { numero: "DOS-1-ED" });
    await abrir({ ...EDIT, status: "aprovado" });
    expect(screen.queryByTestId("rascunho-aviso")).not.toBeInTheDocument();
    await digitar("dosagem-input-numero", "OUTRO");
    expect(lerRascunho(CTX, "dosagem", "dos-1")?.valores).toMatchObject({ numero: "DOS-1-ED" });
  });

  it("'Cancelar' com algo digitado pergunta; 'Descartar' apaga e fecha", async () => {
    await abrir();
    await digitar("dosagem-input-numero", "DOS-7");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await avancar(20);
    expect(screen.getByText("Descartar o que você digitou?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continuar preenchendo" }));
    await avancar(20);
    expect(painelAberto()).toBe(true);
    expect(lerRascunho(CTX, "dosagem", null)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await avancar(20);
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    await avancar(2000);
    expect(lerRascunho(CTX, "dosagem", null)).toBeNull();
    expect(painelAberto()).toBe(false);
  });

  it("'Cancelar' sem nada digitado fecha sem perguntar", async () => {
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await avancar(20);
    expect(screen.queryByText("Descartar o que você digitou?")).not.toBeInTheDocument();
    expect(painelAberto()).toBe(false);
  });

  it("sem contexto: formulário normal, sem aviso nem rascunho", async () => {
    definirContextoRascunho(null);
    await abrir();
    await digitar("dosagem-input-numero", "DOS-7");
    expect(window.localStorage.length).toBe(0);
  });
});
