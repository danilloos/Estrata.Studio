import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useResumoFuro, ESPERA_HOVER_MS, MAX_ENTRADAS_CACHE, limparCacheResumoFuro } from "../useResumoFuro";

const resumo = (codigo: string) => ({ codigo, tipo: "spt", nCamadas: 2 });

function respostaOk(codigo: string) {
  return { ok: true, status: 200, json: async () => resumo(codigo) } as Response;
}

let fetchMock: ReturnType<typeof vi.fn>;

/** fetch que respeita o `signal` (rejeita com AbortError) e resolve só quando o teste manda. */
function fetchPendente() {
  const pendentes: { url: string; signal: AbortSignal; resolver: (r: Response) => void; rejeitar: (e: unknown) => void }[] = [];
  fetchMock.mockImplementation((url: string, init?: { signal?: AbortSignal }) =>
    new Promise((resolve, reject) => {
      const signal = init!.signal!;
      signal.addEventListener("abort", () => reject(new DOMException("abortado", "AbortError")));
      pendentes.push({ url, signal, resolver: resolve, rejeitar: reject });
    })
  );
  return pendentes;
}

beforeEach(() => {
  vi.useFakeTimers();
  limparCacheResumoFuro();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useResumoFuro", () => {
  it("sem id fica ocioso e não lê nada", () => {
    const { result } = renderHook(() => useResumoFuro(null, { imediato: false }));
    expect(result.current.estado).toBe("ocioso");
    expect(result.current.resumo).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("no hover espera 150 ms antes de ler; sair antes não lê", async () => {
    fetchMock.mockResolvedValue(respostaOk("SP-01"));
    const { result, rerender } = renderHook(({ id }) => useResumoFuro(id, { imediato: false }), {
      initialProps: { id: "a" as string | null },
    });
    expect(ESPERA_HOVER_MS).toBe(150);
    expect(result.current.estado).toBe("carregando");
    await act(async () => {
      vi.advanceTimersByTime(ESPERA_HOVER_MS - 1);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    // Passou por cima do furo e saiu: nada é lido.
    rerender({ id: null });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    rerender({ id: "a" });
    await act(async () => {
      vi.advanceTimersByTime(ESPERA_HOVER_MS);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/sondagens/a/resumo");
    expect(result.current.estado).toBe("ok");
    expect(result.current.resumo).toMatchObject({ codigo: "SP-01" });
  });

  it("fixado (imediato) lê na hora, sem esperar", async () => {
    fetchMock.mockResolvedValue(respostaOk("SP-01"));
    const { result } = renderHook(() => useResumoFuro("a", { imediato: true }));
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.estado).toBe("ok");
  });

  it("hover que vira fixado antes dos 150 ms lê na hora", async () => {
    fetchMock.mockResolvedValue(respostaOk("SP-01"));
    const { rerender } = renderHook(({ imediato }) => useResumoFuro("a", { imediato }), {
      initialProps: { imediato: false },
    });
    expect(fetchMock).not.toHaveBeenCalled();
    rerender({ imediato: true });
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("hover que vira fixado com a leitura em curso não faz segunda leitura", async () => {
    const pendentes = fetchPendente();
    const { result, rerender } = renderHook(({ imediato }) => useResumoFuro("a", { imediato }), {
      initialProps: { imediato: false },
    });
    await act(async () => {
      vi.advanceTimersByTime(ESPERA_HOVER_MS);
    });
    expect(pendentes).toHaveLength(1);
    rerender({ imediato: true });
    await act(async () => {});
    expect(pendentes).toHaveLength(1);
    expect(pendentes[0].signal.aborted).toBe(false);
    await act(async () => {
      pendentes[0].resolver(respostaOk("SP-01"));
    });
    expect(result.current.estado).toBe("ok");
  });

  it("furo já lido vem do cache: sem segunda leitura nem espera", async () => {
    fetchMock.mockResolvedValue(respostaOk("SP-01"));
    const primeiro = renderHook(() => useResumoFuro("a", { imediato: true }));
    await act(async () => {});
    primeiro.unmount();

    const { result } = renderHook(() => useResumoFuro("a", { imediato: false }));
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.estado).toBe("ok");
    expect(result.current.resumo).toMatchObject({ codigo: "SP-01" });
  });

  it("cache guarda no máximo 100 furos; o mais antigo sai primeiro", async () => {
    expect(MAX_ENTRADAS_CACHE).toBe(100);
    fetchMock.mockImplementation(async (url: string) => respostaOk(url));
    for (let i = 0; i <= MAX_ENTRADAS_CACHE; i++) {
      const h = renderHook(() => useResumoFuro(`f${i}`, { imediato: true }));
      await act(async () => {});
      h.unmount();
    }
    expect(fetchMock).toHaveBeenCalledTimes(MAX_ENTRADAS_CACHE + 1);
    // f0 saiu do cache: lê de novo. f1 ainda está.
    const h1 = renderHook(() => useResumoFuro("f1", { imediato: true }));
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(MAX_ENTRADAS_CACHE + 1);
    h1.unmount();
    const h0 = renderHook(() => useResumoFuro("f0", { imediato: true }));
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(MAX_ENTRADAS_CACHE + 2);
    h0.unmount();
  });

  it("trocar o furo cancela a leitura anterior e só o furo novo aparece", async () => {
    const pendentes = fetchPendente();
    const { result, rerender } = renderHook(({ id }) => useResumoFuro(id, { imediato: true }), {
      initialProps: { id: "a" },
    });
    await act(async () => {});
    expect(pendentes).toHaveLength(1);

    rerender({ id: "b" });
    await act(async () => {});
    expect(pendentes[0].signal.aborted).toBe(true);
    expect(pendentes).toHaveLength(2);
    expect(pendentes[1].url).toBe("/api/sondagens/b/resumo");
    // A leitura cancelada não vira erro na tela.
    expect(result.current.estado).toBe("carregando");

    await act(async () => {
      pendentes[1].resolver(respostaOk("SP-B"));
    });
    expect(result.current.resumo).toMatchObject({ codigo: "SP-B" });
  });

  it("erro: mostra erro, não guarda no cache, e tentarDeNovo lê de novo", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) } as Response);
    const { result } = renderHook(() => useResumoFuro("a", { imediato: true }));
    await act(async () => {});
    expect(result.current.estado).toBe("erro");
    expect(result.current.resumo).toBeNull();

    fetchMock.mockResolvedValueOnce(respostaOk("SP-01"));
    await act(async () => {
      result.current.tentarDeNovo();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.estado).toBe("ok");
    expect(result.current.resumo).toMatchObject({ codigo: "SP-01" });
  });

  it("falha de rede também é erro", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    const { result } = renderHook(() => useResumoFuro("a", { imediato: true }));
    await act(async () => {});
    expect(result.current.estado).toBe("erro");
  });
});
