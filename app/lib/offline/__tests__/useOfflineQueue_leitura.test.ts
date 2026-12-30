import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ ops: [] as unknown[], drenar: vi.fn(async () => undefined), avisar: () => {} }));
vi.mock("../db", () => ({ openOfflineStore: async () => ({}) }));
vi.mock("../sync", () => ({ drainQueue: h.drenar }));
vi.mock("../queue", () => ({
  avisoDescarte: vi.fn(),
  dismissOp: vi.fn(),
  retryOp: vi.fn(),
  listOps: async () => h.ops,
  onQueueChanged: (f: () => void) => {
    h.avisar = f;
    return () => {};
  },
}));

import { useOfflineQueue } from "../useOfflineQueue";

beforeEach(() => {
  h.ops = [];
  h.drenar.mockClear();
});

describe("useOfflineQueue só leitura", () => {
  it("acompanha a fila e nunca envia", async () => {
    const { result } = renderHook(() => useOfflineQueue({ soLeitura: true }));
    await waitFor(() => expect(result.current.items).toEqual([]));
    h.ops = [{ id: "1", status: "pending" }];
    act(() => h.avisar());
    await waitFor(() => expect(result.current.pendingCount).toBe(1));
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      // O envio começa depois de abrir a fila: espera a volta para não passar por engano.
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(h.drenar).not.toHaveBeenCalled();
  });

  it("sem a opção, a volta da conexão envia a fila", async () => {
    const { result } = renderHook(() => useOfflineQueue());
    await waitFor(() => expect(result.current.items).toEqual([]));
    act(() => void window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(h.drenar).toHaveBeenCalledTimes(1));
  });
});
