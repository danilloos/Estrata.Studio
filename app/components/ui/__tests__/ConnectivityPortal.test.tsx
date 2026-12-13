import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ConnectivityPortal } from "../ConnectivityPortal";

vi.mock("@/lib/offline/useOfflineQueue", () => ({
  useOfflineQueue: () => ({
    online: true,
    draining: false,
    pendingCount: 0,
    errorCount: 1,
    outraObraCount: 0,
    items: [
      { id: "op-1", kind: "aplicacao", status: "error", attempts: 1, summary: "km 112", lastError: "Período fechado" },
    ],
    dismiss: vi.fn(),
    retry: vi.fn(),
  }),
}));
vi.mock("@/lib/offline/origem", () => ({ definirOrigemOffline: vi.fn() }));

describe("ConnectivityPortal — alvos de toque (T-272 F8 D6)", () => {
  it("'tentar de novo' e 'descartar' têm alvo de toque de 44 px (min-h-11)", () => {
    render(<ConnectivityPortal />);
    fireEvent.click(document.querySelector("[data-offline-chip]")!);
    for (const nome of ["tentar de novo", "descartar"]) {
      const botao = screen.getByRole("button", { name: nome });
      expect(botao.className).toMatch(/min-h-11/);
    }
  });
});
