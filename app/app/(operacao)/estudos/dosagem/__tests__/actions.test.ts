import { describe, it, expect, vi, beforeEach } from "vitest";

const createDosagemMock = vi.fn();
const updateDosagemMock = vi.fn();
const getDosagemByIdMock = vi.fn();
const revalidatePathMock = vi.fn();

vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: async () => ({ id: "user-1" }),
}));
vi.mock("@/lib/projeto_dosagem/queries", () => ({
  createDosagem: (...args: unknown[]) => createDosagemMock(...args),
  updateDosagem: (...args: unknown[]) => updateDosagemMock(...args),
  getDosagemById: (...args: unknown[]) => getDosagemByIdMock(...args),
}));
vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
}));

import {
  criarDosagemAction,
  atualizarDosagemAction,
  type DosagemActionState,
} from "../actions";

/** Variante de falha do union (narrowing p/ asserts de error/fieldErrors). */
type Falha = Extract<DosagemActionState, { ok: false }>;

const LIGANTE_ID = "00000000-0000-0000-0000-0000000000a1";
const MATERIAL_ID = "00000000-0000-0000-0000-0000000000b2";

function buildFormData(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
}

function formValido(overrides: Record<string, string> = {}) {
  return buildFormData({
    numero: "DOS-2026-001",
    tipo_ligante: "CAP 50/70",
    "comp[0][classe]": "CAP",
    "comp[0][ligante_id]": LIGANTE_ID,
    "comp[0][percentual]": "5,5",
    "comp[1][classe]": "AGREGADO",
    "comp[1][material_petreo_id]": MATERIAL_ID,
    "comp[1][percentual]": "94,5",
    ...overrides,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getDosagemByIdMock.mockResolvedValue({ id: "dos-1", status: "rascunho" });
});

describe("criarDosagemAction", () => {
  it("rejeita form inválido sem chamar a query — fieldErrors aninhados", async () => {
    const fd = formValido({
      numero: "",
      "comp[0][ligante_id]": "",
    });
    const result = (await criarDosagemAction(null, fd)) as Falha | null;
    expect(result?.ok).toBe(false);
    expect(result?.fieldErrors?.numero).toBeTruthy();
    expect(result?.fieldErrors?.["componentes.0.ligante_id"]).toBeTruthy();
    expect(createDosagemMock).not.toHaveBeenCalled();
  });

  it("sucesso → ok + id + revalidatePath /estudos", async () => {
    createDosagemMock.mockResolvedValue({ id: "dos-1" });
    const result = await criarDosagemAction(null, formValido());
    expect(result?.ok).toBe(true);
    expect(result).toEqual({ ok: true, id: "dos-1" });
    expect(revalidatePathMock).toHaveBeenCalledWith("/estudos");
  });

  it("erro server-side propagado (duplicidade)", async () => {
    createDosagemMock.mockResolvedValue({
      error: "Já existe uma dosagem com este número nesta concessão.",
    });
    const result = (await criarDosagemAction(null, formValido())) as Falha | null;
    expect(result?.ok).toBe(false);
    expect(result?.error).toContain("número");
  });

  it("passa os valores parseados (vírgula pt-BR) para a query", async () => {
    createDosagemMock.mockResolvedValue({ id: "dos-1" });
    await criarDosagemAction(null, formValido());
    expect(createDosagemMock).toHaveBeenCalledTimes(1);
    const values = createDosagemMock.mock.calls[0][0];
    expect(values.componentes[0].percentual).toBe(5.5);
    expect(values.componentes).toHaveLength(2);
  });
});

describe("atualizarDosagemAction", () => {
  it("rejeita id ausente", async () => {
    const result = (await atualizarDosagemAction(
      null,
      formValido()
    )) as Falha | null;
    expect(result?.ok).toBe(false);
    expect(result?.error).toBeTruthy();
    expect(updateDosagemMock).not.toHaveBeenCalled();
  });

  it("rejeita form inválido sem chamar a query", async () => {
    const fd = formValido({ "comp[1][percentual]": "0" });
    const result = (await atualizarDosagemAction(
      null,
      buildFormData({
        ...Object.fromEntries(fd.entries()),
        id: "dos-1",
      })
    )) as Falha | null;
    expect(result?.ok).toBe(false);
    expect(result?.fieldErrors?.["componentes.1.percentual"]).toBeTruthy();
    expect(updateDosagemMock).not.toHaveBeenCalled();
  });

  it("sucesso revalida hub e detalhe", async () => {
    updateDosagemMock.mockResolvedValue({ ok: true });
    const fd = formValido();
    fd.append("id", "dos-1");
    const result = await atualizarDosagemAction(null, fd);
    expect(result?.ok).toBe(true);
    expect(revalidatePathMock).toHaveBeenCalledWith("/estudos");
    expect(revalidatePathMock).toHaveBeenCalledWith("/estudos/dosagem/dos-1");
    expect(updateDosagemMock).toHaveBeenCalledWith("dos-1", expect.anything());
  });

  it.each(["aprovado", "obsoleto"])("recusa editar dosagem %s (T-255) sem chamar a query", async (status) => {
    getDosagemByIdMock.mockResolvedValue({ id: "dos-1", status });
    const fd = formValido();
    fd.append("id", "dos-1");
    const result = (await atualizarDosagemAction(null, fd)) as Falha | null;
    expect(result?.ok).toBe(false);
    expect(result?.error).toContain("nova revisão");
    expect(updateDosagemMock).not.toHaveBeenCalled();
  });

  it("dosagem inexistente não chama a query", async () => {
    getDosagemByIdMock.mockResolvedValue(null);
    const fd = formValido();
    fd.append("id", "dos-x");
    const result = (await atualizarDosagemAction(null, fd)) as Falha | null;
    expect(result?.ok).toBe(false);
    expect(updateDosagemMock).not.toHaveBeenCalled();
  });

  it("erro server-side propagado", async () => {
    updateDosagemMock.mockResolvedValue({ ok: false, error: "Acesso negado neste projeto." });
    const fd = formValido();
    fd.append("id", "dos-1");
    const result = (await atualizarDosagemAction(null, fd)) as Falha | null;
    expect(result?.ok).toBe(false);
    expect(result?.error).toContain("Acesso negado");
  });
});
