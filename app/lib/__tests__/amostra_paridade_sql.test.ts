import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: vi.fn() }));
vi.mock("@/lib/sondagem/anexo", () => ({ BUCKET_SONDAGEM_ANEXOS: "x", validarArquivoAnexo: vi.fn() }));

import {
  AMOSTRAS_POR_ENVIO,
  CHEGADAS,
  CURTO_MAX,
  DECISOES_AMOSTRA,
  ENSAIOS_DO_MATERIAL,
  exigeAmostra,
  exigeFoto,
  LONGO_MAX,
  MASSA_MAX_KG,
  MATERIAIS_AMOSTRA,
  materialDaFicha,
  ORIGENS_DO_MATERIAL,
  SITUACOES_AMOSTRA,
} from "@/lib/domain/amostra/amostra";
import { FRASES_AMOSTRA } from "@/lib/amostra_campo/recusa";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { MIGRATIONS_DIR } from "./base_sql";

/** 0254: a tela e o banco usam as mesmas listas, os mesmos limites e as mesmas frases de recusa. */
const sql = readFileSync(join(MIGRATIONS_DIR, readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith("0254_"))!), "utf8");
const termos = (texto: string) => [...texto.matchAll(/'([A-Za-z0-9_]+)'/g)].map((m) => m[1]);

describe("paridade com a migration 0254", () => {
  it("materiais e origens", () => {
    const bloco = /amostra_campo_origem_check check \(case material([\s\S]+?)else false end\)/.exec(sql)![1];
    const doBanco = Object.fromEntries([...bloco.matchAll(/when '([a-z_]+)' then origem in \(([^)]+)\)/g)].map((m) => [m[1], termos(m[2])]));
    expect(Object.keys(doBanco)).toEqual([...MATERIAIS_AMOSTRA]);
    expect(doBanco).toEqual(ORIGENS_DO_MATERIAL);
  });

  it("ensaio e material, e quem exige amostra", () => {
    const corpo = /function public\.fn_amostra_material_da_ficha[\s\S]+?\$\$([\s\S]+?)\$\$/.exec(sql)![1];
    const doBanco = Object.fromEntries([...corpo.matchAll(/p_fe in \(([^)]+)\) then '([a-z_]+)'/g)].map((m) => [m[2], termos(m[1])]));
    for (const m of MATERIAIS_AMOSTRA) expect([...ENSAIOS_DO_MATERIAL[m]].sort()).toEqual([...doBanco[m]].sort());
    expect(sql).toContain("v_material is not null and new.fe_code <> 'FE36'");
    for (const fe of Object.keys(FICHA_CATALOG)) expect(exigeAmostra(fe)).toBe(materialDaFicha(fe) !== null && fe !== "FE36");
    for (const fe of Object.values(ENSAIOS_DO_MATERIAL).flat()) expect(FICHA_CATALOG).toHaveProperty(fe);
  });

  it("chegada, decisão e situação", () => {
    expect(termos(/amostra_recebimento_situacao_check check \(situacao in \(([^)]+)\)\)/.exec(sql)![1])).toEqual([...CHEGADAS]);
    expect(CHEGADAS.filter((s) => !exigeFoto(s))).toEqual(["em_ordem"]);
    expect(termos(/\(decisao in \(([^)]+)\)/.exec(sql)![1])).toEqual([...DECISOES_AMOSTRA]);
    const visao = /case when a\.cancelada_em is not null then([\s\S]+?)end as situacao/.exec(sql)![0];
    expect(new Set([...visao.matchAll(/(?:then|else) '([a-z_]+)'/g)].map((m) => m[1]))).toEqual(new Set(SITUACOES_AMOSTRA));
  });

  it("limites", () => {
    expect(sql).toContain(`char_length(v_local) > ${CURTO_MAX}`);
    expect(sql).toContain(`char_length(p_transportado_por) > ${CURTO_MAX}`);
    expect(sql).toContain(`char_length(p_observacao) > ${LONGO_MAX}`);
    expect(sql).toContain(`char_length(p_motivo) > ${LONGO_MAX}`);
    expect(sql).toContain(`v_massa > ${MASSA_MAX_KG}`);
    expect(sql).toContain(`v_total not between 1 and ${AMOSTRAS_POR_ENVIO}`);
  });

  it("toda frase que a tela reconhece é escrita pelo banco", () => {
    expect(FRASES_AMOSTRA.length).toBeGreaterThan(0);
    for (const inicio of FRASES_AMOSTRA) expect(sql).toContain(`raise exception '${inicio}`);
  });

  it("toda recusa por regra tem frase reconhecida pela tela", () => {
    const doBanco = [...sql.matchAll(/raise exception '([^']+)'[^;]*errcode = '(23514|23505|23503|42501)'/g)].map((m) => m[1]);
    const semTela = doBanco.filter((f) => !f.startsWith("O registro de chegada não se altera") && !FRASES_AMOSTRA.some((i) => f.startsWith(i)));
    expect(semTela).toEqual([]);
  });
});
