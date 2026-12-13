import { StrictMode, type ReactNode } from "react";
import { describe, it, expect, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

vi.mock("@/lib/obra/actions", () => ({
  carregarPontosAction: vi.fn(async () => ({ ok: true, pontos: [] })),
}));

import { usePontosMateriais } from "../usePontosMateriais";

describe("usePontosMateriais", () => {
  it("em StrictMode a resposta da action não é descartada (sai de 'carregando')", async () => {
    const wrapper = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;
    const { result } = renderHook(() => usePontosMateriais("materiais"), { wrapper });
    await waitFor(() => expect(result.current.estado).toBe("pronto"));
  });
});
