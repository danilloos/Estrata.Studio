import { describe, it, expect } from "vitest";
import {
  agregarAplicacaoCalor,
  agregarEnsaiosPorLaboratorio,
  agregarNcsPorObra,
  agregarNfePorUsina,
  agregarProducaoEmpreiteiraCalor,
  agregarProducaoPorUsina,
  agregarRapPorPatio,
  resumirUnidades,
} from "../agregacao";
import type {
  PontoAplicacao,
  PontoEnsaio,
  PontoNc,
  PontoNfe,
  PontoProducaoEtapa,
  PontoProducaoUsina,
  PontoRap,
} from "../types";

/**
 * Agregação pura das camadas analíticas (T-155/T-156/T-157): bolhas somadas/
 * contadas e pontos de calor sobre o filtro temporal global. Cada camada usa
 * seu campo canônico de data (ver types.ts) — timestamptz (NC/ensaio) é
 * normalizado com slice(0,10) no `dentroDoFiltro`.
 */

function lote(over: Partial<PontoProducaoUsina>): PontoProducaoUsina {
  return {
    id: "lote-1",
    usinaId: "usina-1",
    usinaNome: "Usina Alpha",
    latitude: -23.5,
    longitude: -46.6,
    quantidadeT: 100,
    dataUsinagem: "2026-09-01",
    ...over,
  };
}

const SEM_FILTRO = { inicio: null, fim: null };

describe("agregarProducaoPorUsina", () => {
  it("sem filtro (inicio/fim null): soma todos os lotes por usina", () => {
    const pontos = [
      lote({ id: "l1", usinaId: "u1", quantidadeT: 100 }),
      lote({ id: "l2", usinaId: "u1", quantidadeT: 50 }),
      lote({ id: "l3", usinaId: "u2", usinaNome: "Usina Beta", quantidadeT: 30 }),
    ];

    const bolhas = agregarProducaoPorUsina(pontos, { inicio: null, fim: null });

    expect(bolhas).toHaveLength(2);
    const u1 = bolhas.find((b) => b.id === "u1");
    expect(u1?.valor).toBe(150);
    expect(u1?.detalhe).toMatch(/150.*2 lotes/);
  });

  it("filtro exclui lotes fora do range (comparação lexicográfica ISO)", () => {
    const pontos = [
      lote({ id: "l1", dataUsinagem: "2026-08-01", quantidadeT: 100 }),
      lote({ id: "l2", dataUsinagem: "2026-09-15", quantidadeT: 200 }),
    ];

    const bolhas = agregarProducaoPorUsina(pontos, { inicio: "2026-09-01", fim: "2026-09-30" });

    expect(bolhas).toHaveLength(1);
    expect(bolhas[0].valor).toBe(200);
  });

  it("range com só início ou só fim funciona como filtro aberto", () => {
    const pontos = [
      lote({ id: "l1", dataUsinagem: "2026-01-01", quantidadeT: 10 }),
      lote({ id: "l2", dataUsinagem: "2026-12-31", quantidadeT: 20 }),
    ];

    const soInicio = agregarProducaoPorUsina(pontos, { inicio: "2026-06-01", fim: null });
    expect(soInicio[0].valor).toBe(20);

    const soFim = agregarProducaoPorUsina(pontos, { inicio: null, fim: "2026-06-01" });
    expect(soFim[0].valor).toBe(10);
  });

  it("nenhum lote no range: retorna array vazio (mapa sem bolhas, não erro)", () => {
    const pontos = [lote({ dataUsinagem: "2026-01-01" })];

    const bolhas = agregarProducaoPorUsina(pontos, { inicio: "2027-01-01", fim: null });

    expect(bolhas).toEqual([]);
  });

  it("1 lote singular: detalhe usa singular", () => {
    const bolhas = agregarProducaoPorUsina([lote({})], { inicio: null, fim: null });

    expect(bolhas[0].detalhe).toMatch(/1 lote$/);
  });

  it("href aponta para o drill-down da usina", () => {
    const bolhas = agregarProducaoPorUsina([lote({ usinaId: "us-42" })], {
      inicio: null,
      fim: null,
    });

    expect(bolhas[0].href).toBe("/usinas/us-42");
  });
});

/* ---------------------------------------------------------------------------
 * T-156 resto + T-157 — bolhas de contagem/soma e pontos de calor.
 * ------------------------------------------------------------------------- */

function nc(over: Partial<PontoNc>): PontoNc {
  return {
    id: "nc-1",
    obraId: "obra-1",
    obraNome: "Obra Alpha",
    latitude: -23.5,
    longitude: -46.6,
    criadoEm: "2026-09-01T10:30:00+00:00",
    ...over,
  };
}

describe("agregarNcsPorObra", () => {
  it("conta NCs por obra e agrega no ponto da obra", () => {
    const bolhas = agregarNcsPorObra(
      [nc({ id: "n1" }), nc({ id: "n2" }), nc({ id: "n3", obraId: "obra-2", obraNome: "Obra Beta" })],
      SEM_FILTRO,
      "ncs_tratamento"
    );

    expect(bolhas).toHaveLength(2);
    const obra1 = bolhas.find((b) => b.id === "obra-1");
    expect(obra1?.valor).toBe(2);
    expect(obra1?.detalhe).toBe("2 NCs em tratamento");
    expect(obra1?.href).toBeNull(); // obra não tem página própria de NCs
  });

  it("timestamptz é comparado por data (slice UTC), não pela string completa", () => {
    // 15/07 22:00 -03 vira 16/07 UTC — sem o slice, "2026-07-15T…+00:00" >
    // fim "2026-07-15" e o dia seria excluído.
    const pontos = [
      nc({ id: "n1", criadoEm: "2026-07-15T10:30:00+00:00" }),
      nc({ id: "n2", criadoEm: "2026-07-14T23:00:00+00:00" }),
    ];

    const bolhas = agregarNcsPorObra(pontos, { inicio: "2026-07-01", fim: "2026-07-15" }, "ncs_encerradas");

    expect(bolhas[0].valor).toBe(2);
  });

  it("1 NC: detalhe singular, com a situação escrita (não só a cor)", () => {
    expect(agregarNcsPorObra([nc({})], SEM_FILTRO, "ncs_encerradas")[0].detalhe).toBe("1 NC encerrada");
    expect(agregarNcsPorObra([nc({})], SEM_FILTRO, "ncs_canceladas")[0].detalhe).toBe("1 NC cancelada");
    expect(agregarNcsPorObra([nc({}), nc({ id: "n2" })], SEM_FILTRO, "ncs_canceladas")[0].detalhe).toBe("2 NCs canceladas");
  });
});

function rap(over: Partial<PontoRap>): PontoRap {
  return {
    id: "rap-1",
    patioId: "patio-1",
    patioNome: "Pátio Alpha",
    latitude: -23.5,
    longitude: -46.6,
    volumeM3: 100,
    data: "2026-09-01",
    ...over,
  };
}

describe("agregarRapPorPatio", () => {
  it("soma volume_m3 por pátio com contagem de registros no detalhe", () => {
    const bolhas = agregarRapPorPatio(
      [rap({ id: "r1", volumeM3: 120.5 }), rap({ id: "r2", volumeM3: 30 })],
      SEM_FILTRO
    );

    expect(bolhas).toHaveLength(1);
    expect(bolhas[0].valor).toBe(150.5);
    expect(bolhas[0].detalhe).toMatch(/150,5 m³ · 2 registros/);
  });

  it("filtro temporal exclui registros fora do range", () => {
    const bolhas = agregarRapPorPatio(
      [rap({ id: "r1", data: "2026-08-01", volumeM3: 100 }), rap({ id: "r2", data: "2026-09-02", volumeM3: 50 })],
      { inicio: "2026-09-01", fim: null }
    );

    expect(bolhas).toHaveLength(1);
    expect(bolhas[0].valor).toBe(50);
  });
});

function nfe(over: Partial<PontoNfe>): PontoNfe {
  return {
    id: "nfe-1",
    usinaId: "usina-1",
    usinaNome: "Usina Alpha",
    latitude: -23.5,
    longitude: -46.6,
    quantidadeT: 10,
    dataNf: "2026-09-01",
    ...over,
  };
}

describe("agregarNfePorUsina", () => {
  it("soma quantidade_t por usina e mantém href de drill-down", () => {
    const bolhas = agregarNfePorUsina(
      [nfe({ id: "n1", quantidadeT: 15.25 }), nfe({ id: "n2", quantidadeT: 10 })],
      SEM_FILTRO
    );

    expect(bolhas).toHaveLength(1);
    expect(bolhas[0].valor).toBe(25.25);
    expect(bolhas[0].detalhe).toMatch(/25,3 t · 2 NF-e/);
    expect(bolhas[0].href).toBe("/usinas/usina-1");
  });
});

function ensaio(over: Partial<PontoEnsaio>): PontoEnsaio {
  return {
    id: "ensaio-1",
    laboratorioId: "lab-1",
    laboratorioNome: "Lab Alpha",
    latitude: -23.5,
    longitude: -46.6,
    data: "2026-09-01T08:00:00+00:00",
    ...over,
  };
}

describe("agregarEnsaiosPorLaboratorio", () => {
  it("conta ensaios por laboratório com href próprio", () => {
    const bolhas = agregarEnsaiosPorLaboratorio(
      [ensaio({ id: "e1" }), ensaio({ id: "e2" }), ensaio({ id: "e3", laboratorioId: "lab-2", laboratorioNome: "Lab Beta", data: "2026-08-01T08:00:00+00:00" })],
      { inicio: "2026-09-01", fim: null }
    );

    expect(bolhas).toHaveLength(1); // ensaio de agosto (lab-2) cai fora
    expect(bolhas[0].valor).toBe(2);
    expect(bolhas[0].detalhe).toBe("2 ensaios");
    expect(bolhas[0].href).toBe("/laboratorios/lab-1");
  });
});

describe("agregarAplicacaoCalor", () => {
  it("peso do ponto = quantidade_t (decisão T-156: tonelagem pondera a densidade)", () => {
    const pontos: PontoAplicacao[] = [
      { id: "a1", latitude: -23.5, longitude: -46.6, quantidadeT: 80, dataAplicacao: "2026-09-01" },
      { id: "a2", latitude: -23.6, longitude: -46.7, quantidadeT: 20, dataAplicacao: "2026-01-01" },
    ];

    const calor = agregarAplicacaoCalor(pontos, { inicio: "2026-06-01", fim: null });

    expect(calor).toHaveLength(1);
    expect(calor[0].peso).toBe(80);
    expect(calor[0].id).toBe("a1");
  });
});

describe("agregarProducaoEmpreiteiraCalor", () => {
  it("peso = 1 por etapa (decisão T-157: contagem de etapas)", () => {
    const pontos: PontoProducaoEtapa[] = [
      { id: "pe1", latitude: -23.5, longitude: -46.6, unidade: "m3", quantidade: 350, mesReferencia: "2026-09-01" },
      { id: "pe2", latitude: -23.6, longitude: -46.7, unidade: "t", quantidade: 2.4, mesReferencia: "2026-09-01" },
      { id: "pe3", latitude: -23.7, longitude: -46.8, unidade: "m2", quantidade: 500, mesReferencia: "2026-01-01" },
    ];

    const calor = agregarProducaoEmpreiteiraCalor(pontos, { inicio: "2026-09-01", fim: "2026-09-30" });

    expect(calor).toHaveLength(2);
    expect(calor.every((c) => c.peso === 1)).toBe(true);
  });
});

describe("resumirUnidades", () => {
  it("resume por unidade em ordem fixa (t primeiro) + etapas no final", () => {
    const pontos: PontoProducaoEtapa[] = [
      { id: "pe1", latitude: 0, longitude: 0, unidade: "m3", quantidade: 350, mesReferencia: "2026-09-01" },
      { id: "pe2", latitude: 0, longitude: 0, unidade: "t", quantidade: 2.4, mesReferencia: "2026-09-01" },
      { id: "pe3", latitude: 0, longitude: 0, unidade: "m3", quantidade: 50, mesReferencia: "2026-09-01" },
    ];

    const resumo = resumirUnidades(pontos, SEM_FILTRO);

    expect(resumo).toBe("2,4 t · 400,0 m³ · 3 etapas");
  });

  it("unidade desconhecida fica de fora do resumo, etapas continuam contadas", () => {
    const pontos: PontoProducaoEtapa[] = [
      { id: "pe1", latitude: 0, longitude: 0, unidade: "ml", quantidade: 120, mesReferencia: "2026-09-01" },
    ];

    expect(resumirUnidades(pontos, SEM_FILTRO)).toBe("120,0 ml · 1 etapa");
  });

  it("nenhuma etapa no filtro: null (chip mostra só o label)", () => {
    const pontos: PontoProducaoEtapa[] = [
      { id: "pe1", latitude: 0, longitude: 0, unidade: "t", quantidade: 1, mesReferencia: "2026-01-01" },
    ];

    expect(resumirUnidades(pontos, { inicio: "2026-09-01", fim: null })).toBeNull();
  });
});
