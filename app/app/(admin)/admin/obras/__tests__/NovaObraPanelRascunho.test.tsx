/** Rascunho automático do cadastro de obra (admin): digita, remonta, vê o aviso, continua, descarta, envia. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NovaObraPanel } from "../NovaObraPanel";
import { definirContextoRascunho } from "@/lib/rascunho/contexto";
import { lerRascunho, type ContextoRascunho } from "@/lib/rascunho/armazenamento";

const h = vi.hoisted(() => ({ criar: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/admin/obra/actions", () => ({ criarObraAction: h.criar }));

const CTX: ContextoRascunho = { userId: "u-ana", clienteId: "c-1", obraId: "admin" };
const PROJETOS = [{ id: "p-1", nome: "Concessão A" }];

beforeEach(() => {
  window.localStorage.clear();
  h.criar.mockReset();
  definirContextoRascunho(CTX);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  definirContextoRascunho(null);
});

const avancar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const abrir = async () => {
  const r = render(<NovaObraPanel projetos={PROJETOS} lotes={[]} />);
  fireEvent.click(screen.getByRole("button", { name: "+ Nova obra" }));
  await avancar(20);
  return r;
};
const nome = () => screen.getByLabelText("Nome") as HTMLInputElement;
const digitarNome = async (v: string) => {
  fireEvent.change(nome(), { target: { value: v } });
  await avancar(700);
};

describe("NovaObraPanel — rascunho automático", () => {
  it("digita, guarda com atraso, remonta e mostra o aviso sem preencher nada antes da escolha", async () => {
    const r = await abrir();
    await digitarNome("Obra da BR-999");
    expect(lerRascunho(CTX, "obra", null)?.valores).toMatchObject({ nome: "Obra da BR-999" });
    r.unmount();
    await abrir();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(nome().value).toBe("");
  });

  it("'Continuar rascunho' preenche os campos e some o aviso", async () => {
    const r = await abrir();
    await digitarNome("Obra da BR-999");
    r.unmount();
    await abrir();
    fireEvent.click(screen.getByTestId("rascunho-continuar"));
    await avancar(20);
    expect(nome().value).toBe("Obra da BR-999");
    expect(screen.queryByTestId("rascunho-aviso")).not.toBeInTheDocument();
  });

  it("'Descartar rascunho' apaga o guardado e deixa o formulário vazio", async () => {
    const r = await abrir();
    await digitarNome("Obra da BR-999");
    r.unmount();
    await abrir();
    fireEvent.click(screen.getByTestId("rascunho-descartar"));
    await avancar(20);
    expect(lerRascunho(CTX, "obra", null)).toBeNull();
    expect(nome().value).toBe("");
  });

  it("envio com sucesso apaga o rascunho; envio com erro mantém", async () => {
    h.criar.mockResolvedValueOnce({ ok: false, error: "Falhou" });
    await abrir();
    await digitarNome("Obra da BR-999");
    fireEvent.submit(nome().closest("form")!);
    await avancar(20);
    expect(lerRascunho(CTX, "obra", null)).not.toBeNull();
    h.criar.mockResolvedValueOnce({ ok: true });
    fireEvent.submit(nome().closest("form")!);
    await avancar(20);
    expect(lerRascunho(CTX, "obra", null)).toBeNull();
  });

  it("rascunho de outro usuário no mesmo aparelho não aparece", async () => {
    const r = await abrir();
    await digitarNome("Obra da Ana");
    r.unmount();
    definirContextoRascunho({ ...CTX, userId: "u-beto" });
    await abrir();
    expect(screen.queryByTestId("rascunho-aviso")).not.toBeInTheDocument();
  });

  it("localStorage que lança erro não quebra a tela", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("cheio", "QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("bloqueado", "SecurityError");
    });
    await abrir();
    await digitarNome("Obra");
    expect(nome().value).toBe("Obra");
    vi.restoreAllMocks();
  });
});
