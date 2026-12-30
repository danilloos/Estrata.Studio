import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { ConnectivityPortal } from "../ConnectivityPortal";
import { contextoRascunho, definirContextoRascunho } from "@/lib/rascunho/contexto";

vi.mock("@/lib/offline/useOfflineQueue", () => ({
  useOfflineQueue: () => ({ online: true, draining: false, pendingCount: 0, errorCount: 0, outraObraCount: 0, items: [], dismiss: vi.fn(), retry: vi.fn() }),
}));

const ANA = { userId: "u-ana", clienteId: "c-1", obraId: "o-1" };

beforeEach(() => {
  window.localStorage.clear();
  definirContextoRascunho(null);
});

describe("ConnectivityPortal — contexto do rascunho", () => {
  it("informa usuário, cliente e obra ao rascunho", () => {
    render(<ConnectivityPortal origem={{ obraId: "o-1", userId: "u-ana" }} clienteId="c-1" />);
    expect(contextoRascunho()).toEqual(ANA);
  });

  it("sem cliente ou sem obra o rascunho fica desligado", () => {
    render(<ConnectivityPortal origem={{ obraId: "o-1", userId: "u-ana" }} />);
    expect(contextoRascunho()).toBeNull();
    render(<ConnectivityPortal clienteId="c-1" />);
    expect(contextoRascunho()).toBeNull();
  });
  // A varredura de vencidos saiu daqui (2ª rodada): vive em `VarreduraRascunho`, no layout raiz, para rodar
  // também no login e em /obras. Cobertura: components/rascunho/__tests__/VarreduraRascunho.test.tsx.
});
