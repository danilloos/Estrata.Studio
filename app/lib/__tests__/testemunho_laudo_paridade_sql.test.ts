import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: vi.fn() }));

import { ensaioConcluido, MOTIVO_EVENTO_MAX, TIPOS_EVENTO } from "@/lib/domain/testemunho/laudo";
import { FRASES_CAMADA, FRASES_DECISAO } from "@/lib/testemunho/eventos";
import { MIGRATIONS_DIR } from "./base_sql";

/** 0246: a tela e o banco usam a mesma lista de tipos, o mesmo limite, as mesmas frases e a mesma regra de ensaio concluído. */
const sql = readFileSync(join(MIGRATIONS_DIR, readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith("0246_"))!), "utf8");

describe("paridade com a migration 0246", () => {
  it("tipos de evento", () => {
    const lista = /testemunho_evento_tipo_check check \(tipo in \(([^)]+)\)\)/.exec(sql)![1];
    expect([...lista.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])).toEqual([...TIPOS_EVENTO]);
  });

  it("limite do motivo", () => {
    expect(sql).toContain(`char_length(motivo) <= ${MOTIVO_EVENTO_MAX}`);
    expect(sql).toContain(`char_length(v_motivo) > ${MOTIVO_EVENTO_MAX}`);
  });

  it("toda frase que a tela reconhece é escrita pelo banco", () => {
    for (const [inicio] of [...FRASES_DECISAO, ...FRASES_CAMADA]) expect(sql).toContain(`'${inicio}`);
  });

  it("ensaio concluído: aprovado, reprovado ou sem parecer com valor", () => {
    expect(sql).toContain("(e.parecer::text in ('aprovado', 'reprovado') or (e.parecer is null and coalesce(e.resultado ->> 'valor', '') <> ''))");
    expect(ensaioConcluido({ parecer: null, resultado_valor: 1 })).toBe(true);
  });
});
