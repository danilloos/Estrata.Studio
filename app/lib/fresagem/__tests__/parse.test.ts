import { describe, it, expect } from "vitest";
import { parseFresagemRaw } from "../parse";

function buildFormData(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
}

describe("parseFresagemRaw", () => {
  it("extrai todos os campos do FormData", () => {
    const fd = buildFormData({
      rodovia: "BR-116",
      km_inicial: "100",
      km_final: "105",
      sentido: "crescente",
      pista: "principal",
      faixa: "faixa_a",
      latitude: "-23.5",
      longitude: "-46.6",
      empreiteira_id: "emp-1",
      equipamento_id: "eq-1",
      destino_tipo: "patio",
      patio_id: "pat-1",
      usina_id: "",
      data: "2026-08-21",
      hora: "14:30",
      medida: "volume_cortado",
      quantidade: "50",
      largura_m: "3.5",
      placa_caminhao: "abc1234",
      observacao: "teste",
    });
    const raw = parseFresagemRaw(fd);
    expect(raw).toEqual({
      rodovia: "BR-116",
      km_inicial: 100,
      km_final: 105,
      sentido: "crescente",
      pista: "principal",
      faixa: "faixa_a",
      latitude: -23.5,
      longitude: -46.6,
      empreiteira_id: "emp-1",
      equipamento_id: "eq-1",
      destino_tipo: "patio",
      patio_id: "pat-1",
      usina_id: "",
      data: "2026-08-21",
      hora: "14:30",
      medida: "volume_cortado",
      quantidade: 50,
      largura_m: 3.5,
      placa_caminhao: "abc1234",
      observacao: "teste",
    });
  });

  it("observacao vazia vira undefined", () => {
    const fd = buildFormData({ observacao: "" });
    expect(parseFresagemRaw(fd).observacao).toBeUndefined();
  });
});
