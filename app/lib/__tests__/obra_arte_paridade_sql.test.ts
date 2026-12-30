/**
 * Paridade TypeScript × banco da lista de tipos de obra de arte (SEC-5 item 5). A tabela `obra_arte` nasce na migration 0213; o teste lê o arquivo dela.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TIPOS_OBRA_ARTE, TIPO_OBRA_ARTE_ROTULO } from "@/lib/cadastro/status";
import { TIPOS_OBRA_QUE_INTERROMPEM } from "@/lib/domain/cadastro/perfil_obras";
import { MIGRATIONS_DIR, literais } from "./base_sql";

const sql = readFileSync(join(MIGRATIONS_DIR, "0213_eixo_encerrado_km_snv.sql"), "utf8");

/** Os literais da restrição `constraint obra_arte_tipo_check check (...)`, escrita numa linha só na migration. */
function tiposNoBanco(): string[] {
  const linha = sql.split("\n").find((l) => l.includes("constraint obra_arte_tipo_check check"));
  if (!linha) throw new Error("Restrição obra_arte_tipo_check não encontrada na 0213");
  return literais(linha);
}

describe("obra de arte: lista TypeScript × banco", () => {
  it("obra_arte.tipo", () => {
    expect([...TIPOS_OBRA_ARTE].sort()).toEqual(tiposNoBanco().sort());
  });

  it("a função de gravação aceita os mesmos tipos", () => {
    const linha = sql.split("\n").find((l) => l.includes("tipo tem de ser ponte, viaduto ou passarela"));
    if (!linha) throw new Error("Validação do tipo não encontrada em cadastro_obras_arte_gravar");
    expect([...TIPOS_OBRA_ARTE].sort()).toEqual(literais(linha.slice(linha.indexOf("not in"))).sort());
  });

  it("todo tipo tem rótulo", () => {
    expect(Object.keys(TIPO_OBRA_ARTE_ROTULO).sort()).toEqual([...TIPOS_OBRA_ARTE].sort());
  });

  it("os tipos que interrompem a linha do terreno são da lista", () => {
    for (const t of TIPOS_OBRA_QUE_INTERROMPEM) expect(TIPOS_OBRA_ARTE).toContain(t);
  });
});
