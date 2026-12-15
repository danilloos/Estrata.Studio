/**
 * "Sair" a partir de `/obras` (fora de uma obra, sem contexto de rascunho na aba): do clique no menu ao
 * armazenamento, com o `sairManual` REAL. Apaga só os rascunhos de quem sai (Ana); os do Beto ficam.
 * Controle: os pedaços já tinham teste (`CabecalhoObrasSair`, `logout_rascunho`); aqui é o caminho inteiro.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryStore } from "@/lib/offline/db";
import { definirContextoRascunho } from "@/lib/rascunho/contexto";
import { gravarRascunho, lerRascunho } from "@/lib/rascunho/armazenamento";

const h = vi.hoisted(() => ({ logout: vi.fn(async () => undefined), store: null as unknown }));
vi.mock("@/lib/logout", () => ({ logoutAction: h.logout, registrarDescarteAction: vi.fn() }));
vi.mock("@/lib/offline/db", async (orig) => ({
  ...(await orig<typeof import("@/lib/offline/db")>()),
  openOfflineStore: async () => h.store,
  limparCachesOffline: async () => undefined,
}));

import { CabecalhoObras } from "../CabecalhoObras";

const MARCA = { tenantNome: "Concessionária Exemplo", tenantLogoUrl: null, concessoes: [] };
const ANA = { userId: "u-ana", clienteId: "c-1", obraId: "o-1" };
const BETO = { userId: "u-beto", clienteId: "c-1", obraId: "o-1" };

beforeEach(() => {
  window.localStorage.clear();
  h.logout.mockClear();
  h.store = createMemoryStore();
  definirContextoRascunho(null); // /obras não monta o contexto de uma obra
  gravarRascunho(ANA, "nc", null, { titulo: "da Ana" });
  gravarRascunho(ANA, "dosagem", null, { numero: "DOS-A" });
  gravarRascunho({ ...ANA, obraId: "o-2" }, "nc", null, { titulo: "da Ana, outra obra" });
  gravarRascunho(BETO, "nc", null, { titulo: "do Beto" });
});

describe("CabecalhoObras + sairManual reais", () => {
  it("Ana sai de /obras: somem todos os rascunhos dela (de qualquer obra); o do Beto fica", async () => {
    render(<CabecalhoObras titulo="X" marca={MARCA} concessaoId={null} userEmail="ana@x.com" userId="u-ana" />);
    fireEvent.click(screen.getByRole("button", { name: "Conta de ana@x.com" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sair" }));
    await waitFor(() => expect(h.logout).toHaveBeenCalledTimes(1));
    expect(lerRascunho(ANA, "nc", null)).toBeNull();
    expect(lerRascunho(ANA, "dosagem", null)).toBeNull();
    expect(lerRascunho({ ...ANA, obraId: "o-2" }, "nc", null)).toBeNull();
    expect(lerRascunho(BETO, "nc", null)?.valores).toEqual({ titulo: "do Beto" });
  });
});
