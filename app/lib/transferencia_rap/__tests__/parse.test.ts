import { describe, it, expect } from "vitest";
import { parseTransferenciaRapRaw } from "../parse";

function buildFormData(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
}

describe("parseTransferenciaRapRaw", () => {
  it("extrai todos os campos do FormData", () => {
    const fd = buildFormData({
      pilha_origem_id: "pilha-1",
      usina_destino_id: "usina-1",
      data: "2026-08-30",
      hora: "10:00",
      medida: "peso",
      quantidade: "12",
      placa_caminhao: "abc1234",
      observacao: "teste",
    });
    const raw = parseTransferenciaRapRaw(fd);
    expect(raw).toEqual({
      pilha_origem_id: "pilha-1",
      usina_destino_id: "usina-1",
      data: "2026-08-30",
      hora: "10:00",
      medida: "peso",
      quantidade: 12,
      placa_caminhao: "abc1234",
      observacao: "teste",
    });
  });

  it("observacao vazia vira undefined", () => {
    const fd = buildFormData({ observacao: "" });
    expect(parseTransferenciaRapRaw(fd).observacao).toBeUndefined();
  });
});
