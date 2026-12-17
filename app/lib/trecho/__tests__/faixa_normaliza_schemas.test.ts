/**
 * Faixa numerada: os schemas de trecho, saída e descarga convertem `faixa_a/b/c` em `faixa_1/2/3` na entrada
 * (fila offline e página antiga em cache ainda mandam o valor antigo) e recusam o que não é da lista.
 */
import { describe, it, expect } from "vitest";
import { TRECHO_BASE_FIELDS, TRECHO_CADASTRO_SCHEMA } from "../schema";
import { REGISTRAR_SAIDA_SCHEMA } from "@/lib/carga/schema";
import { REGISTRAR_DESCARGA_SCHEMA } from "@/lib/descarga/schema";

const U = (n: number) => `11111111-1111-4111-8111-11111111111${n}`;

const TRECHO = { rodovia: "BR-999", km_inicial: 1, km_final: 2, sentido: "crescente", pista: "principal", latitude: -10, longitude: -40 };
const SAIDA = {
  lote_id: U(1), caminhao_id: U(2), obra_id: U(3), termometro_id: U(4), rodovia: "BR-999", km: "12,3",
  sentido: "norte", peso_t: "18", temperatura_c: "160", ticket_balanca: "TK-1",
};
const DESCARGA = {
  descarga_id: U(1), obra_id: U(2), codigo: "K7M2-Q9T6", rodovia: "BR-999", km: "410", temperatura_c: "150",
  termometro_id: U(3), aplicacao_id: U(4), aplicacao_nova: null,
};

describe("trecho", () => {
  it.each([["faixa_a", "faixa_1"], ["faixa_b", "faixa_2"], ["faixa_c", "faixa_3"], ["faixa_2", "faixa_2"], ["central", "central"]])(
    "%s vira %s",
    (entrada, saida) => {
      const r = TRECHO_BASE_FIELDS.safeParse({ ...TRECHO, faixa: entrada });
      expect(r.success && r.data.faixa).toBe(saida);
    }
  );

  it("faixa desconhecida é recusada", () => {
    expect(TRECHO_BASE_FIELDS.safeParse({ ...TRECHO, faixa: "faixa_z" }).success).toBe(false);
  });

  it("cadastro de trecho linear também converte", () => {
    const r = TRECHO_CADASTRO_SCHEMA.safeParse({ ...TRECHO, tipo: "linear", faixa: "faixa_c" });
    expect(r.success && r.data.faixa).toBe("faixa_3");
  });
});

describe("saída de carga", () => {
  it("faixa_a chega como faixa_1; faixa nova passa; desconhecida é recusada", () => {
    const a = REGISTRAR_SAIDA_SCHEMA.safeParse({ ...SAIDA, faixa: "faixa_a" });
    expect(a.success && a.data.faixa).toBe("faixa_1");
    const n = REGISTRAR_SAIDA_SCHEMA.safeParse({ ...SAIDA, faixa: "faixa_3" });
    expect(n.success && n.data.faixa).toBe("faixa_3");
    expect(REGISTRAR_SAIDA_SCHEMA.safeParse({ ...SAIDA, faixa: "faixa_z" }).success).toBe(false);
  });
});

describe("descarga", () => {
  it("faixa_b chega como faixa_2; faixa nova passa; desconhecida é recusada", () => {
    const a = REGISTRAR_DESCARGA_SCHEMA.safeParse({ ...DESCARGA, faixa: "faixa_b" });
    expect(a.success && a.data.faixa).toBe("faixa_2");
    const n = REGISTRAR_DESCARGA_SCHEMA.safeParse({ ...DESCARGA, faixa: "acostamento" });
    expect(n.success && n.data.faixa).toBe("acostamento");
    expect(REGISTRAR_DESCARGA_SCHEMA.safeParse({ ...DESCARGA, faixa: "faixa_z" }).success).toBe(false);
  });

  const NOVA = { trecho_id: U(5), motivo: "manutencao_corretiva", espessura_mm: "50" };

  it("fatia 3: faixas da aplicação nova convertem o valor antigo, são opcionais e recusam o que não é da lista", () => {
    const base = { ...DESCARGA, faixa: "faixa_1" };
    const a = REGISTRAR_DESCARGA_SCHEMA.safeParse({ ...base, aplicacao_nova: { ...NOVA, faixas: ["faixa_a", "faixa_2"] } });
    expect(a.success && a.data.aplicacao_nova?.faixas).toEqual(["faixa_1", "faixa_2"]);
    const s = REGISTRAR_DESCARGA_SCHEMA.safeParse({ ...base, aplicacao_nova: NOVA });
    expect(s.success).toBe(true);
    expect(REGISTRAR_DESCARGA_SCHEMA.safeParse({ ...base, aplicacao_nova: { ...NOVA, faixas: ["faixa_z"] } }).success).toBe(false);
  });
});
