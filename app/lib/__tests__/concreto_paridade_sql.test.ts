import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { MIGRATIONS_DIR } from "./base_sql";
import {
  FE_CODES_CONCRETO,
  IDADE_MAX_DIAS,
  MAX_CILINDROS_POR_MOLDAGEM,
  NOTA_MAX,
  OBSERVACAO_MAX,
  PECA_MAX,
  POSICOES_FICHA,
  STATUS_FICHA_ABERTA,
  STATUS_FICHA_TRAVA_LIGACAO,
} from "@/lib/domain/concreto/moldagem";

/**
 * 0234: moldagem de concreto e cilindros. As listas e os limites do TypeScript são os do banco; a migration mais
 * recente que fala de `concreto_moldagem` é a fonte (modelo: `status_paridade_sql.test.ts`). A regra por papel é provada
 * em banco (suíte de acesso, casos C1470 em diante); aqui, os números e as listas.
 */
const arquivo = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .reverse()
  .find((f) => readFileSync(join(MIGRATIONS_DIR, f), "utf8").includes("create table public.concreto_moldagem"));
const sql = arquivo ? readFileSync(join(MIGRATIONS_DIR, arquivo), "utf8") : "";

const lista = (itens: readonly string[]) => itens.map((i) => `'${i}'`).join(", ");

describe("migration da moldagem de concreto", () => {
  it("existe e é a 0234", () => {
    expect(arquivo).toBe("0234_concreto_moldagem.sql");
  });

  it("limites de tamanho e de quantidade são os do banco", () => {
    expect(sql).toContain(`char_length(peca_concretada) <= ${PECA_MAX}`);
    expect(sql).toContain(`char_length(nota_fiscal) <= ${NOTA_MAX}`);
    expect(sql).toContain(`char_length(observacao) <= ${OBSERVACAO_MAX}`);
    expect(sql).toContain(`idade_prevista_dias <= ${IDADE_MAX_DIAS}`);
    expect(sql).toContain(`p_idades) > ${MAX_CILINDROS_POR_MOLDAGEM}`);
    expect(sql).toContain(`>= ${MAX_CILINDROS_POR_MOLDAGEM}`);
  });

  it("posições da ficha e tipos de ficha aceitos", () => {
    expect(sql).toContain(`ficha_posicao in (${lista(POSICOES_FICHA)})`);
    expect(sql).toContain(`fe_code in (${lista(FE_CODES_CONCRETO)})`);
  });

  it("status da ficha: aberta aceita ligação, validada, reprovada e repetida travam", () => {
    expect(sql).toContain(`status in (${lista(STATUS_FICHA_ABERTA)})`);
    expect(sql).toContain(`status in (${lista(STATUS_FICHA_TRAVA_LIGACAO)})`);
  });

  it("o prefixo do código é CPC (e a peça da pista, CP, não é tocada)", () => {
    expect(sql).toContain("'CPC-'");
    expect(sql).not.toMatch(/update public\.sondagem|alter table public\.sondagem/);
  });

  it("toda função tem search_path fixo; nenhuma deixa execute para public ou anon", () => {
    const funcoes = [...sql.matchAll(/create (?:or replace )?function public\.(\w+)\(/g)].map((m) => m[1]);
    expect(funcoes.length).toBeGreaterThanOrEqual(6);
    for (const f of funcoes) {
      const inicio = sql.indexOf(`function public.${f}(`);
      const corpo = sql.slice(inicio, sql.indexOf("$$;", sql.indexOf("$$", inicio) + 2));
      expect(corpo, f).toMatch(/set search_path to/);
      expect(sql, f).toMatch(new RegExp(`revoke all on function public\\.${f}\\([^)]*\\) from public, anon`));
    }
  });
});
