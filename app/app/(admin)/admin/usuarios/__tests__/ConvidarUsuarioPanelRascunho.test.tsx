/** Rascunho automático do convite de usuário (admin): digita, remonta, aviso, continua, descarta, envia. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ConvidarUsuarioPanel } from "../ConvidarUsuarioPanel";
import { definirContextoRascunho } from "@/lib/rascunho/contexto";
import { lerRascunho, type ContextoRascunho } from "@/lib/rascunho/armazenamento";

const h = vi.hoisted(() => ({ convidar: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/admin/usuario/actions", () => ({ convidarUsuarioAction: h.convidar }));

const CTX: ContextoRascunho = { userId: "u-ana", clienteId: "c-1", obraId: "admin" };
const PROJETOS = [{ id: "p-1", nome: "Concessão A" }];

beforeEach(() => {
  window.localStorage.clear();
  h.convidar.mockReset();
  definirContextoRascunho(CTX);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  definirContextoRascunho(null);
});

const avancar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const abrir = async () => {
  const r = render(<ConvidarUsuarioPanel projetos={PROJETOS} />);
  fireEvent.click(screen.getByRole("button", { name: "+ Convidar usuário" }));
  await avancar(20);
  return r;
};
const nome = () => screen.getByLabelText("Nome") as HTMLInputElement;
const email = () => screen.getByLabelText("E-mail") as HTMLInputElement;
const digitar = async () => {
  fireEvent.change(nome(), { target: { value: "Ana Exemplo" } });
  fireEvent.change(email(), { target: { value: "ana@exemplo.test" } });
  await avancar(700);
};

describe("ConvidarUsuarioPanel — rascunho automático", () => {
  it("guarda só nome, e-mail, projeto e papel; remonta e avisa sem preencher", async () => {
    const r = await abrir();
    await digitar();
    const v = lerRascunho(CTX, "usuario", null)?.valores ?? {};
    expect(v).toMatchObject({ nome: "Ana Exemplo", email: "ana@exemplo.test" });
    expect(Object.keys(v).sort()).toEqual(["email", "nome", "projeto_id", "role"]);
    r.unmount();
    await abrir();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(nome().value).toBe("");
  });

  it("'Continuar rascunho' preenche; 'Descartar rascunho' limpa", async () => {
    let r = await abrir();
    await digitar();
    r.unmount();
    r = await abrir();
    fireEvent.click(screen.getByTestId("rascunho-continuar"));
    await avancar(20);
    expect(nome().value).toBe("Ana Exemplo");
    expect(email().value).toBe("ana@exemplo.test");
    r.unmount();
    await abrir();
    fireEvent.click(screen.getByTestId("rascunho-descartar"));
    await avancar(20);
    expect(lerRascunho(CTX, "usuario", null)).toBeNull();
    expect(nome().value).toBe("");
  });

  it("convite enviado com sucesso apaga o rascunho; erro mantém", async () => {
    await abrir();
    await digitar();
    h.convidar.mockResolvedValueOnce({ ok: false, error: "Falhou" });
    fireEvent.submit(nome().closest("form")!);
    await avancar(20);
    expect(lerRascunho(CTX, "usuario", null)).not.toBeNull();
    h.convidar.mockResolvedValueOnce({ ok: true, emailEnviado: true });
    fireEvent.submit(nome().closest("form")!);
    await avancar(20);
    expect(lerRascunho(CTX, "usuario", null)).toBeNull();
  });
});
