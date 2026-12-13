import { describe, it, expect } from "vitest";
import { somarSaidasPorLote, volumePorObra } from "./volume";

/** DECISÃO-80: na obra, o lote da usina conta só as saídas não canceladas com destino = a obra. */
describe("volume do lote por obra", () => {
  const lotes = [
    { id: "novo", obra_id: null, quantidade_usinada_t: 15 },
    { id: "antigo", obra_id: "A", quantidade_usinada_t: "7.5" },
  ];
  // Lote novo: 10 t para A e 5 t para B (o filtro por obra e status vem da consulta).
  const saidasA = [{ lote_id: "novo", peso_t: "6" }, { lote_id: "novo", peso_t: 4 }];
  const saidasB = [{ lote_id: "novo", peso_t: "5.000" }];

  it("obra A vê 10 t do lote novo; obra B vê 5 t; o lote antigo fica igual", () => {
    const a = volumePorObra(lotes, somarSaidasPorLote(saidasA));
    expect(a.map((l) => l.quantidade_usinada_t)).toEqual([10, "7.5"]);
    const b = volumePorObra(lotes, somarSaidasPorLote(saidasB));
    expect(b[0].quantidade_usinada_t).toBe(5);
  });

  it("lote novo sem saída para a obra conta 0 (nunca o lote inteiro)", () => {
    expect(volumePorObra(lotes, new Map())[0].quantidade_usinada_t).toBe(0);
  });

  it("não muda o objeto recebido", () => {
    volumePorObra(lotes, somarSaidasPorLote(saidasA));
    expect(lotes[0].quantidade_usinada_t).toBe(15);
  });
});
