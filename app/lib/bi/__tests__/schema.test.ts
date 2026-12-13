/**
 * Testes dos helpers puros do domínio BI (T-102) — agregação mensal e
 * rótulos pt-BR, sem Supabase.
 */

import { describe, it, expect } from "vitest";
import { agregarPorMes, agregarRelatorioCap, rotuloMesPtBr } from "../schema";

/** Chave "yyyy-mm" do mês corrente — mesma construção local (sem UTC drift). */
function chaveMesAtual(): string {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}`;
}

/** Chave de N meses atrás (positivo = passado). */
function chaveMesAtras(mesesAtras: number): string {
  const hoje = new Date();
  const d = new Date(hoje.getFullYear(), hoje.getMonth() - mesesAtras, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

describe("rotuloMesPtBr", () => {
  it("formata 'yyyy-mm' como 'mêsCurto/aa' em pt-BR", () => {
    expect(rotuloMesPtBr("2026-09")).toBe("set/26");
    expect(rotuloMesPtBr("2026-01")).toBe("jan/26");
    expect(rotuloMesPtBr("2026-12")).toBe("dez/26");
  });
});

describe("agregarPorMes", () => {
  it("pré-popula N buckets com zero, em ordem cronológica fechando no mês corrente", () => {
    const rows = agregarPorMes([], [], 3);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.produzidaT === 0 && r.aplicadaT === 0)).toBe(true);
    expect(rows[rows.length - 1].mes).toBe(chaveMesAtual());
    // yyyy-mm zero-padded ordena lexicograficamente.
    expect(rows[0].mes < rows[1].mes && rows[1].mes < rows[2].mes).toBe(true);
  });

  it("agrupa por string de data — dia 01 cai no mês certo (imune a new Date(iso) em TZ negativa)", () => {
    const atual = chaveMesAtual();
    const rows = agregarPorMes(
      [
        { data_usinagem: `${atual}-01`, quantidade_usinada_t: 100 }, // UTC midnight: new Date(iso) deslocaria em UTC-3
        { data_usinagem: `${atual}-15`, quantidade_usinada_t: 50 },
      ],
      [],
      12
    );
    const bucket = rows.find((r) => r.mes === atual);
    expect(bucket?.produzidaT).toBe(150);
  });

  it("soma numeric vindo como string (Postgrest) e trata null como 0", () => {
    const atual = chaveMesAtual();
    const rows = agregarPorMes(
      [{ data_usinagem: `${atual}-10`, quantidade_usinada_t: "123.5" }],
      [
        { data_aplicacao: `${atual}-10`, quantidade_t: null },
        { data_aplicacao: `${atual}-20`, quantidade_t: "40.25" },
      ],
      12
    );
    const bucket = rows.find((r) => r.mes === atual);
    expect(bucket?.produzidaT).toBe(123.5);
    expect(bucket?.aplicadaT).toBe(40.25);
  });

  it("ignora rows fora da janela de meses", () => {
    const atual = chaveMesAtual();
    const fora = chaveMesAtras(13); // 13 meses atrás: fora da janela de 12
    const rows = agregarPorMes(
      [
        { data_usinagem: `${atual}-05`, quantidade_usinada_t: 10 },
        { data_usinagem: `${fora}-05`, quantidade_usinada_t: 999 },
      ],
      [{ data_aplicacao: `${fora}-05`, quantidade_t: 999 }],
      12
    );
    expect(rows).toHaveLength(12);
    expect(rows.find((r) => r.mes === fora)).toBeUndefined();
    const total = rows.reduce((acc, r) => acc + r.produzidaT + r.aplicadaT, 0);
    expect(total).toBe(10);
  });
});

describe("agregarRelatorioCap", () => {
  it("pré-popula N buckets zerados, medido null (não medido != medido zero)", () => {
    const rows = agregarRelatorioCap([], [], 3);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.recebidoTotalT === 0 && r.consumidoT === 0)).toBe(true);
    expect(rows.every((r) => r.medidoT === null)).toBe(true);
    expect(rows.every((r) => r.recebidoPorFornecedor.length === 0)).toBe(true);
  });

  it("soma recebido por fornecedor no mês certo, agrupando por nome", () => {
    const atual = chaveMesAtual();
    const rows = agregarRelatorioCap(
      [
        { data_nf: `${atual}-05`, quantidade_t: 100, fornecedor_nome: "Petrobras" },
        { data_nf: `${atual}-20`, quantidade_t: 50, fornecedor_nome: "Petrobras" },
        { data_nf: `${atual}-10`, quantidade_t: 30, fornecedor_nome: "Ipiranga" },
        { data_nf: `${atual}-12`, quantidade_t: 10, fornecedor_nome: null },
      ],
      [],
      12
    );
    const bucket = rows.find((r) => r.mes === atual);
    expect(bucket?.recebidoTotalT).toBe(190);
    expect(bucket?.recebidoPorFornecedor).toEqual([
      { fornecedorNome: "Ipiranga", quantidadeT: 30 },
      { fornecedorNome: "Petrobras", quantidadeT: 150 },
      { fornecedorNome: "Sem fornecedor", quantidadeT: 10 },
    ]);
  });

  it("calcula consumido teórico (teor_ligante_alvo) e medido (teor_ligante_aferido) independentemente", () => {
    const atual = chaveMesAtual();
    const rows = agregarRelatorioCap(
      [],
      [
        // teórico: 100 * 5/100 = 5; medido: sem aferição, não conta
        { data_usinagem: `${atual}-05`, quantidade_usinada_t: 100, teor_ligante_alvo: 5, teor_ligante_aferido: null },
        // teórico: 200 * 5/100 = 10; medido: 200 * 4.5/100 = 9
        { data_usinagem: `${atual}-10`, quantidade_usinada_t: 200, teor_ligante_alvo: 5, teor_ligante_aferido: 4.5 },
      ],
      12
    );
    const bucket = rows.find((r) => r.mes === atual);
    expect(bucket?.consumidoT).toBeCloseTo(15);
    expect(bucket?.medidoT).toBeCloseTo(9);
  });

  it("medido fica null no mês sem nenhum lote aferido, mesmo com consumido teórico > 0", () => {
    const atual = chaveMesAtual();
    const rows = agregarRelatorioCap(
      [],
      [{ data_usinagem: `${atual}-05`, quantidade_usinada_t: 100, teor_ligante_alvo: 5, teor_ligante_aferido: null }],
      12
    );
    const bucket = rows.find((r) => r.mes === atual);
    expect(bucket?.consumidoT).toBeCloseTo(5);
    expect(bucket?.medidoT).toBeNull();
  });

  it("soma numeric vindo como string (Postgrest) e ignora rows fora da janela", () => {
    const atual = chaveMesAtual();
    const fora = chaveMesAtras(13);
    const rows = agregarRelatorioCap(
      [{ data_nf: `${fora}-05`, quantidade_t: 999, fornecedor_nome: "Fora" }],
      [
        { data_usinagem: `${atual}-05`, quantidade_usinada_t: "100.5", teor_ligante_alvo: "5", teor_ligante_aferido: "4" },
        { data_usinagem: `${fora}-05`, quantidade_usinada_t: 999, teor_ligante_alvo: 5, teor_ligante_aferido: 5 },
      ],
      12
    );
    expect(rows).toHaveLength(12);
    expect(rows.find((r) => r.mes === fora)).toBeUndefined();
    const bucket = rows.find((r) => r.mes === atual);
    expect(bucket?.consumidoT).toBeCloseTo(5.025);
    expect(bucket?.medidoT).toBeCloseTo(4.02);
  });
});
