/**
 * Paridade TypeScript × banco da localização da saída de carga: lista do CHECK, raio, precisão e
 * prefixo do comentário de ocorrência.
 */
import { describe, it, expect } from "vitest";
import { GPS_PRECISAO_ACEITA_MAX_M, LOCALIZACAO_PRECISAO_MAX_M, LOCALIZACAO_RAIO_M, LOCALIZACAO_STATUS } from "@/lib/carga/status";
import { GPS_SCHEMA } from "@/lib/carga/schema";
import { PREFIXO_OCORRENCIA_LOCALIZACAO } from "@/lib/tarefa/nc/ocorrencias";
import { baseSql, literaisDaRestricao } from "./base_sql";

const SQL = baseSql();

describe("localização da saída TypeScript × banco", () => {
  it("lista do CHECK", () => {
    expect([...LOCALIZACAO_STATUS].sort()).toEqual(literaisDaRestricao("saida_carga_localizacao_check").sort());
  });
  it("raio e precisão", () => {
    expect(SQL).toContain(`when v_dist > ${LOCALIZACAO_RAIO_M} then 'fora'`);
    expect(SQL).toContain(`v_prec > ${LOCALIZACAO_PRECISAO_MAX_M};`);
  });
  it("limite da precisão aceita (zod = banco)", () => {
    expect(SQL).toContain(`p_gps_precisao_m > ${GPS_PRECISAO_ACEITA_MAX_M})`);
    expect(GPS_SCHEMA.safeParse({ lat: 0, lng: 0, precisaoM: GPS_PRECISAO_ACEITA_MAX_M + 1 }).success).toBe(false);
    expect(GPS_SCHEMA.safeParse({ lat: 0, lng: 0, precisaoM: 0.03 }).success).toBe(true);
  });
  it("prefixo do comentário de ocorrência gerado pelo banco", () => {
    expect(SQL).toContain(`left('${PREFIXO_OCORRENCIA_LOCALIZACAO}' || v_fato`);
  });
});
