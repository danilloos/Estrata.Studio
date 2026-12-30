import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: vi.fn() }));
vi.mock("@/lib/sondagem/anexo", () => ({ BUCKET_SONDAGEM_ANEXOS: "x", validarArquivoAnexo: vi.fn() }));

import { exigeFoto, SITUACOES_PECA } from "@/lib/domain/testemunho/recebimento";
import { MOTIVO_ENVIO_MAX, OBSERVACAO_MAX } from "@/lib/domain/testemunho/envio";
import { FRASES_MUDANCA } from "@/lib/testemunho/envio";
import { FRASES_RECEBIMENTO } from "@/lib/testemunho/recebimento";
import { MIGRATIONS_DIR } from "./base_sql";

/** 0245: a tela e o banco usam a mesma lista de situações, os mesmos limites e as mesmas frases de recusa. */
const ler = (n: string) => readFileSync(join(MIGRATIONS_DIR, readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith(n))!), "utf8");
const sql = ler("0245_");

describe("paridade com a migration 0245", () => {
  it("situações da peça", () => {
    const lista = /testemunho_recebimento_situacao_check check \(situacao in \(([^)]+)\)\)/.exec(sql)![1];
    expect([...lista.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])).toEqual([...SITUACOES_PECA]);
    expect(SITUACOES_PECA.filter((s) => !exigeFoto(s))).toEqual(["integra", "nao_chegou"]);
  });

  it("limites de texto", () => {
    expect(sql).toContain(`char_length(p_observacao) > ${OBSERVACAO_MAX}`);
    expect(sql).toContain(`char_length(v_motivo) > ${MOTIVO_ENVIO_MAX}`);
  });

  it("toda frase que a tela reconhece é escrita pelo banco", () => {
    for (const [inicio] of FRASES_RECEBIMENTO) expect(sql).toContain(`'${inicio}`);
    const cancelarERetirar = ler("0244_") + sql;
    for (const [inicio] of FRASES_MUDANCA) expect(cancelarERetirar).toContain(`'${inicio}`);
    expect(FRASES_MUDANCA.filter(([i]) => i.startsWith("O laboratório já começou"))).toHaveLength(2);
  });
});
