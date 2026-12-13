import { describe, it, expect } from "vitest";
import { parsePavimentoDimensionamentoRaw } from "../parse";

function buildFormData(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
}

describe("parsePavimentoDimensionamentoRaw", () => {
  it("extrai cabeçalho + camadas indexadas em ordem crescente", () => {
    const fd = buildFormData({
      rodovia: "BR-116",
      km_inicial: "100",
      km_final: "100.5",
      sentido: "crescente",
      pista: "principal",
      faixa: "faixa_a",
      latitude: "-23.5",
      longitude: "-46.6",
      numero_n: "1500000",
      numero_referencia: "Prancha 42/A",
      projetista_nome: "Eng. Fulana",
      "camada[1][tipo_id]": "tipo-2",
      "camada[1][espessura_cm]": "5",
      "camada[0][tipo_id]": "tipo-1",
      "camada[0][espessura_cm]": "20",
    });

    const raw = parsePavimentoDimensionamentoRaw(fd);

    expect(raw.numero_n).toBe(1_500_000);
    expect(raw.numero_referencia).toBe("Prancha 42/A");
    expect(raw.camadas).toEqual([
      { tipo_id: "tipo-1", espessura_cm: 20 },
      { tipo_id: "tipo-2", espessura_cm: 5 },
    ]);
  });

  it("observacao ausente vira undefined, não string vazia", () => {
    const fd = buildFormData({ rodovia: "BR-116" });
    const raw = parsePavimentoDimensionamentoRaw(fd);
    expect(raw.observacao).toBeUndefined();
  });

  it("camadas ausente retorna array vazio", () => {
    const fd = buildFormData({ rodovia: "BR-116" });
    const raw = parsePavimentoDimensionamentoRaw(fd);
    expect(raw.camadas).toEqual([]);
  });

  it("ativo respeita 'on' (checkbox marcado) e ausência (desmarcado)", () => {
    const marcado = parsePavimentoDimensionamentoRaw(buildFormData({ ativo: "on" }));
    const desmarcado = parsePavimentoDimensionamentoRaw(buildFormData({}));
    expect(marcado.ativo).toBe(true);
    expect(desmarcado.ativo).toBe(false);
  });
});
