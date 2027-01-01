import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Testes de `setActiveObraIdAction` (T-44 — achado `/code-audit` 2026-08-11).
 *
 * Esta Server Action é o único ponto do app que decide se um usuário pode
 * gravar uma obra no cookie de sessão `pavicycle_obra_id` — a fronteira de
 * autorização real do fluxo de login/troca de obra. Estava sem nenhum teste.
 *
 * Casos cobertos: obraId vazio/inválido, sessão expirada
 * (`listAccessibleObras` retorna null), obra fora da lista de acesso do
 * usuário (o caso de segurança mais importante), happy path, e exceção
 * inesperada em `setActiveObraId`.
 */

const listAccessibleObrasMock = vi.fn();
const setActiveObraIdMock = vi.fn();
const redirectMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  listAccessibleObras: () => listAccessibleObrasMock(),
  setActiveObraId: (obraId: string) => setActiveObraIdMock(obraId),
}));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => redirectMock(path),
}));

import { setActiveObraIdAction } from "../actions";

const OBRA_A = { id: "obra-a", nome: "Obra A" };
const OBRA_B = { id: "obra-b", nome: "Obra B" };

describe("setActiveObraIdAction — T-44", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("obraId vazio → erro, não chama listAccessibleObras", async () => {
    const result = await setActiveObraIdAction("", "/home");

    expect(result).toEqual({ ok: false, error: "ID da obra inválido." });
    expect(listAccessibleObrasMock).not.toHaveBeenCalled();
    expect(setActiveObraIdMock).not.toHaveBeenCalled();
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("sessão expirada (listAccessibleObras retorna null) → erro, não grava cookie", async () => {
    listAccessibleObrasMock.mockResolvedValue(null);

    const result = await setActiveObraIdAction(OBRA_A.id, "/home");

    expect(result).toEqual({
      ok: false,
      error: "Sessão expirada. Faça login novamente.",
    });
    expect(setActiveObraIdMock).not.toHaveBeenCalled();
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("obra fora da lista de acesso do usuário → erro, não grava cookie (caso de segurança central)", async () => {
    listAccessibleObrasMock.mockResolvedValue([OBRA_A]);

    const result = await setActiveObraIdAction(OBRA_B.id, "/home");

    expect(result).toEqual({
      ok: false,
      error: "Você não tem acesso a esta obra.",
    });
    expect(setActiveObraIdMock).not.toHaveBeenCalled();
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("happy path: obra na lista → grava cookie e redireciona para nextPath", async () => {
    listAccessibleObrasMock.mockResolvedValue([OBRA_A, OBRA_B]);
    setActiveObraIdMock.mockResolvedValue(undefined);

    await setActiveObraIdAction(OBRA_A.id, "/home");

    expect(setActiveObraIdMock).toHaveBeenCalledWith(OBRA_A.id);
    expect(redirectMock).toHaveBeenCalledWith("/home");
  });

  it.each([
    ["apontador", "/home", "/descarga"],
    ["fiscal_usina", "/home", "/saidas"],
    ["admin", "/home", "/home"],
    ["apontador", "/amostras", "/amostras"],
  ])("%s que pede %s entra em %s", async (role, pedido, destino) => {
    listAccessibleObrasMock.mockResolvedValue([{ ...OBRA_B, role: "gestor" }, { ...OBRA_A, role }]);
    setActiveObraIdMock.mockResolvedValue(undefined);

    await setActiveObraIdAction(OBRA_A.id, pedido);

    expect(redirectMock).toHaveBeenCalledWith(destino);
  });

  it("nextPath com tab (open redirect) → redireciona para /home", async () => {
    listAccessibleObrasMock.mockResolvedValue([OBRA_A]);
    setActiveObraIdMock.mockResolvedValue(undefined);

    await setActiveObraIdAction(OBRA_A.id, "/\t/evil.example");

    expect(redirectMock).toHaveBeenCalledWith("/home");
  });

  it("exceção inesperada em setActiveObraId → catch retorna {ok:false, error}", async () => {
    listAccessibleObrasMock.mockResolvedValue([OBRA_A]);
    setActiveObraIdMock.mockRejectedValue(new Error("cookie store indisponível"));

    const result = await setActiveObraIdAction(OBRA_A.id, "/home");

    expect(result).toEqual({ ok: false, error: "cookie store indisponível" });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("exceção não-Error em setActiveObraId → fallback de mensagem genérica", async () => {
    listAccessibleObrasMock.mockResolvedValue([OBRA_A]);
    setActiveObraIdMock.mockRejectedValue("falha string crua");

    const result = await setActiveObraIdAction(OBRA_A.id, "/home");

    expect(result).toEqual({ ok: false, error: "Erro ao gravar cookie." });
  });
});
