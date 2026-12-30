import { describe, expect, it, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({ gerir: vi.fn(), obras: vi.fn(), ler: vi.fn() }));
vi.mock("@/lib/auth", () => ({ podeGerirLigante: h.gerir, obrasQuePossoGerir: h.obras }));
vi.mock("../queries", () => ({ lerOpcoesPedido: h.ler }));

import { opcoesParaPedido } from "../opcoes";
import type { OpcoesPedido } from "../schema";

const ler = async (usina?: string) => (await opcoesParaPedido(usina)) as OpcoesPedido | null;

const base = {
  ok: true,
  usinas: [
    { id: "u1", nome: "Usina A", obras: [{ id: "o1", nome: "Obra Norte" }, { id: "o2", nome: "Obra Sul" }] },
    { id: "u2", nome: "Usina B", obras: [{ id: "o3", nome: "Obra Leste" }] },
    { id: "u3", nome: "Usina C", obras: [{ id: "o4", nome: "Obra Oeste" }] },
  ],
  ligantes: [{ id: "l1", nome: "CAP 50/70" }],
  fornecedores: [{ id: "f1", nome: "Fornecedor Exemplo" }],
};

beforeEach(() => {
  vi.clearAllMocks();
  h.ler.mockResolvedValue(base);
  h.gerir.mockImplementation(async (u: string) => u !== "u2");
  h.obras.mockImplementation(async (obras: { id: string }[]) => obras.filter((o) => o.id !== "o2" && o.id !== "o4"));
});

describe("opcoesParaPedido", () => {
  it("só as usinas em que a sessão gere, e nelas só as obras que ela gere", async () => {
    const r = await ler();
    expect(r?.usinas).toEqual([{ id: "u1", nome: "Usina A", obras: [{ id: "o1", nome: "Obra Norte" }] }]);
    expect(r?.ligantes).toHaveLength(1);
    expect(r?.fornecedores).toHaveLength(1);
  });

  it("uma usina só, quando a tela é a de uma conta", async () => {
    h.obras.mockImplementation(async (o: unknown[]) => o);
    expect((await ler("u1"))?.usinas.map((u) => u.id)).toEqual(["u1"]);
  });

  it("quem não gere nada não recebe o formulário", async () => {
    h.gerir.mockResolvedValue(false);
    expect(await opcoesParaPedido()).toBeNull();
  });

  it("erro de leitura diz falha: a tela avisa em vez de esconder o botão", async () => {
    h.ler.mockResolvedValue({ ok: false, error: "x" });
    expect(await opcoesParaPedido()).toBe("falha");
  });
});
