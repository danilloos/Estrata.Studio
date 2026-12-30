import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

const h = vi.hoisted(() => ({ fila: {} as Record<string, unknown> }));
vi.mock("@/lib/offline/useOfflineQueue", () => ({ useOfflineQueue: () => h.fila }));

import { ConnectivityPortal } from "../ConnectivityPortal";

const texto = (fila: object) => {
  h.fila = { items: [], online: true, draining: false, pendingCount: 0, errorCount: 0, outraObraCount: 0, ...fila };
  return render(<ConnectivityPortal />).container.querySelector("[data-offline-chip]")?.textContent;
};

describe("ConnectivityPortal: texto do aviso do canto", () => {
  it("aparece quando só há registro de outra obra, sem dizer que está sincronizado", () => {
    expect(texto({ outraObraCount: 2 })).toBe("2 de outra obra");
  });

  it("junta pendente, erro e outra obra, cada um uma vez", () => {
    expect(texto({ pendingCount: 1, errorCount: 2, outraObraCount: 3 })).toBe("1 a enviar · 2 com erro · 3 de outra obra");
    expect(texto({ errorCount: 2 })).toBe("2 com erro");
  });

  it("some quando não há nada a dizer", () => {
    expect(texto({})).toBeUndefined();
  });
});
