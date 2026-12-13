/**
 * T-49 — resolução da janela temporal do /mapas.
 *
 * A invariante que estes testes protegem: `resolverJanela` SEMPRE devolve
 * `inicio` e `fim` preenchidos. É isso que garante que nenhuma das 7 queries
 * analíticas volte a buscar ilimitado — se um dia alguém fizer `inicio`
 * opcional de novo, o `.gte()` some e a página volta a puxar o histórico
 * inteiro sem erro nenhum (o modo de falha original: silencioso).
 */

import { describe, it, expect } from "vitest";
import {
  JANELA_MAXIMA_MESES,
  JANELA_PADRAO_DIAS,
  fimExclusivo,
  normalizarDia,
  resolverJanela,
} from "../janela";

const HOJE = "2026-09-13";

describe("resolverJanela", () => {
  it("sem filtro nenhum, usa os últimos 90 dias terminando hoje", () => {
    const j = resolverJanela({ inicio: null, fim: null }, HOJE);

    expect(j.fim).toBe(HOJE);
    expect(j.inicio).toBe("2026-06-15"); // 90 dias antes
    expect(j.truncada).toBe(false);
  });

  it("nunca devolve janela aberta — inicio e fim sempre preenchidos", () => {
    for (const filtro of [
      { inicio: null, fim: null },
      { inicio: "2026-01-01", fim: null },
      { inicio: null, fim: "2026-05-05" },
      { inicio: "lixo", fim: "tambem lixo" },
    ]) {
      const j = resolverJanela(filtro, HOJE);
      expect(j.inicio).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(j.fim).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("respeita um range explícito dentro do teto", () => {
    const j = resolverJanela({ inicio: "2026-08-01", fim: "2026-08-31" }, HOJE);

    expect(j).toEqual({ inicio: "2026-08-01", fim: "2026-08-31", truncada: false });
  });

  it('recorta no teto de 24 meses e marca truncada ("Tudo" deixa de ser infinito)', () => {
    const j = resolverJanela({ inicio: "2015-01-01", fim: HOJE }, HOJE);

    expect(j.inicio).toBe("2024-09-13");
    expect(j.fim).toBe(HOJE);
    expect(j.truncada).toBe(true);
  });

  it("janela invertida vira o dia do fim, não um range vazio silencioso", () => {
    const j = resolverJanela({ inicio: "2026-09-30", fim: "2026-09-01" }, HOJE);

    expect(j).toEqual({ inicio: "2026-09-01", fim: "2026-09-01", truncada: false });
  });

  it("sem inicio, ancora os 90 dias no fim pedido — não em hoje", () => {
    const j = resolverJanela({ inicio: null, fim: "2026-03-31" }, HOJE);

    expect(j.fim).toBe("2026-03-31");
    expect(j.inicio).toBe("2025-12-31");
  });

  it("as constantes são as que a UI anuncia", () => {
    expect(JANELA_PADRAO_DIAS).toBe(90);
    expect(JANELA_MAXIMA_MESES).toBe(24);
  });
});

describe("normalizarDia", () => {
  it("aceita data ISO real", () => {
    expect(normalizarDia("2026-09-13")).toBe("2026-09-13");
  });

  it("rejeita entrada não confiável vinda da searchParam", () => {
    for (const lixo of ["", null, undefined, "13/09/2026", "2026-9-3", "';drop table", "2026-09-13T10:00:00Z"]) {
      expect(normalizarDia(lixo)).toBeNull();
    }
  });

  it("rejeita data inexistente que o Date normalizaria em silêncio", () => {
    // `new Date(2026, 1, 31)` vira 03/03 — sem a checagem de ida-e-volta isso
    // viraria um filtro com um dia que o usuário nunca pediu.
    expect(normalizarDia("2026-02-31")).toBeNull();
    expect(normalizarDia("2026-13-01")).toBeNull();
  });
});

describe("fimExclusivo", () => {
  it("devolve o dia seguinte, para `lt` em coluna timestamptz", () => {
    // `lte('criado_em', '2026-09-13')` compara contra 00:00 e perderia o dia.
    expect(fimExclusivo({ inicio: "2026-09-01", fim: "2026-09-13", truncada: false }))
      .toBe("2026-09-14");
  });

  it("atravessa virada de mês e de ano", () => {
    expect(fimExclusivo({ inicio: "2026-01-01", fim: "2026-01-31", truncada: false }))
      .toBe("2026-02-01");
    expect(fimExclusivo({ inicio: "2026-01-01", fim: "2026-12-31", truncada: false }))
      .toBe("2027-01-01");
  });
});
