import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { usePatchSearchParams } from "./usePatchSearchParams";

const pushMock = vi.fn();
let currentSearch = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
  usePathname: () => "/lotes",
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

describe("usePatchSearchParams", () => {
  beforeEach(() => {
    pushMock.mockReset();
    currentSearch = "";
  });

  it("sem params existentes, seta uma chave nova", () => {
    const { result } = renderHook(() => usePatchSearchParams());
    result.current({ status: "bloqueado" });
    expect(pushMock).toHaveBeenCalledWith("/lotes?status=bloqueado");
  });

  it("null remove a chave", () => {
    currentSearch = "status=bloqueado&page=2";
    const { result } = renderHook(() => usePatchSearchParams());
    result.current({ status: null });
    expect(pushMock).toHaveBeenCalledWith("/lotes?page=2");
  });

  it("undefined também remove a chave", () => {
    currentSearch = "status=bloqueado";
    const { result } = renderHook(() => usePatchSearchParams());
    result.current({ status: undefined });
    expect(pushMock).toHaveBeenCalledWith("/lotes");
  });

  it("string vazia remove a chave (não grava status=)", () => {
    currentSearch = "status=bloqueado";
    const { result } = renderHook(() => usePatchSearchParams());
    result.current({ status: "" });
    expect(pushMock).toHaveBeenCalledWith("/lotes");
  });

  it("preserva chaves não tocadas pelo patch", () => {
    currentSearch = "status=bloqueado";
    const { result } = renderHook(() => usePatchSearchParams());
    result.current({ page: "3" });
    expect(pushMock).toHaveBeenCalledWith("/lotes?status=bloqueado&page=3");
  });

  it("sem params restantes, navega sem query string", () => {
    currentSearch = "page=2";
    const { result } = renderHook(() => usePatchSearchParams());
    result.current({ page: null });
    expect(pushMock).toHaveBeenCalledWith("/lotes");
  });

  it("aplica múltiplas chaves no mesmo patch", () => {
    const { result } = renderHook(() => usePatchSearchParams());
    result.current({ status: "valido", page: "2" });
    expect(pushMock).toHaveBeenCalledWith("/lotes?status=valido&page=2");
  });
});
