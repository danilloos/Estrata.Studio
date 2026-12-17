/**
 * Paridade TypeScript × banco das listas do Cadastro Rodoviário (SEC-5 item 5).
 * As tabelas nascem na migration 0204; o teste lê o arquivo dela.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CENARIOS,
  LADOS_EIXO,
  SENTIDOS_EIXO,
  TIPOS_DISPOSITIVO,
  TIPOS_EIXO,
  VERSAO_SNV,
} from "@/lib/cadastro/status";
import { MIGRATIONS_DIR, literais } from "./base_sql";

const arquivo = readdirSync(MIGRATIONS_DIR).find((f) => /^0204_cadastro_eixo\.sql$/.test(f));
const sql = (): string => {
  if (!arquivo) throw new Error("0204_cadastro_eixo.sql não existe");
  return readFileSync(join(MIGRATIONS_DIR, arquivo), "utf8");
};

/** Os literais da restrição `constraint <nome> check (...)`, escrita numa linha só na migration. */
function restricao(nome: string): string[] {
  const linha = sql()
    .split("\n")
    .find((l) => l.includes(`constraint ${nome} check`));
  if (!linha) throw new Error(`Restrição ${nome} não encontrada na 0204`);
  return literais(linha);
}

const CASOS: [string, readonly string[], () => string[]][] = [
  ["eixo.tipo", TIPOS_EIXO, () => restricao("eixo_tipo_check")],
  ["eixo.cenario", CENARIOS, () => restricao("eixo_cenario_check")],
  ["eixo.sentido", SENTIDOS_EIXO, () => restricao("eixo_sentido_check")],
  ["eixo.lado", LADOS_EIXO, () => restricao("eixo_lado_check")],
  ["dispositivo.tipo", TIPOS_DISPOSITIVO, () => restricao("dispositivo_tipo_check")],
  ["eixo_snv.versao_snv", [VERSAO_SNV], () => restricao("eixo_snv_versao_check")],
];

describe("cadastro: lista TypeScript × banco", () => {
  it.each(CASOS)("%s", (_nome, ts, doBanco) => {
    expect([...ts].sort()).toEqual(doBanco().sort());
  });

  it("a migration 0204 existe", () => {
    expect(arquivo).toBeDefined();
  });
});
