import { describe, it, expect } from "vitest";
import {
  MATRIZ_EVIDENCIAS,
  resolverObrigatoriedade,
  type ContextoAplicabilidade,
  type JazidaItemKey,
  type StatusEvidencia,
} from "../../jazida_catalogo/matriz";
import { ATRIBUTOS_NOTA } from "../../jazida_catalogo/nota";
import {
  MAPA_ATRIBUTO_ITENS,
  SCORE_POR_STATUS,
  TETO_CONFERENCIA_NAO_AVALIADO,
  calcularAtributos,
  calcularMediaPonderada,
  calcularViabilidade,
  construirStatusMap,
  derivarTetos,
} from "../motor";
import type { ContextoJazida, EntradaViabilidade, EvidenciaEntrada } from "../tipos";

/**
 * T-120 — testes unitários do motor de viabilidade (funções puras).
 * Regra de ouro em todo lugar: silêncio (`nao_avaliado`) ≠ ausência.
 */

const CTX: ContextoJazida = { origem: "jazida", etapaAtual: 3 };

const ev = (itemKey: JazidaItemKey, status: StatusEvidencia): EvidenciaEntrada => ({ itemKey, status });

/** Evidências com TODOS os 31 itens `ok` (baseline máxima). */
const todosOk: readonly EvidenciaEntrada[] = MATRIZ_EVIDENCIAS.map((i) => ev(i.item_key, "ok"));

/** Primeiro item OBRIGATÓRIO no ctx dado — determinístico, independe da matriz. */
function primeiroObrigatoria(ctx: ContextoAplicabilidade): JazidaItemKey {
  const item = MATRIZ_EVIDENCIAS.find((i) => resolverObrigatoriedade(i, ctx) === "OBRIGATORIO");
  if (!item) throw new Error("matriz sem itens obrigatórios");
  return item.item_key;
}

describe("T-120 — motor/construirStatusMap", () => {
  it("mapeia apenas as evidências fornecidas; ausência = silêncio fora do map", () => {
    // Arrange
    const mapa = construirStatusMap([ev("isc_cbr", "ok")]);

    // Act/Assert
    expect(mapa.get("isc_cbr")).toBe("ok");
    expect(mapa.has("volumes")).toBe(false);
  });
});

describe("T-120 — motor/SCORE_POR_STATUS e MAPA_ATRIBUTO_ITENS", () => {
  it("score unitário: ok=5, parcial=2,5, ausente/conflitante=0, silêncio/aplicável fora da média", () => {
    expect(SCORE_POR_STATUS.ok).toBe(5);
    expect(SCORE_POR_STATUS.parcial).toBe(2.5);
    expect(SCORE_POR_STATUS.ausente).toBe(0);
    expect(SCORE_POR_STATUS.conflitante).toBe(0);
    expect(SCORE_POR_STATUS.nao_aplicavel).toBeNull();
    expect(SCORE_POR_STATUS.nao_avaliado).toBeNull();
  });

  it("os 7 atributos da IN cobrem 27 itens da matriz de 31 (peso total 1,00)", () => {
    // Arrange/Act
    const cobertos = new Set(Object.values(MAPA_ATRIBUTO_ITENS).flat());
    const pesoTotal = ATRIBUTOS_NOTA.reduce((s, a) => s + a.peso, 0);

    // Assert
    expect(Object.keys(MAPA_ATRIBUTO_ITENS)).toHaveLength(7);
    expect(cobertos.size).toBe(27);
    expect(pesoTotal).toBeCloseTo(1.0, 10);
  });
});

describe("T-120 — motor/calcularAtributos", () => {
  it("tudo ok → score 5 em todos os atributos e pesos renormalizados = originais", () => {
    // Arrange/Act
    const atributos = calcularAtributos(construirStatusMap(todosOk), CTX);

    // Assert
    expect(atributos).toHaveLength(7);
    for (const attr of atributos) {
      expect(attr.score).toBe(5);
      expect(attr.peso_renormalizado).toBeCloseTo(attr.peso, 10);
    }
  });

  it("silêncio total → todos score null e peso_renormalizado 0", () => {
    // Arrange/Act
    const atributos = calcularAtributos(construirStatusMap([]), CTX);

    // Assert
    for (const attr of atributos) {
      expect(attr.score).toBeNull();
      expect(attr.peso_renormalizado).toBe(0);
    }
  });

  it("renormalização: só suporte com dados → peso_renormalizado 1,0 e demais 0", () => {
    // Arrange
    const evidencias: readonly EvidenciaEntrada[] = [ev("isc_cbr", "ok")];

    // Act
    const atributos = calcularAtributos(construirStatusMap(evidencias), CTX);

    // Assert
    const suporte = atributos.find((a) => a.key === "suporte");
    const demais = atributos.filter((a) => a.key !== "suporte");
    expect(suporte?.peso_renormalizado).toBeCloseTo(1.0, 4);
    for (const attr of demais) {
      expect(attr.peso_renormalizado).toBe(0);
      expect(attr.score).toBeNull();
    }
  });

  it("média dos avaliados: ok + parcial no mesmo atributo → 3,75", () => {
    // Arrange — compactação com um proctor ok e um parcial
    const evidencias: readonly EvidenciaEntrada[] = [
      ev("proctor_intermediario", "ok"),
      ev("proctor_modificado", "parcial"),
    ];

    // Act
    const atributos = calcularAtributos(construirStatusMap(evidencias), CTX);

    // Assert
    const compactacao = atributos.find((a) => a.key === "compactacao");
    expect(compactacao?.score).toBe(3.75);
  });

  it("NAO_APLICAVEL estrutural sai da média sozinho: anexo_2b em jazida não pontua aderência", () => {
    // Arrange — só documentos de aderência, incluindo o 2b (inaplicável à origem)
    const aderenciaKeys = MAPA_ATRIBUTO_ITENS.aderencia_in;
    const evidencias = aderenciaKeys.map((k) => ev(k, "ok"));

    // Act
    const atributos = calcularAtributos(construirStatusMap(evidencias), CTX);
    const aderencia = atributos.find((a) => a.key === "aderencia_in");

    // Assert — 2b aparece no detalhe mas não entra na média
    expect(aderencia?.itens.find((i) => i.item_key === "anexo_2b")?.status).toBe("ok");
    expect(aderencia?.score).toBe(5);
  });
});

describe("T-120 — motor/calcularMediaPonderada", () => {
  it("sem atributos ativos → 0", () => {
    // Arrange
    const atributos = calcularAtributos(construirStatusMap([]), CTX);

    // Act/Assert
    expect(calcularMediaPonderada(atributos)).toBe(0);
  });

  it("pondera pelos pesos originais dos ativos (renormalização implícita)", () => {
    // Arrange — suporte ok (peso ,30) e compactação parcial (,15): (5·,30 + 2,5·,15)/,45
    const evidencias: readonly EvidenciaEntrada[] = [
      ev("isc_cbr", "ok"),
      ev("proctor_intermediario", "parcial"),
      ev("proctor_modificado", "parcial"),
    ];
    const atributos = calcularAtributos(construirStatusMap(evidencias), CTX);

    // Act
    const media = calcularMediaPonderada(atributos);

    // Assert
    expect(media).toBeCloseTo((5 * 0.3 + 2.5 * 0.15) / 0.45, 2);
  });
});

describe("T-120 — motor/derivarTetos — IN (revisão)", () => {
  const chaves = (evidencias: readonly EvidenciaEntrada[], ctx: ContextoJazida = CTX): Set<string> =>
    new Set(derivarTetos(construirStatusMap(evidencias), ctx).map((t) => t.key));

  it("isc_cbr ausente dispara sem_cbr_isc_ou_expansao e sem_cbr_isc (IN + Estrata)", () => {
    // Arrange/Act
    const keys = chaves([ev("isc_cbr", "ausente")]);

    // Assert
    expect(keys.has("sem_cbr_isc_ou_expansao")).toBe(true);
    expect(keys.has("sem_cbr_isc")).toBe(true);
  });

  it("REGRA DE OURO: isc_cbr em silêncio NÃO dispara teto de ausência", () => {
    // Arrange/Act — sem evidências, item não avaliado
    const keys = chaves([]);

    // Assert
    expect(keys.has("sem_cbr_isc_ou_expansao")).toBe(false);
    expect(keys.has("sem_cbr_isc")).toBe(false);
    expect(keys.has("sem_compactacao")).toBe(false);
    expect(keys.has("sem_relatorio")).toBe(false);
  });

  it("sem_compactacao exige AMBOS proctors sem resultado", () => {
    // Arrange/Act
    const ambos = chaves([ev("proctor_intermediario", "ausente"), ev("proctor_modificado", "ausente")]);
    const umOk = chaves([
      ev("proctor_intermediario", "ausente"),
      ev("proctor_modificado", "ok"),
    ]);

    // Assert
    expect(ambos.has("sem_compactacao")).toBe(true);
    expect(umOk.has("sem_compactacao")).toBe(false);
  });

  it("sem_classificacao_hrb_mct exige HRB E MCT sem resultado (um ok basta)", () => {
    // Arrange/Act
    const ambos = chaves([ev("hrb", "ausente"), ev("mct", "conflitante")]);
    const hrbOk = chaves([ev("hrb", "ok"), ev("mct", "ausente")]);

    // Assert
    expect(ambos.has("sem_classificacao_hrb_mct")).toBe(true);
    expect(hrbOk.has("sem_classificacao_hrb_mct")).toBe(false);
  });

  it("flags de contexto disparam seus tetos IN", () => {
    // Arrange
    const flags: readonly [keyof ContextoJazida, string][] = [
      ["moduloResilienciaAusente", "sem_modulo_resiliencia"],
      ["revisoesConflitantes", "revisoes_conflitantes"],
      ["materiaOrganicaOuImpurezas", "mo_ou_impurezas"],
      ["soloBritaLlIpSemCorrecao", "solo_brita_fora_limite_sem_correcao"],
      ["soloBritaSemDosagem", "solo_brita_sem_dosagem"],
    ];

    // Act/Assert
    for (const [flag, teto] of flags) {
      const ctx: ContextoJazida = { ...CTX, [flag]: true };
      const keys = chaves([], ctx);
      expect(keys.has(teto), teto).toBe(true);
    }
  });

  it("sem_vinculo_ensaio_poco_horizonte exige poços E horizontes sem resultado", () => {
    // Arrange/Act
    const ambos = chaves([ev("pocos", "ausente"), ev("horizontes_camadas", "ausente")]);
    const soPocos = chaves([ev("pocos", "ausente")]);

    // Assert
    expect(ambos.has("sem_vinculo_ensaio_poco_horizonte")).toBe(true);
    expect(soPocos.has("sem_vinculo_ensaio_poco_horizonte")).toBe(false);
  });

  it("somente_etapa_1 dispara apenas na etapa 1", () => {
    // Arrange/Act
    const etapa1 = chaves([], { origem: "jazida", etapaAtual: 1 });
    const etapa2 = chaves([], { origem: "jazida", etapaAtual: 2 });

    // Assert
    expect(etapa1.has("somente_etapa_1")).toBe(true);
    expect(etapa2.has("somente_etapa_1")).toBe(false);
  });

  it("sem_granulometria_ou_plasticidade dispara com caracterização conflitante", () => {
    // Arrange/Act
    const keys = chaves([ev("ensaios_caracterizacao", "conflitante")]);

    // Assert
    expect(keys.has("sem_granulometria_ou_plasticidade")).toBe(true);
  });

  it("sem_volume dispara com volumes ausente", () => {
    // Arrange/Act/Assert
    expect(chaves([ev("volumes", "ausente")]).has("sem_volume")).toBe(true);
  });
});

describe("T-120 — motor/derivarTetos — Estrata (penalizações)", () => {
  const chaves = (evidencias: readonly EvidenciaEntrada[], ctx: ContextoJazida = CTX): Set<string> =>
    new Set(derivarTetos(construirStatusMap(evidencias), ctx).map((t) => t.key));

  it("sem_anexos: anexo da ORIGEM e anexo_3 ambos sem resultado (jazida → anexo_2a)", () => {
    // Arrange/Act
    const jazida = chaves([ev("anexo_2a", "ausente"), ev("anexo_3", "ausente")]);
    const com2aOk = chaves([ev("anexo_2a", "ok"), ev("anexo_3", "ausente")]);

    // Assert
    expect(jazida.has("sem_anexos")).toBe(true);
    expect(com2aOk.has("sem_anexos")).toBe(false);
  });

  it("sem_anexos: origem emprestimo troca o anexo de origem para anexo_2b", () => {
    // Arrange
    const ctx: ContextoJazida = { origem: "emprestimo", etapaAtual: 3 };

    // Act
    const via2b = chaves([ev("anexo_2b", "ausente"), ev("anexo_3", "ausente")], ctx);
    const via2a = chaves([ev("anexo_2a", "ausente"), ev("anexo_3", "ausente")], ctx);

    // Assert — anexo_2a é NAO_APLICAVEL p/ empréstimo; não deve disparar
    expect(via2b.has("sem_anexos")).toBe(true);
    expect(via2a.has("sem_anexos")).toBe(false);
  });

  it("sem_volume_executivo exige volumes sem resultado E etapa ≥ 3", () => {
    // Arrange/Act
    const etapa3 = chaves([ev("volumes", "ausente")], { origem: "jazida", etapaAtual: 3 });
    const etapa2 = chaves([ev("volumes", "ausente")], { origem: "jazida", etapaAtual: 2 });

    // Assert
    expect(etapa3.has("sem_volume_executivo")).toBe(true);
    expect(etapa2.has("sem_volume_executivo")).toBe(false);
  });

  it("codigo_conflitante exige status exatamente conflitante (ausente não dispara)", () => {
    // Arrange/Act
    const conflitante = chaves([ev("codigo_da_jazida", "conflitante")]);
    const ausente = chaves([ev("codigo_da_jazida", "ausente")]);

    // Assert
    expect(conflitante.has("codigo_conflitante")).toBe(true);
    expect(ausente.has("codigo_conflitante")).toBe(false);
  });

  it("flags Estrata: restricao ambiental e ensaios incompatíveis", () => {
    // Arrange/Act/Assert
    expect(chaves([], { ...CTX, restricaoAmbientalImpeditiva: true }).has("restricao_ambiental_impeditiva")).toBe(true);
    expect(chaves([], { ...CTX, ensaiosIncompativeis: true }).has("ensaios_incompativeis")).toBe(true);
  });

  it("revisoes_conflitantes incide nas DUAS fontes (IN e Estrata)", () => {
    // Arrange/Act
    const keys = chaves([], { ...CTX, revisoesConflitantes: true });

    // Assert
    expect(keys.has("revisoes_conflitantes")).toBe(true);
    expect(keys.has("revisoes_contraditorias")).toBe(true);
  });

  it("sem_relatorio e sem_coordenada_confiavel com ausência documentada", () => {
    // Arrange/Act
    const keys = chaves([ev("relatorio_tecnico", "ausente"), ev("coordenadas", "conflitante")]);

    // Assert
    expect(keys.has("sem_relatorio")).toBe(true);
    expect(keys.has("sem_coordenada_confiavel")).toBe(true);
  });
});

describe("T-120 — motor/calcularViabilidade (orquestração)", () => {
  it("teto limitante = MENOR notaMax entre os incidentes (acumulativo)", () => {
    // Arrange — isc ausente (IN 2,0 + Estrata 2,0) + etapa 1 (1,5)
    const entrada: EntradaViabilidade = {
      contexto: { origem: "jazida", etapaAtual: 1 },
      evidencias: [ev("isc_cbr", "ausente")],
    };

    // Act
    const resultado = calcularViabilidade(entrada);

    // Assert
    expect(resultado.notaDetalhe.teto_limitante?.key).toBe("somente_etapa_1");
    expect(resultado.nota).toBeLessThanOrEqual(1.5);
    expect(resultado.notaDetalhe.tetos_aplicados.length).toBeGreaterThanOrEqual(3);
  });

  it("dossiê completo sem flags → nota 5,0 e viável para pavimento", () => {
    // Arrange
    const entrada: EntradaViabilidade = { contexto: { origem: "jazida", etapaAtual: 4 }, evidencias: todosOk };

    // Act
    const resultado = calcularViabilidade(entrada);

    // Assert
    expect(resultado.nota).toBe(5.0);
    expect(resultado.statusTecnico).toBe("apta_para_pavimento");
    expect(resultado.notaDetalhe.teto_limitante).toBeNull();
    expect(resultado.notaDetalhe.conferencia.aplicado).toBe(false);
  });

  it("teto de heterogeneidade demove uma faixa (CBR mínimo em faixa pior)", () => {
    // Arrange — tudo ok, CBR médio 45% (sub-base) vs mínimo 6% (subleito)
    const entrada: EntradaViabilidade = {
      contexto: { origem: "jazida", etapaAtual: 4, cbrMedioPct: 45, cbrMinimoPct: 6 },
      evidencias: todosOk,
    };

    // Act
    const resultado = calcularViabilidade(entrada);

    // Assert — 5,0 cai ao teto da faixa imediatamente inferior (4,4)
    expect(resultado.notaDetalhe.heterogeneidade?.aplicado).toBe(true);
    expect(resultado.nota).toBe(4.4);
  });

  it("teto de conferência: OBRIGATÓRIO em silêncio trava a nota em 3,4", () => {
    // Arrange — tudo ok exceto o primeiro OBRIGATÓRIO (omitido = silêncio)
    const chave = primeiroObrigatoria({ origem: "jazida", etapaAtual: 3 });
    const evidencias = todosOk.filter((e) => e.itemKey !== chave);

    // Act
    const resultado = calcularViabilidade({
      contexto: { origem: "jazida", etapaAtual: 3 },
      evidencias,
    });

    // Assert
    expect(resultado.notaDetalhe.conferencia.aplicado).toBe(true);
    expect(resultado.notaDetalhe.conferencia.cap).toBe(TETO_CONFERENCIA_NAO_AVALIADO);
    expect(resultado.nota).toBe(3.4);
    expect(resultado.notaDetalhe.conferencia.obrigatorios_nao_avaliados.length).toBe(1);
  });

  it("ausência de dado essencial (ISC/CBR) força inconclusiva mesmo com nota alta", () => {
    // Arrange — tudo ok exceto isc_cbr ausente: tetos 2,0 + ausência essencial
    const evidencias = todosOk.filter((e) => e.itemKey !== "isc_cbr");

    // Act
    const resultado = calcularViabilidade({
      contexto: { origem: "jazida", etapaAtual: 4 },
      evidencias: [...evidencias, ev("isc_cbr", "ausente")],
    });

    // Assert
    expect(resultado.nota).toBe(2.0);
    expect(resultado.statusTecnico).toBe("inconclusiva_para_pavimento");
  });

  it("desempenho ruim comprovado abaixo de 2,0 → não apta (em vez de inconclusiva)", () => {
    // Arrange — restrição ambiental impeditiva (penalização 1,0 + flag)
    const entrada: EntradaViabilidade = {
      contexto: { origem: "jazida", etapaAtual: 3, restricaoAmbientalImpeditiva: true },
      evidencias: todosOk,
    };

    // Act
    const resultado = calcularViabilidade(entrada);

    // Assert
    expect(resultado.nota).toBe(1.0);
    expect(resultado.statusTecnico).toBe("nao_apta_para_pavimento");
  });

  it("nota_final arredonda a 1 casa e clampa em [0, 5]", () => {
    // Arrange — média renormalizada com parcial: qualquer saída tem 1 casa
    const entrada: EntradaViabilidade = {
      contexto: { origem: "jazida", etapaAtual: 3 },
      evidencias: [ev("isc_cbr", "parcial")] as const,
    };

    // Act
    const resultado = calcularViabilidade(entrada);

    // Assert — sem dados o atributo perde peso; nota válida com 1 casa
    expect(Number.isInteger(resultado.nota * 10)).toBe(true);
    expect(resultado.nota).toBeGreaterThanOrEqual(0);
    expect(resultado.nota).toBeLessThanOrEqual(5);
  });
});
