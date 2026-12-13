import { describe, it, expect } from "vitest";
import {
  MATRIZ_EVIDENCIAS,
  STATUS_EVIDENCIA,
  PESO_OBRIGATORIEDADE,
  resolverObrigatoriedade,
  getItem,
  isItemKey,
} from "../matriz";
import type { ItemMatriz, JazidaItemKey } from "../matriz";

/**
 * T-119 — matriz de evidências (superconjunto 31 itens).
 * Espelha SPECS-Pavicycle.studio.md §Jazidas §3.
 */

const TODAS_AS_CHAVES = [
  "codigo_da_jazida",
  "etapa_analisada",
  "status_documental",
  "relatorio_tecnico",
  "anexo_1",
  "anexo_2a",
  "anexo_2b",
  "anexo_2c",
  "anexo_3",
  "anexo_5",
  "kmz",
  "topografia",
  "boletins_sondagem",
  "coordenadas",
  "cotas",
  "pocos",
  "horizontes_camadas",
  "ensaios_caracterizacao",
  "isc_cbr",
  "proctor_intermediario",
  "proctor_modificado",
  "hrb",
  "mct",
  "volumes",
  "amostras_lacres",
  "conclusao_original",
  "ambiental_app",
  "ambiental_cavernas",
  "ambiental_corpos_agua",
  "limpeza_decapagem",
  "estudo_mistura",
] as const satisfies readonly JazidaItemKey[];

describe("T-119 — jazida_catalogo/matriz", () => {
  it("tem exatamente 31 itens com item_key único", () => {
    expect(MATRIZ_EVIDENCIAS).toHaveLength(31);
    const keys = MATRIZ_EVIDENCIAS.map((i) => i.item_key);
    expect(new Set(keys).size).toBe(31);
  });

  it("cobre exatamente a união JazidaItemKey (sem sobra nem falta)", () => {
    expect(MATRIZ_EVIDENCIAS.map((i) => i.item_key).sort()).toEqual([...TODAS_AS_CHAVES].sort());
  });

  it("tem proveniência 26 IN §6 + 4 estrata_v103 + 1 estrata_v108", () => {
    const porProveniencia = MATRIZ_EVIDENCIAS.reduce<Record<string, number>>((acc, item) => {
      acc[item.proveniencia] = (acc[item.proveniencia] ?? 0) + 1;
      return acc;
    }, {});
    expect(porProveniencia).toEqual({
      in_secao_6: 26,
      estrata_v103: 4,
      estrata_v108: 1,
    });
  });

  describe("resolverObrigatoriedade — origem", () => {
    it("Anexo 2A é OBRIGATORIO para jazida e NAO_APLICAVEL para empréstimo", () => {
      const anexo2a = getItem("anexo_2a") as ItemMatriz;
      expect(resolverObrigatoriedade(anexo2a, { etapaAtual: 1, origem: "jazida" })).toBe("OBRIGATORIO");
      expect(resolverObrigatoriedade(anexo2a, { etapaAtual: 1, origem: "emprestimo" })).toBe("NAO_APLICAVEL");
    });

    it("Anexo 2B é o espelho do 2A (empréstimo)", () => {
      const anexo2b = getItem("anexo_2b") as ItemMatriz;
      expect(resolverObrigatoriedade(anexo2b, { etapaAtual: 1, origem: "emprestimo" })).toBe("OBRIGATORIO");
      expect(resolverObrigatoriedade(anexo2b, { etapaAtual: 1, origem: "jazida" })).toBe("NAO_APLICAVEL");
    });
  });

  describe("resolverObrigatoriedade — etapas", () => {
    it("boletins_sondagem ([2,3]): RECOMENDADO na Etapa 1, OBRIGATORIO da 2 em diante", () => {
      const item = getItem("boletins_sondagem") as ItemMatriz;
      expect(resolverObrigatoriedade(item, { etapaAtual: 1, origem: "jazida" })).toBe("RECOMENDADO");
      expect(resolverObrigatoriedade(item, { etapaAtual: 2, origem: "jazida" })).toBe("OBRIGATORIO");
      expect(resolverObrigatoriedade(item, { etapaAtual: 4, origem: "jazida" })).toBe("OBRIGATORIO");
    });

    it("amostras_lacres ([2,4]): RECOMENDADO na Etapa 1, OBRIGATORIO da 2 em diante", () => {
      const item = getItem("amostras_lacres") as ItemMatriz;
      expect(resolverObrigatoriedade(item, { etapaAtual: 1, origem: "jazida" })).toBe("RECOMENDADO");
      expect(resolverObrigatoriedade(item, { etapaAtual: 2, origem: "jazida" })).toBe("OBRIGATORIO");
    });

    it("topografia ([3]): RECOMENDADO até a Etapa 2, OBRIGATORIO da 3 em diante", () => {
      const item = getItem("topografia") as ItemMatriz;
      expect(resolverObrigatoriedade(item, { etapaAtual: 2, origem: "jazida" })).toBe("RECOMENDADO");
      expect(resolverObrigatoriedade(item, { etapaAtual: 3, origem: "jazida" })).toBe("OBRIGATORIO");
    });
  });

  describe("resolverObrigatoriedade — uso", () => {
    it("proctor_intermediario: sem destino declarado → RECOMENDADO", () => {
      const item = getItem("proctor_intermediario") as ItemMatriz;
      expect(resolverObrigatoriedade(item, { etapaAtual: 3, origem: "jazida" })).toBe("RECOMENDADO");
    });

    it("proctor_intermediario: misturas não casam com pavimentacao → RECOMENDADO", () => {
      const item = getItem("proctor_intermediario") as ItemMatriz;
      expect(
        resolverObrigatoriedade(item, { etapaAtual: 3, origem: "jazida", usosPretendidos: ["misturas"] }),
      ).toBe("RECOMENDADO");
    });

    it("proctor_intermediario: pavimentacao → OBRIGATORIO", () => {
      const item = getItem("proctor_intermediario") as ItemMatriz;
      expect(
        resolverObrigatoriedade(item, { etapaAtual: 3, origem: "jazida", usosPretendidos: ["pavimentacao"] }),
      ).toBe("OBRIGATORIO");
    });

    it("estudo_mistura: OBRIGATORIO só quando o destino é misturas", () => {
      const item = getItem("estudo_mistura") as ItemMatriz;
      expect(
        resolverObrigatoriedade(item, { etapaAtual: 3, origem: "jazida", usosPretendidos: ["misturas"] }),
      ).toBe("OBRIGATORIO");
      expect(
        resolverObrigatoriedade(item, { etapaAtual: 3, origem: "jazida", usosPretendidos: ["pavimentacao"] }),
      ).toBe("RECOMENDADO");
    });
  });

  it("resolverObrigatoriedade — 'sempre' é OBRIGATORIO em qualquer contexto", () => {
    const item = getItem("codigo_da_jazida") as ItemMatriz;
    expect(resolverObrigatoriedade(item, { etapaAtual: 1, origem: "emprestimo" })).toBe("OBRIGATORIO");
  });

  it("pesos 3:2:1 conforme ORIENTACOES Estrata", () => {
    expect(PESO_OBRIGATORIEDADE.OBRIGATORIO).toBe(3);
    expect(PESO_OBRIGATORIEDADE.RECOMENDADO).toBe(2);
    expect(PESO_OBRIGATORIEDADE.OPCIONAL).toBe(1);
  });

  it("STATUS_EVIDENCIA espelha o CHECK da mig 0063 (6 valores)", () => {
    expect(STATUS_EVIDENCIA).toEqual([
      "ok",
      "parcial",
      "ausente",
      "conflitante",
      "nao_aplicavel",
      "nao_avaliado",
    ]);
  });

  it("isItemKey valida chaves para o importador T-121 (item_key sem FK)", () => {
    expect(isItemKey("isc_cbr")).toBe(true);
    expect(isItemKey("item_inexistente")).toBe(false);
    expect(isItemKey("")).toBe(false);
  });
});
