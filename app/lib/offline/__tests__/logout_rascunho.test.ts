import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "../db";
import type { OfflineOp } from "../protocol";
import { definirContextoRascunho } from "@/lib/rascunho/contexto";
import { gravarRascunho, lerRascunho } from "@/lib/rascunho/armazenamento";

const h = vi.hoisted(() => ({ logout: vi.fn(), store: null as unknown }));
vi.mock("@/lib/logout", () => ({ logoutAction: h.logout, registrarDescarteAction: vi.fn() }));
vi.mock("../db", async (orig) => ({
  ...(await orig<typeof import("../db")>()),
  openOfflineStore: async () => h.store,
  limparCachesOffline: async () => undefined,
}));

import { sairManual } from "../logout";

const ANA = { userId: "u-ana", clienteId: "c-1", obraId: "o-1" };
const BETO = { userId: "u-beto", clienteId: "c-1", obraId: "o-1" };

beforeEach(() => {
  window.localStorage.clear();
  h.logout.mockReset();
  h.store = createMemoryStore();
  definirContextoRascunho(ANA);
  gravarRascunho(ANA, "nc", null, { titulo: "da Ana" });
  gravarRascunho(BETO, "nc", null, { titulo: "do Beto" });
});

describe("'Sair' e o rascunho", () => {
  it("apaga todos os rascunhos de quem sai, só os dele, e encerra a sessão", async () => {
    await sairManual();
    expect(lerRascunho(ANA, "nc", null)).toBeNull();
    expect(lerRascunho(BETO, "nc", null)).not.toBeNull();
    expect(h.logout).toHaveBeenCalledTimes(1);
  });

  it("Ana sai de uma tela SEM contexto do rascunho (ex.: /obras), passando o id dela: some o dela e fica o do Beto", async () => {
    definirContextoRascunho(null);
    await sairManual("u-ana");
    expect(lerRascunho(ANA, "nc", null)).toBeNull();
    expect(lerRascunho(BETO, "nc", null)).not.toBeNull();
    expect(h.logout).toHaveBeenCalledTimes(1);
  });

  it("o id passado vale mais que o contexto de outra pessoa", async () => {
    await sairManual("u-beto"); // contexto é da Ana, mas quem sai é o Beto
    expect(lerRascunho(BETO, "nc", null)).toBeNull();
    expect(lerRascunho(ANA, "nc", null)).not.toBeNull();
  });

  it("sem NENHUM usuário conhecido não apaga rascunho de ninguém (uma pessoa não apaga o de outra)", async () => {
    definirContextoRascunho(null);
    await sairManual();
    expect(lerRascunho(ANA, "nc", null)).not.toBeNull();
    expect(lerRascunho(BETO, "nc", null)).not.toBeNull();
    expect(h.logout).toHaveBeenCalledTimes(1);
  });

  it("saída bloqueada por registro não enviado NÃO apaga o rascunho", async () => {
    const op = { id: "op-1", kind: "descarga", status: "pending", attempts: 0, createdAt: "2026-12-01T12:00:00Z" } as unknown as OfflineOp;
    h.store = createMemoryStore([op]);
    vi.spyOn(window, "alert").mockImplementation(() => undefined);
    await sairManual();
    expect(h.logout).not.toHaveBeenCalled();
    expect(lerRascunho(ANA, "nc", null)).not.toBeNull();
  });
});
