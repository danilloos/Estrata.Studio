/**
 * Paridade TypeScript x banco das constantes da superfície topográfica (SEC-5 item 5).
 * A fonte é a migration `0215_superficie_terreno.sql`: mudou uma lista ou um limite lá, muda em `schema.ts` e aqui.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { MIGRATIONS_DIR, literais } from "../../../__tests__/base_sql";
import {
  SUPERFICIE_TIPOS,
  SUPERFICIE_ESTADOS,
  SUPERFICIE_FASES,
  SUPERFICIE_EVENTOS,
  SUPERFICIE_SRID_FAIXAS,
  SUPERFICIE_NOME_MAX,
  SUPERFICIE_DATUM_MAX,
  SUPERFICIE_ARQUIVO_NOME_MAX,
  SUPERFICIE_JUSTIFICATIVA_MIN,
  SUPERFICIE_JUSTIFICATIVA_MAX,
  BLOCO_FORMATO,
  BLOCO_LIMITES,
  LOTE_LIMITES,
  SUPERFICIE_SQLSTATE,
  sridDoFuso,
} from "../schema";

const SQL = readFileSync(join(MIGRATIONS_DIR, "0215_superficie_terreno.sql"), "utf8");

function restricao(nome: string): string {
  const i = SQL.indexOf(`constraint ${nome} `);
  if (i < 0) throw new Error(`Restrição ${nome} não achada na 0215`);
  const fim = SQL.indexOf("\n", i);
  return SQL.slice(i, fim);
}

function corpo(funcao: string): string {
  const i = SQL.indexOf(`function public.${funcao}(`);
  if (i < 0) throw new Error(`Função ${funcao} não achada na 0215`);
  const abre = SQL.indexOf("$$", i);
  return SQL.slice(i, SQL.indexOf("$$", abre + 2));
}

describe("superfície: listas TypeScript x 0215", () => {
  it("tipo", () => expect(literais(restricao("superficie_tipo_check"))).toEqual([...SUPERFICIE_TIPOS]));
  it("estado", () => expect(literais(restricao("superficie_estado_check"))).toEqual([...SUPERFICIE_ESTADOS]));
  it("fase do arquivo", () => expect(literais(restricao("superficie_arquivo_fase_check")).slice(0, 3)).toEqual([...SUPERFICIE_FASES]));
  it("tipo aceito na função de registro", () =>
    expect(literais(/p_tipo not in \(([^)]*)\)/.exec(corpo("superficie_registrar"))![1])).toEqual([...SUPERFICIE_TIPOS]));
  it("eventos de auditoria", () => {
    // 0215 mais o evento do descarte de arquivo parado (0219) e o do original conferido no armazenamento (0221).
    const sql0219 = readFileSync(join(MIGRATIONS_DIR, "0219_superficie_arquivo_descartar.sql"), "utf8");
    const sql0221 = readFileSync(join(MIGRATIONS_DIR, "0221_superficie_original_confirmado.sql"), "utf8");
    const achados = [...(SQL + sql0219 + sql0221).matchAll(/'evento', '([a-z_]+)'/g)].map((m) => m[1]);
    expect([...new Set(achados)].sort()).toEqual([...SUPERFICIE_EVENTOS].sort());
  });
});

describe("superfície: limites TypeScript x 0215", () => {
  it("faixas de SRID (SIRGAS 2000 UTM)", () => {
    const m = [...restricao("superficie_srid_check").matchAll(/between (\d+) and (\d+)/g)].map((x) => [Number(x[1]), Number(x[2])]);
    expect(m).toEqual(SUPERFICIE_SRID_FAIXAS.map((f) => [...f]));
  });
  it("SRID do fuso: sul e norte", () => {
    const f = corpo("superficie_registrar");
    expect(f).toContain("when 'S' then 31960 + p_fuso else 31954 + p_fuso");
    expect(sridDoFuso(23, "S")).toBe(31983);
    expect(sridDoFuso(22, "N")).toBe(31976);
  });
  it("tamanhos de texto", () => {
    expect(restricao("superficie_nome_check")).toContain(`between 1 and ${SUPERFICIE_NOME_MAX}`);
    expect(restricao("superficie_datum_check")).toContain(`between 1 and ${SUPERFICIE_DATUM_MAX}`);
    expect(restricao("superficie_arquivo_nome_check")).toContain(`between 1 and ${SUPERFICIE_ARQUIVO_NOME_MAX}`);
  });
  it("justificativa de 5 a 500", () => {
    const f = corpo("superficie_registrar");
    expect(f).toContain(`char_length(v_just) < ${SUPERFICIE_JUSTIFICATIVA_MIN}`);
    expect(f).toContain(`char_length(v_just) > ${SUPERFICIE_JUSTIFICATIVA_MAX}`);
  });
  it("formato do bloco SBL1", () => {
    expect(restricao("superficie_bloco_tamanho_check")).toContain(`octet_length(dados) = ${BLOCO_FORMATO.cabecalhoBytes} + ${BLOCO_FORMATO.bytesPorPonto} * n_pontos`);
    expect(restricao("superficie_bloco_n_check")).toContain(`between 1 and ${BLOCO_LIMITES.pontosPorParte}`);
    expect(restricao("superficie_bloco_indice_check")).toContain(`bn between 0 and ${BLOCO_LIMITES.indiceMax}`);
    expect(restricao("superficie_bloco_indice_check")).toContain(`parte between 0 and ${BLOCO_LIMITES.parteMax}`);
    expect(restricao("superficie_bloco_caixa_check")).toContain(`between 0 and ${BLOCO_LIMITES.coordenadaMax}`);
    const v = corpo("fn_superficie_validar_bloco");
    expect(v).toContain(`< ${BLOCO_FORMATO.cabecalhoBytes}`);
    expect(v).toContain(`'${BLOCO_FORMATO.assinaturaHex}'`);
    expect(v).toContain(`<> ${BLOCO_FORMATO.versao}`);
    expect(v).toContain(`> ${BLOCO_LIMITES.pontosPorParte}`);
    expect(v).toContain(`generate_series(0, ${BLOCO_FORMATO.celulas - 1})`);
  });
  it("limites do lote", () => {
    const f = corpo("superficie_blocos_gravar");
    expect(f).toContain(`> ${LOTE_LIMITES.blocosMax} then`);
    expect(f).toContain(`> ${LOTE_LIMITES.bytesMax} then`);
  });
});

describe("superfície: SQLSTATE usados na 0215", () => {
  it("só os códigos documentados", () => {
    const usados = new Set([...SQL.matchAll(/errcode = '([0-9A-Z]{5})'/g)].map((m) => m[1]));
    expect([...usados].sort()).toEqual(Object.values(SUPERFICIE_SQLSTATE).sort());
  });
});
