import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

/**
 * 0199 (DECISÃO-231): o cadastro de aplicação leva um identificador de envio gerado no aparelho. Dois toques no mesmo
 * ciclo = um envio, com o mesmo resultado para os dois; reenvio depois de falha reaproveita o identificador; depois de
 * gravar, o próximo cadastro tem identificador novo; sem internet, a fila leva o MESMO identificador.
 */
const h = vi.hoisted(() => ({
  action: vi.fn(),
  offline: { value: false },
  enqueue: vi.fn(),
  netErr: vi.fn(() => false),
  builtWith: [] as FormData[],
}));

vi.mock("@/app/(operacao)/aplicacoes/actions", () => ({ createAplicacaoAction: (...a: unknown[]) => h.action(...a) }));
vi.mock("@/lib/offline/queue", () => ({
  buildAplicacaoOp: (fd: FormData) => {
    h.builtWith.push(fd);
    return { kind: "aplicacao_create" };
  },
  uuid: () => crypto.randomUUID(),
}));
vi.mock("@/lib/offline/submit", () => ({
  isOffline: () => h.offline.value,
  isNetworkError: () => h.netErr(),
  enqueueOfflineOp: (...a: unknown[]) => h.enqueue(...a),
}));

import { useAplicacaoSubmit } from "../useAplicacaoSubmit";
import type { AplicacaoFormValues } from "../aplicacao/schema";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const values = {
  rodovia: "SP-150", km_inicial: 20, km_final: 21, sentido: "crescente", pista: "principal", faixa: "faixa_a",
  latitude: -22.5, longitude: -46.6, data_aplicacao: "2026-08-15", motivo_aplicacao: "manutencao_corretiva",
  espessura_mm: 50, area_m2: 1000, quantidade_t: 120,
} as unknown as AplicacaoFormValues;
const envioDe = (i: number) => String((h.action.mock.calls[i][1] as FormData).get("envio_id"));

beforeEach(() => {
  h.action.mockReset();
  h.enqueue.mockReset().mockResolvedValue(true);
  h.netErr.mockReset().mockReturnValue(false);
  h.offline.value = false;
  h.builtWith.length = 0;
});

describe("useAplicacaoSubmit — envio único", () => {
  it("dois toques no mesmo ciclo: a ação roda uma vez e os dois recebem o mesmo resultado", async () => {
    h.action.mockResolvedValue({ ok: true, aplicacaoId: "ap-1" });
    const { result } = renderHook(() => useAplicacaoSubmit());
    let a: unknown, b: unknown;
    await act(async () => {
      const p1 = result.current.submit(values);
      const p2 = result.current.submit(values);
      [a, b] = await Promise.all([p1, p2]);
    });
    expect(h.action).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ outcome: "created", aplicacaoId: "ap-1" });
    expect(b).toEqual(a);
    expect(envioDe(0)).toMatch(UUID);
  });

  it("falhou e a pessoa tenta de novo: mesmo identificador; gravou: o próximo cadastro tem identificador novo", async () => {
    h.action.mockResolvedValueOnce({ ok: false, error: "Falha ao salvar aplicação." });
    h.action.mockResolvedValue({ ok: true, aplicacaoId: "ap-1" });
    const { result } = renderHook(() => useAplicacaoSubmit());
    await act(async () => void (await result.current.submit(values)));
    await act(async () => void (await result.current.submit(values)));
    await act(async () => void (await result.current.submit(values)));
    expect(envioDe(1)).toBe(envioDe(0));
    expect(envioDe(2)).not.toBe(envioDe(0));
  });

  it("sem internet: a fila recebe o formulário com o MESMO identificador do envio", async () => {
    h.offline.value = true;
    const { result } = renderHook(() => useAplicacaoSubmit());
    await act(async () => void (await result.current.submit(values)));
    expect(h.action).not.toHaveBeenCalled();
    expect(String(h.builtWith[0].get("envio_id"))).toMatch(UUID);
  });

  it("a internet caiu depois de enviar (erro de rede): a fila leva o mesmo identificador que foi para o servidor", async () => {
    h.action.mockRejectedValue(new Error("Failed to fetch"));
    h.netErr.mockReturnValue(true);
    const { result } = renderHook(() => useAplicacaoSubmit());
    await act(async () => void (await result.current.submit(values)));
    expect(String(h.builtWith[0].get("envio_id"))).toBe(envioDe(0));
  });
});
