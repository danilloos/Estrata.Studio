/**
 * Testes do hook useFichaAutoSave (T-40.B Phase 1).
 *
 * **Estratégia de timers:**
 *   - `vi.useFakeTimers()` para controlar o setTimeout do `useDebounce`.
 *   - Em vez de `waitFor` (que usa setTimeout internamente e trava com fake
 *     timers), usamos `vi.advanceTimersByTimeAsync(ms)` — vitest advancing async
 *     que automaticamente drena microtasks do `action` Promise.
 *   - `act(async () => ...)` garante que updates do React sejam flushed entre
 *     advances.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useFichaAutoSave } from "./useFichaAutoSave";

function makeActionMock() {
  return vi.fn(
    async (
      _prev: unknown,
      fd: FormData
    ): Promise<{ ok: boolean; versao?: number; error?: string }> => {
      void fd;
      void _prev;
      return { ok: true, versao: 2 };
    }
  );
}

const baseOpts = {
  fichaId: "ficha-1",
  obraId: "obra-1",
  feCode: "FE17",
  variante: "",
  status: "rascunho",
  watchedValues: {
    atributos: {},
    resultado_bruto: {},
  },
};

describe("useFichaAutoSave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("estado inicial: idle, lastSavedAt null, lastError null", () => {
    const action = makeActionMock();
    const { result } = renderHook(() =>
      useFichaAutoSave({ ...baseOpts, action })
    );
    expect(result.current.status).toBe("idle");
    expect(result.current.lastSavedAt).toBeNull();
    expect(result.current.lastError).toBeNull();
  });

  it("não dispara save no mount (mesmo após debounce expirar)", async () => {
    const action = makeActionMock();
    renderHook(() =>
      useFichaAutoSave({ ...baseOpts, action, delayMs: 500 })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(action).not.toHaveBeenCalled();
  });

  it("dispara save após debounce quando valores mudam", async () => {
    const action = makeActionMock();
    const { result, rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({
          ...baseOpts,
          watchedValues,
          action,
          delayMs: 500,
        }),
      {
        initialProps: {
          watchedValues: { atributos: { a: 1 }, resultado_bruto: {} },
        },
      }
    );

    // Nova versão dos valores → dispara debounce.
    act(() => {
      rerender({
        watchedValues: { atributos: { a: 2 }, resultado_bruto: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(result.current.status).toBe("saved");
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("skip save quando valores não mudam (deep compare)", async () => {
    const action = makeActionMock();
    const { rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({
          ...baseOpts,
          watchedValues,
          action,
          delayMs: 500,
        }),
      {
        initialProps: {
          watchedValues: { atributos: { x: 10 }, resultado_bruto: { y: 5 } },
        },
      }
    );
    // Re-render com MESMO conteúdo (ref nova, conteúdo igual).
    act(() => {
      rerender({
        watchedValues: { atributos: { x: 10 }, resultado_bruto: { y: 5 } },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(action).not.toHaveBeenCalled();
  });

  it("status terminal (validado) bloqueia save", async () => {
    const action = makeActionMock();
    const { rerender } = renderHook(
      ({ watchedValues, status }) =>
        useFichaAutoSave({
          ...baseOpts,
          status,
          watchedValues,
          action,
          delayMs: 500,
        }),
      {
        initialProps: {
          status: "rascunho",
          watchedValues: { atributos: {}, resultado_bruto: {} },
        },
      }
    );
    act(() => {
      rerender({
        status: "validado",
        watchedValues: { atributos: { z: 1 }, resultado_bruto: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(action).not.toHaveBeenCalled();
  });

  it("status descartado também bloqueia save", async () => {
    const action = makeActionMock();
    const { result, rerender } = renderHook(
      ({ watchedValues, status }) =>
        useFichaAutoSave({
          ...baseOpts,
          status,
          watchedValues,
          action,
          delayMs: 500,
        }),
      {
        initialProps: {
          status: "rascunho",
          watchedValues: { atributos: {}, resultado_bruto: {} },
        },
      }
    );
    act(() => {
      rerender({
        status: "descartado",
        watchedValues: { atributos: { z: 2 }, resultado_bruto: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(action).not.toHaveBeenCalled();
    expect(result.current.status).toBe("idle");
  });

  it("action retorna ok:false → status error + lastError populado", async () => {
    const action = vi.fn(async () => ({ ok: false, error: "RLS blocked" }));
    const { result, rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({
          ...baseOpts,
          watchedValues,
          action,
          delayMs: 500,
        }),
      {
        initialProps: {
          watchedValues: { atributos: {}, resultado_bruto: {} },
        },
      }
    );
    act(() => {
      rerender({
        watchedValues: { atributos: { foo: 1 }, resultado_bruto: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(result.current.status).toBe("error");
    expect(result.current.lastError).toBe("RLS blocked");
  });

  it("action throws → status error + lastError com message", async () => {
    const action = vi.fn(async () => {
      throw new Error("Network failed");
    });
    const { result, rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({
          ...baseOpts,
          watchedValues,
          action,
          delayMs: 500,
        }),
      {
        initialProps: {
          watchedValues: { atributos: {}, resultado_bruto: {} },
        },
      }
    );
    act(() => {
      rerender({
        watchedValues: { atributos: { foo: 1 }, resultado_bruto: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(result.current.status).toBe("error");
    expect(result.current.lastError).toMatch(/Network failed/);
  });

  it("P-03: resposta inesperada do servidor (sessão expirada) → mensagem em pt-BR + sessaoExpirada", async () => {
    const action = vi.fn(async () => {
      throw new Error("An unexpected response was received from the server.");
    });
    const { result, rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({ ...baseOpts, watchedValues, action, delayMs: 500 }),
      { initialProps: { watchedValues: { atributos: {}, resultado_bruto: {} } } }
    );
    act(() => {
      rerender({ watchedValues: { atributos: { foo: 1 }, resultado_bruto: {} } });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(result.current.status).toBe("error");
    expect(result.current.sessaoExpirada).toBe(true);
    expect(result.current.lastError).toMatch(/sessão expirou/i);
    expect(result.current.lastError).not.toMatch(/unexpected/i);
  });

  it("erro comum não marca sessaoExpirada", async () => {
    const action = vi.fn(async () => {
      throw new Error("Network failed");
    });
    const { result, rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({ ...baseOpts, watchedValues, action, delayMs: 500 }),
      { initialProps: { watchedValues: { atributos: {}, resultado_bruto: {} } } }
    );
    act(() => {
      rerender({ watchedValues: { atributos: { foo: 1 }, resultado_bruto: {} } });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(result.current.sessaoExpirada).toBe(false);
  });

  it("save sucesso → status saved + lastSavedAt populado + versao retornada", async () => {
    const action = makeActionMock();
    const { result, rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({
          ...baseOpts,
          watchedValues,
          action,
          delayMs: 500,
        }),
      {
        initialProps: {
          watchedValues: { atributos: {}, resultado_bruto: {} },
        },
      }
    );
    act(() => {
      rerender({
        watchedValues: { atributos: { foo: 1 }, resultado_bruto: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(result.current.status).toBe("saved");
    expect(result.current.lastSavedAt).toBeInstanceOf(Date);
    expect(result.current.versao).toBe(2);
  });

  it("concurrent debounce: apenas último save persiste (cancela intermediário)", async () => {
    const action = makeActionMock();
    const { rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({
          ...baseOpts,
          watchedValues,
          action,
          delayMs: 500,
        }),
      {
        initialProps: {
          watchedValues: { atributos: {}, resultado_bruto: {} },
        },
      }
    );
    act(() => {
      rerender({
        watchedValues: { atributos: { v: 1 }, resultado_bruto: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    act(() => {
      rerender({
        watchedValues: { atributos: { v: 2 }, resultado_bruto: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    act(() => {
      rerender({
        watchedValues: { atributos: { v: 3 }, resultado_bruto: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(action).toHaveBeenCalledTimes(1);
    const fd = action.mock.calls[0][1] as FormData;
    expect(fd.get("atributos")).toContain('"v":3');
  });

  it("mudar feCode/variante/status entre renders não dispara save sozinho", async () => {
    const action = makeActionMock();
    const { rerender } = renderHook(
      ({ feCode }) =>
        useFichaAutoSave({
          ...baseOpts,
          feCode,
          action,
          delayMs: 500,
        }),
      {
        initialProps: { feCode: "FE17" },
      }
    );
    act(() => {
      rerender({ feCode: "FE20" });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    // watchedValues não mudou → não dispara save.
    expect(action).not.toHaveBeenCalled();
  });

  it("default delayMs = 1500 quando não especificado", async () => {
    const action = makeActionMock();
    const { result, rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({
          ...baseOpts,
          watchedValues,
          action,
        }),
      {
        initialProps: {
          watchedValues: { atributos: {}, resultado_bruto: {} },
        },
      }
    );
    act(() => {
      rerender({
        watchedValues: { atributos: { z: 1 }, resultado_bruto: {} },
      });
    });
    // Antes de 1500ms: idle.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1499);
    });
    expect(result.current.status).toBe("idle");
    // Em 1500ms: dispara.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current.status).toBe("saved");
  });

  it("versao null quando action não retorna versao", async () => {
    const action = vi.fn(async () => ({ ok: true }));
    const { result, rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({
          ...baseOpts,
          watchedValues,
          action,
          delayMs: 500,
        }),
      {
        initialProps: {
          watchedValues: { atributos: {}, resultado_bruto: {} },
        },
      }
    );
    act(() => {
      rerender({
        watchedValues: { atributos: { foo: 1 }, resultado_bruto: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(result.current.status).toBe("saved");
    expect(result.current.versao).toBeNull();
  });

  it("recovery: após erro, próximo save com sucesso limpa lastError", async () => {
    let shouldFail = true;
    const action = vi.fn(async () => {
      if (shouldFail) return { ok: false, error: "RLS blocked" };
      return { ok: true, versao: 5 };
    });
    const { result, rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({
          ...baseOpts,
          watchedValues,
          action,
          delayMs: 500,
        }),
      {
        initialProps: {
          watchedValues: { atributos: { v: 1 }, resultado_bruto: {} },
        },
      }
    );
    act(() => {
      rerender({
        watchedValues: { atributos: { v: 2 }, resultado_bruto: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(result.current.status).toBe("error");
    expect(result.current.lastError).toBe("RLS blocked");

    shouldFail = false;
    act(() => {
      rerender({
        watchedValues: { atributos: { v: 3 }, resultado_bruto: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(result.current.status).toBe("saved");
    expect(result.current.lastError).toBeNull();
    expect(result.current.versao).toBe(5);
  });

  it("FormData enviado inclui fichaId + feCode + variante + status + atributos + resultado_bruto", async () => {
    const action = makeActionMock();
    const { rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({
          ...baseOpts,
          feCode: "FE20",
          variante: "b_19",
          status: "em_coleta",
          watchedValues,
          action,
          delayMs: 500,
        }),
      {
        initialProps: {
          watchedValues: { atributos: {}, resultado_bruto: {} },
        },
      }
    );
    act(() => {
      rerender({
        watchedValues: {
          atributos: { x: 10 },
          resultado_bruto: { tl_m14: 2000 },
        },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(action).toHaveBeenCalledTimes(1);
    const fd = action.mock.calls[0][1] as FormData;
    expect(fd.get("fichaId")).toBe("ficha-1");
    expect(fd.get("feCode")).toBe("FE20");
    expect(fd.get("variante")).toBe("b_19");
    expect(fd.get("status")).toBe("em_coleta");
    expect(fd.get("atributos")).toContain('"x":10');
    expect(fd.get("resultado_bruto")).toContain('"tl_m14":2000');
  });

  // --------------------------------------------------------------------------
  // T-196 — integridade do auto-save
  // --------------------------------------------------------------------------

  const v = (a: number) => ({ watchedValues: { atributos: { a }, resultado_bruto: {} } });

  it("envia a versão conhecida e passa a enviar a devolvida pelo servidor", async () => {
    const action = vi.fn(async (_p: unknown, _fd: FormData) => ({ ok: true, versao: 8 }));
    const { rerender } = renderHook(
      ({ watchedValues }) =>
        useFichaAutoSave({ ...baseOpts, versaoInicial: 7, watchedValues, action, delayMs: 100 }),
      { initialProps: v(1) }
    );
    act(() => rerender(v(2)));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    act(() => rerender(v(3)));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });

    expect(action.mock.calls[0][1].get("versao")).toBe("7");
    expect(action.mock.calls[1][1].get("versao")).toBe("8");
  });

  it("edição feita durante um save em andamento é salva em seguida", async () => {
    let liberar: (r: { ok: boolean; versao: number }) => void = () => {};
    const action = vi
      .fn<(p: unknown, fd: FormData) => Promise<{ ok: boolean; versao?: number }>>()
      .mockImplementationOnce(() => new Promise((res) => { liberar = res; }))
      .mockResolvedValue({ ok: true, versao: 3 });
    const { result, rerender } = renderHook(
      ({ watchedValues }) => useFichaAutoSave({ ...baseOpts, watchedValues, action, delayMs: 100 }),
      { initialProps: v(1) }
    );
    act(() => rerender(v(2)));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); }); // save 1 em voo
    act(() => rerender(v(3)));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); }); // debounce vence com save 1 preso
    expect(action).toHaveBeenCalledTimes(1);

    await act(async () => { liberar({ ok: true, versao: 2 }); await vi.advanceTimersByTimeAsync(0); });

    expect(action).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(action.mock.calls[1][1].get("atributos")))).toEqual({ a: 3 });
    expect(action.mock.calls[1][1].get("versao")).toBe("2");
    expect(result.current.status).toBe("saved");
  });

  it("conflito de versão para o auto-save até recarregar", async () => {
    const action = vi.fn(async (_p: unknown, _fd: FormData) => ({
      ok: false,
      conflito: true,
      error: "Ficha alterada por outra pessoa.",
    }));
    const { result, rerender } = renderHook(
      ({ watchedValues }) => useFichaAutoSave({ ...baseOpts, watchedValues, action, delayMs: 100 }),
      { initialProps: v(1) }
    );
    act(() => rerender(v(2)));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(result.current.status).toBe("conflict");
    expect(result.current.lastError).toContain("outra pessoa");

    act(() => rerender(v(3)));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("avisa ao sair da página só enquanto houver alteração não salva", async () => {
    const sair = () => {
      const ev = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    const action = makeActionMock();
    const { rerender } = renderHook(
      ({ watchedValues }) => useFichaAutoSave({ ...baseOpts, watchedValues, action, delayMs: 100 }),
      { initialProps: v(1) }
    );
    expect(sair()).toBe(false);
    act(() => rerender(v(2)));
    expect(sair()).toBe(true); // digitou, debounce ainda não venceu
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(sair()).toBe(false); // salvo
  });
});
