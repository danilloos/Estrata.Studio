import { describe, it, expect, vi } from "vitest";

vi.mock("@/app/(operacao)/aplicacoes/actions", () => ({ createAplicacaoAction: vi.fn() }));
vi.mock("@/lib/offline/queue", () => ({ buildAplicacaoOp: vi.fn() }));
vi.mock("@/lib/offline/submit", () => ({
  enqueueOfflineOp: vi.fn(),
  isNetworkError: vi.fn(),
  isOffline: vi.fn(),
}));

import { parseAplicacaoRaw } from "../parse";
import { buildAplicacaoFormData } from "../useAplicacaoSubmit";
import type { AplicacaoFormValues } from "../aplicacao/schema";

const P1 = "11111111-1111-1111-1111-111111111111";

const valores = {
  rodovia: "BR-116",
  km_inicial: 1,
  km_final: 2,
  sentido: "crescente",
  pista: "principal",
  faixa: "faixa_1",
  latitude: -23,
  longitude: -46,
  data_aplicacao: "2026-11-10",
  motivo_aplicacao: "manutencao_corretiva",
  espessura_mm: 50,
  area_m2: 10,
  quantidade_t: 2,
} as AplicacaoFormValues;

describe("periodo_medicao_id no FormData e no parse", () => {
  it("buildAplicacaoFormData envia a chave quando há escolha", () => {
    const fd = buildAplicacaoFormData({ ...valores, periodo_medicao_id: P1 });
    expect(fd.get("periodo_medicao_id")).toBe(P1);
  });
  it("buildAplicacaoFormData não envia a chave sem escolha", () => {
    expect(buildAplicacaoFormData(valores).has("periodo_medicao_id")).toBe(false);
  });
  it("parseAplicacaoRaw lê a chave e devolve vazio quando ausente", () => {
    const com = new FormData();
    com.append("periodo_medicao_id", ` ${P1} `);
    expect(parseAplicacaoRaw(com).periodo_medicao_id).toBe(P1);
    expect(parseAplicacaoRaw(new FormData()).periodo_medicao_id).toBe("");
  });
});
