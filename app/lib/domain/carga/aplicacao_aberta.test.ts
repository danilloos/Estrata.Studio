import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  APLICACAO_ESQUECIDA_HORAS,
  aplicacaoEsquecida,
  aplicacaoEsquecidaParaGestor,
  horasAbertas,
  podeSomarNaAplicacao,
  separarAbertas,
} from "./aplicacao_aberta";

// DECISÃO-223 (fatia 4): aplicação aberta há mais de 12 horas é "esquecida" (só aviso, nunca fecha sozinha).
// "Agora" sempre vem por parâmetro (cálculo puro).
const ABERTA = "2026-12-15T20:00:00-03:00";
const em = (iso: string) => new Date(iso);

describe("aplicacaoEsquecida (limite de 12 horas)", () => {
  it("o limite é 12 horas", () => {
    expect(APLICACAO_ESQUECIDA_HORAS).toBe(12);
  });

  it("borda: 11 h 59 min 59 s não é esquecida; exatamente 12 h não é; 12 h e 1 s é", () => {
    expect(aplicacaoEsquecida(ABERTA, em("2026-12-16T07:59:59-03:00"))).toBe(false);
    expect(aplicacaoEsquecida(ABERTA, em("2026-12-16T08:00:00-03:00"))).toBe(false);
    expect(aplicacaoEsquecida(ABERTA, em("2026-12-16T08:00:01-03:00"))).toBe(true);
  });

  it("aberta agora ou 'no futuro' (relógio do celular adiantado) não é esquecida", () => {
    expect(aplicacaoEsquecida(ABERTA, em(ABERTA))).toBe(false);
    expect(aplicacaoEsquecida(ABERTA, em("2026-12-15T19:00:00-03:00"))).toBe(false);
  });

  it("aceita 'agora' como texto ISO (vem da página do servidor) e data inválida nunca avisa", () => {
    expect(aplicacaoEsquecida(ABERTA, "2026-12-17T08:00:00-03:00")).toBe(true);
    expect(aplicacaoEsquecida("nao-e-data", em("2026-12-17T08:00:00-03:00"))).toBe(false);
    expect(aplicacaoEsquecida(ABERTA, "nao-e-data")).toBe(false);
  });
});

describe("horasAbertas (texto 'Aberta há N horas')", () => {
  it("devolve o número inteiro de horas completas", () => {
    expect(horasAbertas(ABERTA, em("2026-12-16T08:30:00-03:00"))).toBe(12);
    expect(horasAbertas(ABERTA, em("2026-12-16T20:00:00-03:00"))).toBe(24);
    expect(horasAbertas(ABERTA, em("2026-12-18T20:00:00-03:00"))).toBe(72);
  });
  it("nunca negativo; data inválida = 0", () => {
    expect(horasAbertas(ABERTA, em("2026-12-15T10:00:00-03:00"))).toBe(0);
    expect(horasAbertas("x", em("2026-12-15T10:00:00-03:00"))).toBe(0);
  });
});

describe("aplicacaoEsquecidaParaGestor (no dia seguinte)", () => {
  it("só entra na lista do gestor depois de passar 12 h E de virar o dia (Brasília)", () => {
    // aberta às 06:00; às 19:00 do mesmo dia já passou 12 h, mas ainda é o mesmo dia: o gestor não vê
    expect(aplicacaoEsquecidaParaGestor("2026-12-15T06:00:00-03:00", em("2026-12-15T19:00:00-03:00"))).toBe(false);
    // no dia seguinte (00:30 do dia 16) = 18 h 30 min: vê
    expect(aplicacaoEsquecidaParaGestor("2026-12-15T06:00:00-03:00", em("2026-12-16T00:30:00-03:00"))).toBe(true);
  });
  it("virou o dia mas ainda não passou 12 h: o gestor não vê", () => {
    expect(aplicacaoEsquecidaParaGestor("2026-12-15T23:00:00-03:00", em("2026-12-16T05:00:00-03:00"))).toBe(false);
    expect(aplicacaoEsquecidaParaGestor("2026-12-15T23:00:00-03:00", em("2026-12-16T11:00:01-03:00"))).toBe(true);
  });
  it("usa o dia de Brasília, não o do servidor (UTC)", () => {
    // 22:00 de Brasília do dia 15 = 01:00 UTC do dia 16; aberta 'no mesmo dia UTC' e dia 15 em Brasília
    expect(aplicacaoEsquecidaParaGestor("2026-12-15T22:00:00-03:00", em("2026-12-16T11:30:00-03:00"))).toBe(true);
    expect(aplicacaoEsquecidaParaGestor("2026-12-16T01:00:00-03:00", em("2026-12-16T13:30:00-03:00"))).toBe(false);
  });
});

describe("podeSomarNaAplicacao (espelha o banco: mesmo dia, ou outro dia do mesmo mês e do próprio apontador)", () => {
  const ctx = { hoje: "2026-12-16", usuarioId: "u1" };
  it("aplicação de hoje vale para qualquer apontador", () => {
    expect(podeSomarNaAplicacao({ data: "2026-12-16", criadoPor: "u2" }, ctx)).toBe(true);
    expect(podeSomarNaAplicacao({ data: undefined, criadoPor: null }, ctx)).toBe(true);
  });
  it("de ontem (mesmo mês): só do próprio apontador", () => {
    expect(podeSomarNaAplicacao({ data: "2026-12-15", criadoPor: "u1" }, ctx)).toBe(true);
    expect(podeSomarNaAplicacao({ data: "2026-12-15", criadoPor: "u2" }, ctx)).toBe(false);
    expect(podeSomarNaAplicacao({ data: "2026-12-15", criadoPor: null }, ctx)).toBe(false);
  });
  it("de outro mês nunca (outro período de medição), nem a do próprio apontador", () => {
    expect(podeSomarNaAplicacao({ data: "2026-11-30", criadoPor: "u1" }, ctx)).toBe(false);
    expect(podeSomarNaAplicacao({ data: "2025-12-16", criadoPor: "u1" }, ctx)).toBe(false);
  });
  it("virada de mês: 31/12 aberta, 01/01 é outro mês", () => {
    expect(podeSomarNaAplicacao({ data: "2026-12-31", criadoPor: "u1" }, { hoje: "2027-01-01", usuarioId: "u1" })).toBe(false);
    expect(podeSomarNaAplicacao({ data: "2026-12-30", criadoPor: "u1" }, { hoje: "2026-12-31", usuarioId: "u1" })).toBe(true);
  });
  it("sem usuário conhecido, só a de hoje", () => {
    expect(podeSomarNaAplicacao({ data: "2026-12-15", criadoPor: "u1" }, { hoje: "2026-12-16", usuarioId: undefined })).toBe(false);
  });
});

describe("separarAbertas", () => {
  const ctx = { hoje: "2026-12-16", usuarioId: "u1" };
  const a = (id: string, data: string, criadoPor: string) => ({ id, data, criadoPor });
  it("separa as que o apontador soma das que só pode fechar, mantendo a ordem", () => {
    const r = separarAbertas(
      [a("1", "2026-11-20", "u1"), a("2", "2026-12-14", "u2"), a("3", "2026-12-15", "u1"), a("4", "2026-12-16", "u2")],
      ctx,
    );
    expect(r.somaveis.map((x) => x.id)).toEqual(["3", "4"]);
    expect(r.outras.map((x) => x.id)).toEqual(["1", "2"]);
  });
});

// A regra do mês e do dono mora também no SQL (0200); este teste trava as duas pontas juntas (mesmo padrão dos testes de paridade).
describe("paridade com a migration 0200", () => {
  const sql = readFileSync(join(__dirname, "..", "..", "..", "..", "db", "migrations", "0200_aplicacao_aberta_de_outro_dia.sql"), "utf8");
  it("o banco compara o MÊS da aplicação com o do dia e exige o dono quando o dia é outro", () => {
    expect(sql).toMatch(/date_trunc\('month', a\.data_aplicacao::timestamp\) = date_trunc\('month', p_dia::timestamp\)\s+and a\.criado_por = auth\.uid\(\)/);
    expect(sql).toMatch(/date_trunc\('month', v_ap\.data_aplicacao::timestamp\) <> date_trunc\('month', v_dia::timestamp\)/);
    expect(sql).toMatch(/v_ap\.criado_por is distinct from v_uid/);
  });
  it("o limite de 12 horas NÃO mora no banco (só aviso no app: nada fecha sozinho)", () => {
    expect(sql).not.toMatch(/interval '12 hours'/);
    expect(sql).not.toMatch(/fechada_em\s*=\s*now\(\)/);
  });
});
