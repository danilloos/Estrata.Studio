/**
 * Paridade TypeScript × banco da lista de faixa de rolamento: a constante `TRECHO_FAIXAS` é a lista das
 * três restrições (`trecho`, `saida_carga`, `descarga_carga`), na definição mais recente das migrations.
 */
import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TRECHO_FAIXAS } from "@/lib/trecho/status";
import { linhaMaisRecenteDaRestricao, literaisMaisRecentesDaRestricao } from "./restricao_recente";

describe("faixa de rolamento TypeScript × banco", () => {
  it.each(["trecho_faixa_check", "saida_carga_faixa_check", "descarga_carga_faixa_check"])("%s = TRECHO_FAIXAS", (nome) => {
    expect(literaisMaisRecentesDaRestricao(nome).sort()).toEqual([...TRECHO_FAIXAS].sort());
  });

  it("fatia 3: a lista de faixas da aplicação (aplicacao_cbuq_faixas_check) = TRECHO_FAIXAS", () => {
    expect(literaisMaisRecentesDaRestricao("aplicacao_cbuq_faixas_check").sort()).toEqual([...TRECHO_FAIXAS].sort());
  });

  it("as três restrições só aceitam os códigos numerados", () => {
    expect([...TRECHO_FAIXAS]).toEqual(["faixa_1", "faixa_2", "faixa_3", "acostamento", "central"]);
  });
});

describe("linhaMaisRecenteDaRestricao", () => {
  it("a migration de número maior vence a anterior", () => {
    const dir = mkdtempSync(join(tmpdir(), "restricao-"));
    writeFileSync(join(dir, "0001_base.sql"), "    CONSTRAINT x_check CHECK ((v = ANY (ARRAY['a'::text, 'b'::text]))),\n");
    writeFileSync(join(dir, "0300_troca.sql"), "alter table t add constraint x_check check (v in ('c', 'd'));\n");
    const r = linhaMaisRecenteDaRestricao("x_check", dir);
    expect(r.arquivo).toBe("0300_troca.sql");
    expect(literaisMaisRecentesDaRestricao("x_check", dir)).toEqual(["c", "d"]);
  });
});
