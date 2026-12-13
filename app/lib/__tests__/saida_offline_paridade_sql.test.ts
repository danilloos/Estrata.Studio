/**
 * Paridade TypeScript × banco da saída de carga sem internet: motivos da pendência, situação da conferência,
 * origem e decisões do gestor.
 */
import { describe, it, expect } from "vitest";
import { CONFERENCIA_DECISOES, CONFERENCIA_MOTIVOS, CONFERENCIA_STATUS, SAIDA_ORIGENS } from "@/lib/carga/status";
import { baseSql, linhaDaRestricao, literais, literaisDaRestricao } from "./base_sql";

describe("saída sem internet TypeScript × banco", () => {
  it("motivos da pendência (CHECK)", () => {
    const linha = linhaDaRestricao("saida_carga_conferencia_motivos_check");
    expect(literais(linha.slice(linha.indexOf("<@ ARRAY["))).sort()).toEqual([...CONFERENCIA_MOTIVOS].sort());
  });
  it("situação da conferência (CHECK)", () => {
    expect(literaisDaRestricao("saida_carga_conferencia_status_check").sort()).toEqual([...CONFERENCIA_STATUS].sort());
  });
  it("origem da saída (CHECK)", () => {
    expect(literaisDaRestricao("saida_carga_origem_check").sort()).toEqual([...SAIDA_ORIGENS].sort());
  });
  it("decisões do gestor", () => {
    const m = /p_decisao not in \(([^)]*)\)/.exec(baseSql());
    expect(m).not.toBeNull();
    expect(literais((m as RegExpExecArray)[1]).sort()).toEqual([...CONFERENCIA_DECISOES].sort());
  });
});
