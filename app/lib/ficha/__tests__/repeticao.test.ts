import { describe, expect, it } from "vitest";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import type { FichaDetalheRow } from "../schema";
import { atributosParaRepetir, montarRepeticao, repeticaoEmAberto, repeticaoViva, type RepeticaoNc } from "../repeticao";

const ORIGEM = {
  id: "f1", codigo_exibicao: "PCS-000001", fe_code: "FE07", familia: "concreto", variante: null,
  unidade: "MPa", obra: "Obra Exemplo", rodovia: "BR-000", pista: "Norte", registro_num: "R-9", estaca_km: "1+000",
  faixa: "1", posicao: "eixo", hora_ensaio: "10:00", contrato: "C-1", data_coleta: "2031-01-01", data_ensaio: "2031-01-29",
  atributos: { material: "concreto", fck_projeto_mpa: 30, teor_cimento_estabilizado_pct: 4, executor: "Fulano" },
  resultado_bruto: { data_ruptura: "2031-01-29", replicatas: [{ carga_kgf: 1 }] },
  ensaio_id: "e1", projeto_dosagem_id: "p1", lote_usinagem_id: "l1", nfe_id: "n1", etapa_obra_id: "et1",
} as unknown as FichaDetalheRow;

const rep = (status: string): RepeticaoNc => ({ id: "x", codigo: "PCS-000002", status: status as RepeticaoNc["status"] });

describe("montarRepeticao", () => {
  const p = montarRepeticao(ORIGEM, { ncId: "nc1", obraId: "o1", hoje: "2031-02-10" });

  it("copia o local, o contrato, o traço, o lote e a etapa e guarda a NC que ela repete", () => {
    expect(p).toMatchObject({
      obra_id: "o1", fe_code: "FE07", familia: "concreto", unidade: "MPa", obra: "Obra Exemplo", rodovia: "BR-000", pista: "Norte",
      estaca_km: "1+000", faixa: "1", posicao: "eixo", contrato: "C-1",
      projeto_dosagem_id: "p1", lote_usinagem_id: "l1", nfe_id: "n1", etapa_obra_id: "et1", repete_nc_id: "nc1",
    });
  });

  it("não herda nenhuma medida, data, registro, hora nem o lançamento de ensaio da ficha antiga", () => {
    expect(p.resultado_bruto).toEqual({});
    expect(p.data_coleta).toBe("2031-02-10");
    expect(p.data_ensaio).toBe("2031-02-10");
    expect(p.registro_num).toBeNull();
    expect(p.hora_ensaio).toBeNull();
    expect(p.ensaio_id).toBeNull();
  });
});

describe("atributosParaRepetir", () => {
  it("copia o que é do projeto e não copia o medido nem quem executou", () => {
    expect(atributosParaRepetir("FE07", null, ORIGEM.atributos)).toEqual({ material: "concreto", fck_projeto_mpa: 30 });
    expect(
      atributosParaRepetir("FE04", null, { obra: "O", executor: "F", data_coleta: "2031-01-01", camada: "base", dens_seca_max_ref: 2.1, dens_areia_g_cm3: 1.4 }),
    ).toEqual({ obra: "O", camada: "base", dens_seca_max_ref: 2.1 });
  });

  it("nome da amostra, equipamento e calibração ficam para quem refaz", () => {
    const de = { amostra_identificacao: "A-1", fornecedor: "X", equipamento_id: "EQ", calibracao_data: "2031-01-01" };
    expect(atributosParaRepetir("FE17", null, de)).toEqual({ fornecedor: "X" });
    expect(atributosParaRepetir("FE33", null, de)).toEqual({});
  });

  it("campo fora do catálogo da ficha não passa; ficha sem catálogo volta vazia", () => {
    expect(atributosParaRepetir("FE07", null, { inventado: 1 })).toEqual({});
    expect(atributosParaRepetir("FE99", null, { material: "concreto" })).toEqual({});
  });

  it("nenhuma ficha do catálogo copia data", () => {
    for (const [fe, spec] of Object.entries(FICHA_CATALOG)) {
      const tudo = Object.fromEntries(spec.atributos.map((a) => [a.name, "v"]));
      const copiados = Object.keys(atributosParaRepetir(fe, null, tudo));
      expect(spec.atributos.filter((a) => a.tipo === "date" && copiados.includes(a.name)), fe).toEqual([]);
    }
  });
});

describe("situação do ensaio repetido", () => {
  it("segura a NC até ter resultado: validada ou reprovada libera, descartada também", () => {
    for (const s of ["rascunho", "em_coleta", "em_ensaio", "repetido"]) expect(repeticaoEmAberto([rep(s)])?.id, s).toBe("x");
    for (const s of ["validado", "reprovado", "descartado"]) expect(repeticaoEmAberto([rep(s)]), s).toBeNull();
    expect(repeticaoEmAberto([])).toBeNull();
  });

  it("só a descartada permite pedir outra", () => {
    expect(repeticaoViva([rep("descartado")])).toBeNull();
    expect(repeticaoViva([rep("validado")])?.id).toBe("x");
  });
});
