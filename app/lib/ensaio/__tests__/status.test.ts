import { describe, it, expect } from "vitest";
import {
  ENSAIO_ETAPAS,
  ENSAIO_ETAPA_LABEL,
  ENSAIO_ETAPA_FILTER_OPTIONS,
  ENSAIO_ETAPA_FILTER_VALUES,
  ENSAIO_FAMILIAS,
  ENSAIO_FAMILIA_LABEL,
  ENSAIO_PARECERES,
  ENSAIO_PARECER_LABEL,
  ENSAIO_PARECER_FILTER_OPTIONS,
  ENSAIO_PARECER_FILTER_VALUES,
  ENSAIO_REF_TIPOS,
  ENSAIO_REF_TIPO_LABEL,
  isEnsaioEtapa,
  isEnsaioFamilia,
  isEnsaioParecer,
  isEnsaioRefTipo,
  isEnsaioEtapaFilterValue,
  isEnsaioParecerFilterValue,
  type EnsaioEtapa,
  type EnsaioFamilia,
  type EnsaioParecer,
  type EnsaioRefTipo,
} from "../status";

describe("ensaio/status", () => {
  describe("ENSAIO_ETAPAS", () => {
    it("contém exatamente 3 etapas canônicas", () => {
      expect(ENSAIO_ETAPAS).toHaveLength(3);
    });

    it("inclui usinagem/aplicacao/laboratorio", () => {
      expect(ENSAIO_ETAPAS).toContain("usinagem");
      expect(ENSAIO_ETAPAS).toContain("aplicacao");
      expect(ENSAIO_ETAPAS).toContain("laboratorio");
    });

    it("não inclui etapas de outras entidades", () => {
      expect((ENSAIO_ETAPAS as readonly string[]).includes("rascunho")).toBe(false);
    });
  });

  describe("ENSAIO_ETAPA_LABEL", () => {
    it("tem rótulo pt-BR para cada etapa", () => {
      expect(ENSAIO_ETAPA_LABEL.usinagem).toBe("Usinagem");
      expect(ENSAIO_ETAPA_LABEL.aplicacao).toBe("Aplicação");
      expect(ENSAIO_ETAPA_LABEL.laboratorio).toBe("Laboratório");
    });

    it("cobre todas as etapas canônicas", () => {
      for (const etapa of ENSAIO_ETAPAS) {
        expect(ENSAIO_ETAPA_LABEL[etapa]).toBeTruthy();
      }
    });
  });

  describe("isEnsaioEtapa", () => {
    it("aceita as 3 etapas canônicas", () => {
      expect(isEnsaioEtapa("usinagem")).toBe(true);
      expect(isEnsaioEtapa("aplicacao")).toBe(true);
      expect(isEnsaioEtapa("laboratorio")).toBe(true);
    });

    it("rejeita strings fora do domínio", () => {
      expect(isEnsaioEtapa("")).toBe(false);
      expect(isEnsaioEtapa("USINAGEM")).toBe(false); // case-sensitive
      expect(isEnsaioEtapa("campo")).toBe(false); // valor não canônico
    });

    it("restringe o tipo (typeguard)", () => {
      const input: string = "laboratorio";
      if (isEnsaioEtapa(input)) {
        const _typed: EnsaioEtapa = input;
        expect(_typed).toBe("laboratorio");
      } else {
        throw new Error("deveria ter refinado o tipo");
      }
    });
  });

  describe("ENSAIO_FAMILIAS", () => {
    it("contém exatamente 5 familias canônicas", () => {
      expect(ENSAIO_FAMILIAS).toHaveLength(5);
    });

    it("inclui as 5 familias do spec Módulo 5", () => {
      expect(ENSAIO_FAMILIAS).toContain("solos_agregados");
      expect(ENSAIO_FAMILIAS).toContain("misturas_asfalticas");
      expect(ENSAIO_FAMILIAS).toContain("ligantes");
      expect(ENSAIO_FAMILIAS).toContain("concreto_portland");
      expect(ENSAIO_FAMILIAS).toContain("geral");
    });
  });

  describe("ENSAIO_FAMILIA_LABEL", () => {
    it("tem rótulo pt-BR legível para cada familia", () => {
      expect(ENSAIO_FAMILIA_LABEL.solos_agregados).toBe("Solos / Agregados");
      expect(ENSAIO_FAMILIA_LABEL.misturas_asfalticas).toBe("Misturas Asfálticas");
      expect(ENSAIO_FAMILIA_LABEL.ligantes).toBe("Ligantes");
      expect(ENSAIO_FAMILIA_LABEL.concreto_portland).toBe("Concreto Portland");
      expect(ENSAIO_FAMILIA_LABEL.geral).toBe("Geral");
    });
  });

  describe("isEnsaioFamilia", () => {
    it("aceita as 5 familias canônicas", () => {
      for (const f of ENSAIO_FAMILIAS) {
        expect(isEnsaioFamilia(f)).toBe(true);
      }
    });

    it("rejeita valores não canônicos", () => {
      expect(isEnsaioFamilia("asfalto")).toBe(false);
      expect(isEnsaioFamilia("")).toBe(false);
      expect(isEnsaioFamilia("S O L O S")).toBe(false);
    });

    it("restringe o tipo (typeguard)", () => {
      const input: string = "ligantes";
      if (isEnsaioFamilia(input)) {
        const _typed: EnsaioFamilia = input;
        expect(_typed).toBe("ligantes");
      } else {
        throw new Error("deveria ter refinado o tipo");
      }
    });
  });

  describe("ENSAIO_REF_TIPOS", () => {
    it("contém exatamente 9 ref_tipos canônicos (4 originais + T-71: estudo_solo/estudo_concreto + T-127: ponto_coleta/amostra + T-193: sondagem_camada)", () => {
      expect(ENSAIO_REF_TIPOS).toHaveLength(9);
    });

    it("inclui os 4 tipos polimórficos originais do spec Módulo 5", () => {
      expect(ENSAIO_REF_TIPOS).toContain("lote");
      expect(ENSAIO_REF_TIPOS).toContain("rodovia_km");
      expect(ENSAIO_REF_TIPOS).toContain("projeto_dosagem");
      expect(ENSAIO_REF_TIPOS).toContain("ficha");
    });

    it("T-71: inclui estudo_solo e estudo_concreto (ambiente de Estudo)", () => {
      expect(ENSAIO_REF_TIPOS).toContain("estudo_solo");
      expect(ENSAIO_REF_TIPOS).toContain("estudo_concreto");
    });

    it("T-127: inclui ponto_coleta e amostra (ponte ensaio↔camada do domínio jazida)", () => {
      expect(ENSAIO_REF_TIPOS).toContain("ponto_coleta");
      expect(ENSAIO_REF_TIPOS).toContain("amostra");
      expect(ENSAIO_REF_TIPO_LABEL.ponto_coleta).toBe("Ponto de coleta");
      expect(ENSAIO_REF_TIPO_LABEL.amostra).toBe("Amostra");
    });
  });

  describe("T-193 sondagem_camada", () => {
    it("é ref_tipo válido, com rótulo pt-BR", () => {
      expect(ENSAIO_REF_TIPOS).toContain("sondagem_camada");
      expect(isEnsaioRefTipo("sondagem_camada")).toBe(true);
      expect(ENSAIO_REF_TIPO_LABEL.sondagem_camada).toBe("Camada de sondagem");
    });
  });

  describe("ENSAIO_REF_TIPO_LABEL", () => {
    it("tem rótulo pt-BR para cada ref_tipo", () => {
      expect(ENSAIO_REF_TIPO_LABEL.lote).toBe("Lote de usinagem");
      expect(ENSAIO_REF_TIPO_LABEL.rodovia_km).toBe("Rodovia / KM");
      expect(ENSAIO_REF_TIPO_LABEL.projeto_dosagem).toBe("Projeto de dosagem");
      expect(ENSAIO_REF_TIPO_LABEL.ficha).toBe("Ficha de ensaio");
    });
  });

  describe("isEnsaioRefTipo", () => {
    it("aceita os 4 ref_tipos canônicos", () => {
      for (const t of ENSAIO_REF_TIPOS) {
        expect(isEnsaioRefTipo(t)).toBe(true);
      }
    });

    it("rejeita strings fora do domínio", () => {
      expect(isEnsaioRefTipo("nota_fiscal")).toBe(false);
      expect(isEnsaioRefTipo("")).toBe(false);
    });

    it("restringe o tipo (typeguard)", () => {
      const input: string = "ficha";
      if (isEnsaioRefTipo(input)) {
        const _typed: EnsaioRefTipo = input;
        expect(_typed).toBe("ficha");
      } else {
        throw new Error("deveria ter refinado o tipo");
      }
    });
  });

  describe("ENSAIO_PARECERES", () => {
    it("contém exatamente 4 pareceres canônicos", () => {
      expect(ENSAIO_PARECERES).toHaveLength(4);
    });

    it("inclui aprovado/reprovado/em_curso/repetir", () => {
      expect(ENSAIO_PARECERES).toContain("aprovado");
      expect(ENSAIO_PARECERES).toContain("reprovado");
      expect(ENSAIO_PARECERES).toContain("em_curso");
      expect(ENSAIO_PARECERES).toContain("repetir");
    });

    it("não coloca valores de outras entidades (ex.: liberado)", () => {
      expect((ENSAIO_PARECERES as readonly string[]).includes("liberado")).toBe(false);
      expect((ENSAIO_PARECERES as readonly string[]).includes("valido")).toBe(false);
    });
  });

  describe("ENSAIO_PARECER_LABEL", () => {
    it("tem rótulo pt-BR legível para cada parecer", () => {
      expect(ENSAIO_PARECER_LABEL.aprovado).toBe("Aprovado");
      expect(ENSAIO_PARECER_LABEL.reprovado).toBe("Reprovado");
      expect(ENSAIO_PARECER_LABEL.em_curso).toBe("Em curso");
      expect(ENSAIO_PARECER_LABEL.repetir).toBe("Repetir");
    });
  });

  describe("isEnsaioParecer", () => {
    it("aceita os 4 pareceres canônicos", () => {
      for (const p of ENSAIO_PARECERES) {
        expect(isEnsaioParecer(p)).toBe(true);
      }
    });

    it("rejeita strings fora do domínio", () => {
      expect(isEnsaioParecer("conforme")).toBe(false);
      expect(isEnsaioParecer("")).toBe(false);
      expect(isEnsaioParecer("APROVADO")).toBe(false); // case-sensitive
    });

    it("restringe o tipo (typeguard)", () => {
      const input: string = "reprovado";
      if (isEnsaioParecer(input)) {
        const _typed: EnsaioParecer = input;
        expect(_typed).toBe("reprovado");
      } else {
        throw new Error("deveria ter refinado o tipo");
      }
    });
  });

  describe("filtros (SegmentedControl)", () => {
    it("ENSAIO_PARECER_FILTER_VALUES começa com 'todos' + 4 pareceres", () => {
      expect(ENSAIO_PARECER_FILTER_VALUES).toHaveLength(5);
      expect(ENSAIO_PARECER_FILTER_VALUES[0]).toBe("todos");
    });

    it("ENSAIO_PARECER_FILTER_OPTIONS tem label para cada valor", () => {
      expect(ENSAIO_PARECER_FILTER_OPTIONS).toHaveLength(5);
      for (const opt of ENSAIO_PARECER_FILTER_OPTIONS) {
        expect(opt.label).toBeTruthy();
      }
      expect(ENSAIO_PARECER_FILTER_OPTIONS[0]).toEqual({
        value: "todos",
        label: "Todos",
      });
    });

    it("ENSAIO_ETAPA_FILTER_VALUES começa com 'todos' + 3 etapas", () => {
      expect(ENSAIO_ETAPA_FILTER_VALUES).toHaveLength(4);
      expect(ENSAIO_ETAPA_FILTER_VALUES[0]).toBe("todos");
    });

    it("ENSAIO_ETAPA_FILTER_OPTIONS tem label para cada valor", () => {
      expect(ENSAIO_ETAPA_FILTER_OPTIONS).toHaveLength(4);
      for (const opt of ENSAIO_ETAPA_FILTER_OPTIONS) {
        expect(opt.label).toBeTruthy();
      }
    });

    it("isEnsaioParecerFilterValue aceita 'todos' + pareceres", () => {
      expect(isEnsaioParecerFilterValue("todos")).toBe(true);
      expect(isEnsaioParecerFilterValue("aprovado")).toBe(true);
      expect(isEnsaioParecerFilterValue("reprovado")).toBe(true);
      expect(isEnsaioParecerFilterValue("")).toBe(false);
      expect(isEnsaioParecerFilterValue("conforme")).toBe(false);
    });

    it("isEnsaioEtapaFilterValue aceita 'todos' + etapas", () => {
      expect(isEnsaioEtapaFilterValue("todos")).toBe(true);
      expect(isEnsaioEtapaFilterValue("usinagem")).toBe(true);
      expect(isEnsaioEtapaFilterValue("laboratorio")).toBe(true);
      expect(isEnsaioEtapaFilterValue("")).toBe(false);
      expect(isEnsaioEtapaFilterValue("campo")).toBe(false);
    });
  });
});
