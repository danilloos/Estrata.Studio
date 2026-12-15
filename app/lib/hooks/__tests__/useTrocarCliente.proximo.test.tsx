import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/lib/platform/actions", () => ({ trocarClienteAction: vi.fn().mockResolvedValue({ ok: true }) }));

import { useTrocarCliente } from "../useTrocarCliente";

describe("useTrocarCliente — next (F2)", () => {
  it("sem next vai a /obras, como sempre", async () => {
    push.mockClear();
    const { result } = renderHook(() => useTrocarCliente("o"));
    await act(async () => result.current.trocar("o", "VDC"));
    expect(push).toHaveBeenCalledWith("/obras");
  });

  it("com next leva a /obras?next=… (a escolha da obra continua obrigatória)", async () => {
    push.mockClear();
    const { result } = renderHook(() => useTrocarCliente("o", "/fichas/f1?aba=1"));
    await act(async () => result.current.trocar("o", "VDC"));
    expect(push).toHaveBeenCalledWith("/obras?next=%2Ffichas%2Ff1%3Faba%3D1");
  });
});
