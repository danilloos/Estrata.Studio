import { describe, it, expect } from "vitest";
import {
  MATRIZ_EVIDENCIAS,
  resolverObrigatoriedade,
  type ContextoAplicabilidade,
  type JazidaItemKey,
  type StatusEvidencia,
} from "../../jazida_catalogo/matriz";
import { REQUISITOS_USO } from "../../jazida_catalogo/requisitos_uso";
import { construirStatusMap } from "../motor";
import type { ContextoJazida, StatusMap } from "../tipos";
import {
  calcularConfianca,
  concluirPorStatus,
  gerarParecer,
  gerarSugestao,
  indicarUso,
  insRefsParaUso,
  lacunasPrioritarias,
  recomendarAcao,
} from "../sugestao";

/**
 * T-120 — testes unitários da sugestão automática (conclusão/confiança/uso/
 * ação/lacunas/parecer). O predicado de "sem resultado utilizável" aqui é
 * MAIS AMPLO que o dos tetos do motor: inclui `nao_avaliado` (silêncio),
 * porque para sugerir ação/uso silêncio não sustenta nada.
 */

const CTX: ContextoAplicabilidade = { origem: "jazida", etapaAtual: 3 };

function ev(itemKey: JazidaItemKey, status: StatusEvidencia) {
  return { itemKey, status };
}

/** Todos os 31 itens `ok`, com substituições pontuais (chave → status). */
function mapaOkCom(substituicoes: Partial<Record<JazidaItemKey, StatusEvidencia>> = {}): StatusMap {
  return construirStatusMap(
    MATRIZ_EVIDENCIAS.map((item) => ev(item.item_key, substituicoes[item.item_key] ?? "ok"))
  );
}

/** Todos `ok` exceto as chaves silenciadas (omitidas → `nao_avaliado`). */
function mapaOkSem(silenciados: readonly JazidaItemKey[]): StatusMap {
  const silencio = new Set(silenciados);
  return construirStatusMap(
    MATRIZ_EVIDENCIAS.filter((item) => !silencio.has(item.item_key)).map((item) =>
      ev(item.item_key, "ok")
    )
  );
}

/** Obrigatórios do CTX — determinístico, ordenado como na matriz. */
const OBRIGATORIOS_CTX = MATRIZ_EVIDENCIAS.filter(
  (item) => resolverObrigatoriedade(item, CTX) === "OBRIGATORIO"
);

const labelDe = (key: JazidaItemKey): string =>
  MATRIZ_EVIDENCIAS.find((i) => i.item_key === key)!.label;

describe("T-120 — concluirPorStatus", () => {
  it("de-para os 4 status técnicos nas 4 conclusões de viabilidade", () => {
    // Arrange/Act/Assert — mapeamento fechado 1:1
    expect(concluirPorStatus("apta_para_pavimento")).toBe("viavel");
    expect(concluirPorStatus("apta_com_condicionantes")).toBe("viavel_com_restricoes");
    expect(concluirPorStatus("nao_apta_para_pavimento")).toBe("inviavel");
    expect(concluirPorStatus("inconclusiva_para_pavimento")).toBe("inconclusiva");
  });
});

describe("T-120 — calcularConfianca", () => {
  it("pré-condição do fixture: CTX tem obrigatórios suficientes (> 4)", () => {
    // Arrange/Act/Assert — guarda para os testes de razão abaixo
    expect(OBRIGATORIOS_CTX.length).toBeGreaterThan(4);
  });

  it("alta quando todos os obrigatórios estão ok", () => {
    // Arrange
    const mapa = mapaOkCom();

    // Act/Assert
    expect(calcularConfianca(mapa, CTX)).toBe("alta");
  });

  it("baixa quando ISC/CBR não tem resultado utilizável (ausente)", () => {
    // Arrange — essencial sem dado → baixa independe do resto
    const mapa = mapaOkCom({ isc_cbr: "ausente" });

    // Act/Assert
    expect(calcularConfianca(mapa, CTX)).toBe("baixa");
  });

  it("baixa quando > 30% dos obrigatórios em lacuna (mesmo com ISC ok)", () => {
    // Arrange — silencia ≥ 40% dos obrigatórios exceto isc_cbr, para
    // exercitar o caminho da RAZÃO e não o do essencial
    const candidatos = OBRIGATORIOS_CTX.filter((i) => i.item_key !== "isc_cbr").map(
      (i) => i.item_key
    );
    const n = Math.floor(candidatos.length * 0.4) + 1;
    const mapa = mapaOkSem(candidatos.slice(0, n));

    // Act/Assert
    expect(calcularConfianca(mapa, CTX)).toBe("baixa");
  });

  it("média quando um obrigatório está parcial (utilizável, não ok)", () => {
    // Arrange — primeiro obrigatório ≠ isc_cbr em parcial
    const alvo = OBRIGATORIOS_CTX.find((i) => i.item_key !== "isc_cbr")!;
    const mapa = mapaOkCom({ [alvo.item_key]: "parcial" });

    // Act/Assert
    expect(calcularConfianca(mapa, CTX)).toBe("media");
  });
});

describe("T-120 — indicarUso", () => {
  it("uso de mistura declarado vence: estudo específico, sem olhar CBR", () => {
    // Arrange
    const contexto: ContextoJazida = { ...CTX, usosPretendidos: ["misturas"], cbrMedioPct: 45 };
    const mapa = mapaOkCom();

    // Act/Assert
    expect(indicarUso(mapa, contexto)).toBe("mistura");
  });

  it("ISC ok + CBR médio → faixa ET-GEO/03 (sub-base/reforço/subleito/insuficiente)", () => {
    // Arrange
    const mapa = mapaOkCom();

    // Act/Assert — 45 ≥ 20 → sub-base; 10–20 → reforço; 2–10 → subleito; < 2 → não estrutural
    expect(indicarUso(mapa, { ...CTX, cbrMedioPct: 45 })).toBe("sub_base");
    expect(indicarUso(mapa, { ...CTX, cbrMedioPct: 15 })).toBe("reforco");
    expect(indicarUso(mapa, { ...CTX, cbrMedioPct: 6 })).toBe("subleito");
    expect(indicarUso(mapa, { ...CTX, cbrMedioPct: 1.5 })).toBe("uso_nao_estrutural");
  });

  it("ISC parcial também é utilizável para indicar uso", () => {
    // Arrange
    const mapa = mapaOkCom({ isc_cbr: "parcial" });

    // Act/Assert
    expect(indicarUso(mapa, { ...CTX, cbrMedioPct: 15 })).toBe("reforco");
  });

  it("sem indicação quando ISC ausente/silencioso ou CBR médio desconhecido", () => {
    // Arrange
    const iscAusente = mapaOkCom({ isc_cbr: "ausente" });
    const iscSilencio = mapaOkSem(["isc_cbr"]);
    const mapa = mapaOkCom();

    // Act/Assert
    expect(indicarUso(iscAusente, { ...CTX, cbrMedioPct: 45 })).toBe("sem_indicacao");
    expect(indicarUso(iscSilencio, { ...CTX, cbrMedioPct: 45 })).toBe("sem_indicacao");
    expect(indicarUso(mapa, { ...CTX })).toBe("sem_indicacao");
  });
});

describe("T-120 — insRefsParaUso", () => {
  it("usos sem papel estrutural não têm normas de referência", () => {
    // Arrange/Act/Assert
    expect(insRefsParaUso("sem_indicacao")).toEqual([]);
    expect(insRefsParaUso("uso_nao_estrutural")).toEqual([]);
  });

  it("uso estrutual devolve as insRefs do catálogo (ex.: sub-base → PAV/15)", () => {
    // Arrange/Act/Assert — compara contra a fonte, sem hardcodar strings
    expect(insRefsParaUso("sub_base")).toEqual(REQUISITOS_USO.sub_base.insRefs);
    expect(insRefsParaUso("sub_base").length).toBeGreaterThan(0);
  });
});

describe("T-120 — recomendarAcao (escada — primeira condição que casa vence)", () => {
  it("restrição ambiental impeditiva vence tudo, mesmo com nota alta e apta", () => {
    // Arrange
    const contexto: ContextoJazida = { ...CTX, restricaoAmbientalImpeditiva: true };

    // Act/Assert
    expect(recomendarAcao(mapaOkCom(), contexto, 4.5, "apta_para_pavimento")).toBe(
      "avaliar_restricao_ambiental"
    );
  });

  it("não apta → descartar para pavimento", () => {
    // Arrange/Act/Assert
    expect(recomendarAcao(mapaOkCom(), CTX, 1.0, "nao_apta_para_pavimento")).toBe(
      "descartar_pavimento"
    );
  });

  it("ISC sem resultado vence nota alta (não há o que liberar sem ensaio)", () => {
    // Arrange
    const mapa = mapaOkCom({ isc_cbr: "ausente" });

    // Act/Assert
    expect(recomendarAcao(mapa, CTX, 4.5, "apta_para_pavimento")).toBe("complementar_ensaios");
  });

  it("nota ≥ 4,0 com ISC utilizável → liberar estudo de pavimento", () => {
    // Arrange/Act/Assert — fronteira inclusiva em 4,0
    expect(recomendarAcao(mapaOkCom(), CTX, 4.0, "apta_para_pavimento")).toBe(
      "liberar_estudo_pavimento"
    );
  });

  it("topografia silenciosa na etapa ≥ 3 → complementar topografia", () => {
    // Arrange — silêncio (nao_avaliado) conta como sem resultado aqui
    const mapa = mapaOkSem(["topografia"]);

    // Act/Assert
    expect(recomendarAcao(mapa, CTX, 3.5, "apta_com_condicionantes")).toBe(
      "complementar_topografia"
    );
  });

  it("topografia silenciosa na etapa 2 NÃO dispara topografia (cai no default)", () => {
    // Arrange — etapa < 3: a escada pula a condição de topografia
    const mapa = mapaOkSem(["topografia"]);
    const contexto: ContextoJazida = { ...CTX, etapaAtual: 2 };

    // Act/Assert
    expect(recomendarAcao(mapa, contexto, 3.5, "apta_com_condicionantes")).toBe(
      "complementar_ensaios"
    );
  });

  it("flags de solo-brita/matéria orgânica → estudar mistura/tratamento", () => {
    // Arrange/Act/Assert
    expect(
      recomendarAcao(mapaOkCom(), { ...CTX, soloBritaSemDosagem: true }, 3.5, "apta_com_condicionantes")
    ).toBe("estudar_mistura_tratamento");
    expect(
      recomendarAcao(mapaOkCom(), { ...CTX, soloBritaLlIpSemCorrecao: true }, 3.5, "apta_com_condicionantes")
    ).toBe("estudar_mistura_tratamento");
    expect(
      recomendarAcao(mapaOkCom(), { ...CTX, materiaOrganicaOuImpurezas: true }, 3.5, "apta_com_condicionantes")
    ).toBe("estudar_mistura_tratamento");
  });

  it("código conflitante, relatório ou anexo da origem sem dados → revisar documentação", () => {
    // Arrange
    const codigoConflitante = mapaOkCom({ codigo_da_jazida: "conflitante" });
    const semRelatorio = mapaOkCom({ relatorio_tecnico: "ausente" });
    const semAnexo = mapaOkSem(["anexo_2a"]);

    // Act/Assert
    expect(recomendarAcao(codigoConflitante, CTX, 3.5, "apta_com_condicionantes")).toBe(
      "revisar_documentacao"
    );
    expect(recomendarAcao(semRelatorio, CTX, 3.5, "apta_com_condicionantes")).toBe(
      "revisar_documentacao"
    );
    expect(recomendarAcao(semAnexo, CTX, 3.5, "apta_com_condicionantes")).toBe(
      "revisar_documentacao"
    );
  });

  it("anexo trocado pela origem: empréstimo olha anexo_2b, não anexo_2a", () => {
    // Arrange — origem empréstimo com anexo_2a ausente (item da OUTRA origem)
    const anexo2aAusente = mapaOkCom({ anexo_2a: "ausente" });
    const anexo2bAusente = mapaOkCom({ anexo_2b: "ausente" });
    const emprestimo: ContextoJazida = { ...CTX, origem: "emprestimo" };

    // Act/Assert
    expect(recomendarAcao(anexo2aAusente, emprestimo, 3.5, "apta_com_condicionantes")).toBe(
      "complementar_ensaios"
    );
    expect(recomendarAcao(anexo2bAusente, emprestimo, 3.5, "apta_com_condicionantes")).toBe(
      "revisar_documentacao"
    );
  });

  it("revisões conflitantes → depurar revisões (após documentação)", () => {
    // Arrange
    const contexto: ContextoJazida = { ...CTX, revisoesConflitantes: true };

    // Act/Assert
    expect(recomendarAcao(mapaOkCom(), contexto, 3.5, "apta_com_condicionantes")).toBe(
      "depurar_revisoes"
    );
  });

  it("default do fim da escada: complementar ensaios", () => {
    // Arrange/Act/Assert — tudo ok, nota 3,0: nenhuma condição casa
    expect(recomendarAcao(mapaOkCom(), CTX, 3.0, "apta_com_condicionantes")).toBe(
      "complementar_ensaios"
    );
  });
});

describe("T-120 — lacunasPrioritarias", () => {
  it("tudo ok e sem flags → nenhuma lacuna", () => {
    // Arrange/Act/Assert
    expect(lacunasPrioritarias(mapaOkCom(), CTX)).toEqual([]);
  });

  it("obrigatório silenciado entra como lacuna pelo seu label", () => {
    // Arrange
    const alvo = OBRIGATORIOS_CTX.find((i) => i.item_key !== "isc_cbr")!;
    const mapa = mapaOkSem([alvo.item_key]);

    // Act/Assert
    expect(lacunasPrioritarias(mapa, CTX)).toContain(alvo.label);
  });

  it("item NAO_APLICAVEL nunca é lacuna (anexo_2b ausente em jazida própria)", () => {
    // Arrange — status ausente no mapa, mas fora de escopo pela origem
    const mapa = mapaOkCom({ anexo_2b: "ausente" });

    // Act/Assert
    expect(lacunasPrioritarias(mapa, CTX)).not.toContain(labelDe("anexo_2b"));
  });

  it("flag de módulo de resiliência acrescenta a lacuna do item fora da matriz", () => {
    // Arrange
    const contexto: ContextoJazida = { ...CTX, moduloResilienciaAusente: true };

    // Act/Assert
    expect(lacunasPrioritarias(mapaOkCom(), contexto)).toContain("Parâmetros mecanicistas (MR/Poisson)");
  });

  it("ok e parcial não são lacunas — só silêncio/ausência/conflito", () => {
    // Arrange
    const mapa = mapaOkCom({ isc_cbr: "parcial" });

    // Act/Assert
    expect(lacunasPrioritarias(mapa, CTX)).toEqual([]);
  });
});

describe("T-120 — gerarParecer", () => {
  it("abre com a nota em vírgula decimal e traz a ação sugerida", () => {
    // Arrange/Act
    const parecer = gerarParecer(3.4, "inconclusiva", "subleito", "complementar_ensaios", []);

    // Assert
    expect(parecer.startsWith("Nota 3,4 — ")).toBe(true);
    expect(parecer).toContain("Ação sugerida:");
    expect(parecer).not.toContain("Lacunas prioritárias:");
  });

  it("trunca lacunas em 5 e sinaliza continuação com reticências", () => {
    // Arrange
    const seis = ["lacuna 1", "lacuna 2", "lacuna 3", "lacuna 4", "lacuna 5", "lacuna 6"];

    // Act
    const parecer = gerarParecer(3.4, "inconclusiva", "subleito", "complementar_ensaios", seis);

    // Assert
    expect(parecer).toContain("Lacunas prioritárias:");
    expect(parecer).toContain("lacuna 5");
    expect(parecer).not.toContain("lacuna 6");
    expect(parecer).toContain("…");
  });
});

describe("T-120 — gerarSugestao (orquestração)", () => {
  it("consolida conclusão/confiança/uso/ação/lacunas no jsonb `sugestao_automatica`", () => {
    // Arrange — dossiê completo, CBR 45, nota 4,5 apta
    const entrada = {
      contexto: { ...CTX, cbrMedioPct: 45 } satisfies ContextoJazida,
      statusMap: mapaOkCom(),
      nota: 4.5,
      statusTecnico: "apta_para_pavimento" as const,
      conferencia: { obrigatorios_nao_avaliados: [], cap: 3.4, aplicado: false },
    };

    // Act
    const resultado = gerarSugestao(entrada);

    // Assert — campos derivados coerentes entre si e com o jsonb
    expect(resultado.conclusao).toBe("viavel");
    expect(resultado.confianca).toBe("alta");
    expect(resultado.usoIndicado).toBe("sub_base");
    expect(resultado.insRef).toEqual(REQUISITOS_USO.sub_base.insRefs);
    expect(resultado.acaoRecomendada).toBe("liberar_estudo_pavimento");

    const jsonb = resultado.sugestaoAutomatica;
    expect(jsonb.conclusao_sugerida).toBe(resultado.conclusao);
    expect(jsonb.acao_recomendada).toBe(resultado.acaoRecomendada);
    expect(jsonb.uso_indicado).toBe(resultado.usoIndicado);
    expect(jsonb.confianca).toBe(resultado.confianca);
    expect(jsonb.lacunas_prioritarias).toEqual([]);
    expect(jsonb.parecer_sugerido.startsWith("Nota 4,5 — ")).toBe(true);
  });
});
