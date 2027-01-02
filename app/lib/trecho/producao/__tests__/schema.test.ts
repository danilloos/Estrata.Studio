import { describe, it, expect } from "vitest";
import { PRODUCAO_ETAPA_FORM_SCHEMA } from "../schema";

/** A RPC `producao_definir_valor` recusa mais de 2 casas decimais (22023): o formulário pega antes do insert. */
const base = {
  rodovia: "TESTE-001",
  km_inicial: 1,
  km_final: 2,
  sentido: "norte",
  pista: "principal",
  faixa: "faixa_1",
  latitude: -12.5,
  longitude: -38.5,
  periodo_medicao_id: "11111111-1111-1111-1111-111111111111",
  empreiteira_id: "22222222-2222-2222-2222-222222222222",
  etapa_servico: "capa_asfaltica",
  quantidade: 10,
  unidade: "m2",
};

function erroDeValor(valor: unknown): string | undefined {
  const r = PRODUCAO_ETAPA_FORM_SCHEMA.safeParse({ ...base, valor_unitario: valor });
  return r.success ? undefined : r.error.issues.find((i) => i.path[0] === "valor_unitario")?.message;
}

describe("valor_unitario — no máximo 2 casas decimais", () => {
  it("aceita 0, 85.5, 85.55, vazio e ausente", () => {
    for (const v of [0, 85.5, 85.55, 0.1 + 0.2 - 0.2, "", undefined]) expect(erroDeValor(v)).toBeUndefined();
  });

  it("recusa 12.505 e 0.001 com frase própria", () => {
    for (const v of [12.505, 0.001]) expect(erroDeValor(v)).toMatch(/2 casas/i);
  });
});
