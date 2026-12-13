/**
 * Paridade TypeScript × banco (SEC-5 item 5): listas da descarga (status, localização, motivos de
 * pendência, bloqueios), raio de 500 m e o prefixo da ocorrência de localização.
 */
import { describe, it, expect } from "vitest";
import {
  DESCARGA_CONFERENCIA_MOTIVOS,
  DESCARGA_JANELA_CARGA_NAO_ENCONTRADA_H,
  DESCARGA_LOCALIZACAO,
  DESCARGA_MOTIVOS_BLOQUEIO,
  DESCARGA_RAIO_M,
  DESCARGA_STATUS,
  RECUSA_DESTINOS,
} from "@/lib/descarga/status";
import { PREFIXO_OCORRENCIA_LOCALIZACAO } from "@/lib/tarefa/nc/ocorrencias";
import { baseSql, linhaDaRestricao, literais, literaisDaRestricao } from "./base_sql";

const SQL = baseSql();

describe("descarga TypeScript × banco", () => {
  it("status", () => {
    expect([...DESCARGA_STATUS].sort()).toEqual(literaisDaRestricao("descarga_carga_status_check").sort());
  });
  it("localização", () => {
    expect([...DESCARGA_LOCALIZACAO].sort()).toEqual(literaisDaRestricao("descarga_carga_localizacao_check").sort());
  });
  it("motivos de pendência", () => {
    const linha = linhaDaRestricao("descarga_carga_motivos_ck");
    const lista = linha.slice(linha.indexOf("<@ ARRAY["));
    expect([...DESCARGA_CONFERENCIA_MOTIVOS].sort()).toEqual(literais(lista).sort());
  });
  it("a lista de motivos conhece o motivo periodo_fechado", () => {
    expect(linhaDaRestricao("descarga_carga_motivos_ck")).toContain("'periodo_fechado'");
  });
  it("bloqueios (carga retida, cancelada, já descarregada) iguais nas funções", () => {
    const esperado = `array[${DESCARGA_MOTIVOS_BLOQUEIO.map((m) => `'${m}'`).join(",")}]`;
    expect(SQL.split(esperado).length - 1).toBeGreaterThanOrEqual(3);
  });
  it("destino da recusa", () => {
    expect([...RECUSA_DESTINOS].sort()).toEqual(literaisDaRestricao("descarga_carga_recusa_destino_check").sort());
  });
  it("janela de 24 h para aceitar a carga não encontrada", () => {
    expect(SQL).toContain(`p_enfileirada_em > now() - interval '${DESCARGA_JANELA_CARGA_NAO_ENCONTRADA_H} hours'`);
    expect(DESCARGA_CONFERENCIA_MOTIVOS).toContain("carga_nao_encontrada");
  });
  it("raio e prefixo da ocorrência", () => {
    expect(SQL).toContain(`when v_dist > ${DESCARGA_RAIO_M} then 'fora'`);
    expect(SQL).toContain(`left('${PREFIXO_OCORRENCIA_LOCALIZACAO}' || v_fato`);
  });
});
