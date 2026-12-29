import { describe, it, expect } from "vitest";
import { CONSISTENCIAS, abasPorTipo, TIPOS_SONDAGEM, CRITERIOS_PARALISACAO } from "../nbr6484";
import { UNIDADES_PADRAO } from "../unidades";
import { COTA_ORIGEM_ROTULO, KM_ORIGEM_ROTULO } from "@/lib/sondagem/status";
import { literaisDaRestricao } from "@/lib/__tests__/base_sql";
import { literaisMaisRecentesDaRestricao } from "@/lib/__tests__/restricao_recente";

describe("NBR 6484 / catálogo", () => {
  it("abas por tipo: SPT tem spt e NA; rotativa tem manobras; pavimento não tem spt", () => {
    expect(abasPorTipo("spt")).toContain("spt");
    expect(abasPorTipo("rotativa")).toContain("manobras");
    expect(abasPorTipo("pavimento")).not.toContain("spt");
    for (const t of TIPOS_SONDAGEM) expect(abasPorTipo(t)).toEqual(expect.arrayContaining(["localizacao", "camadas", "anexos"]));
  });
  it("unidades-padrão: códigos únicos, ordem estritamente crescente, cor hex", () => {
    const codigos = UNIDADES_PADRAO.map((u) => u.codigo);
    expect(new Set(codigos).size).toBe(codigos.length);
    UNIDADES_PADRAO.forEach((u, i) => { if (i) expect(u.ordem).toBeGreaterThan(UNIDADES_PADRAO[i - 1].ordem); });
    UNIDADES_PADRAO.forEach((u) => expect(u.cor_hex).toMatch(/^#[0-9a-f]{6}$/i));
  });
});

describe("enums TS == CHECKs do banco (sondagem)", () => {
  it("tipo de sondagem", () => {
    expect([...TIPOS_SONDAGEM].sort()).toEqual(literaisMaisRecentesDaRestricao("sondagem_tipo_check").sort());
  });
  it("km_origem e cota_origem (rótulos cobrem o CHECK)", () => {
    expect(Object.keys(KM_ORIGEM_ROTULO).sort()).toEqual(literaisDaRestricao("sondagem_km_origem_check").sort());
    expect(Object.keys(COTA_ORIGEM_ROTULO).sort()).toEqual(literaisDaRestricao("sondagem_cota_origem_check").sort());
  });
  it("criterio_paralisacao", () => {
    expect(CRITERIOS_PARALISACAO.map((c) => c.valor).sort()).toEqual(literaisDaRestricao("sondagem_criterio_paralisacao_check").sort());
  });
  it("consistencia_compacidade cobre todos os estados que a tabela NBR retorna", () => {
    const db = literaisDaRestricao("sondagem_camada_consistencia_compacidade_check");
    expect(CONSISTENCIAS.map((c) => c.valor).sort()).toEqual([...db].sort());
  });
  it("grupo, codigo e cor_hex das unidades padrão satisfazem os CHECKs", () => {
    const grupos = literaisDaRestricao("sondagem_unidade_grupo_check");
    for (const u of UNIDADES_PADRAO) {
      expect(grupos).toContain(u.grupo);
      expect(u.codigo).toMatch(/^[a-z0-9_]{1,40}$/);
      expect(u.cor_hex).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });
});

describe("aba da janela", () => {
  it("só a janela de pavimento tem a aba, logo depois das camadas", () => {
    expect(abasPorTipo("pavimento")).toEqual(["localizacao", "execucao", "camadas", "janela", "anexos"]);
    for (const t of TIPOS_SONDAGEM.filter((t) => t !== "pavimento")) expect(abasPorTipo(t)).not.toContain("janela");
  });
});
