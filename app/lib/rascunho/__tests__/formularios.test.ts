import { describe, expect, it } from "vitest";
import { sanearDescarga, sanearDosagem, sanearNc } from "../formularios";
import { TAREFA_PRIORIDADE_LABEL } from "@/lib/domain/tarefa";

const CAT = { ligantes: ["lig-1"], materiais: ["mat-1"], origens: ["jaz-1"] };

describe("sanearDosagem — valor que não cabe mais é ignorado campo a campo", () => {
  it("mantém o que ainda é válido", () => {
    const r = sanearDosagem(
      {
        numero: "DOS-1", tipo_ligante: "CAP 50/70", faixa: "C", temperatura_alvo: 155, mistura_tipo: "cbuq_tradicional", ativo: false,
        componentes: [{ classe: "CAP", ligante_id: "lig-1", percentual: 5 }, { classe: "AGREGADO", material_petreo_id: "mat-1", origem_id: "jaz-1", percentual: 95 }],
        curva: { "200": "5,5" },
      },
      CAT
    );
    expect(r).toMatchObject({ numero: "DOS-1", tipo_ligante: "CAP 50/70", faixa: "C", temperatura_alvo: 155, ativo: false });
    expect((r.componentes as unknown[]).length).toBe(2);
    expect(r.curva).toEqual({ "200": "5,5" });
  });

  it("ignora ligante, material e jazida que deixaram de existir, tipo errado e peneira desconhecida", () => {
    const r = sanearDosagem(
      {
        numero: 12, mistura_tipo: "nao_existe", temperatura_alvo: "abc",
        componentes: [{ classe: "CAP", ligante_id: "sumiu", percentual: "x" }, { classe: "INVENTADA", material_petreo_id: "mat-1", origem_id: "sumiu", percentual: 10 }],
        curva: { "200": "5", "999": "1", "4": 7 },
      },
      CAT
    );
    expect(r.numero).toBeUndefined();
    expect(r.mistura_tipo).toBeUndefined();
    expect(r.temperatura_alvo).toBeUndefined();
    const [c0, c1] = r.componentes as Record<string, unknown>[];
    expect(c0.ligante_id).toBeUndefined();
    expect(c0.percentual).toBeUndefined();
    expect(c1.classe).toBe("AGREGADO");
    expect(c1.material_petreo_id).toBe("mat-1");
    expect(c1.origem_id).toBeUndefined();
    expect(r.curva).toEqual({ "200": "5" });
  });

  it("entrada que não é objeto/lista não quebra", () => {
    expect(() => sanearDosagem({ componentes: "x", curva: 5 }, CAT)).not.toThrow();
    expect(sanearDosagem({ componentes: "x", curva: 5 }, CAT).componentes).toBeUndefined();
  });
});

describe("sanearNc", () => {
  it("mantém o válido e ignora origem, prioridade e prazo inválidos", () => {
    expect(sanearNc({ titulo: "Trinca", descricao: "x".repeat(2500), origem_nc: "inspecao_campo", prioridade: "urgente", prazo: "2026-12-31" })).toMatchObject({
      titulo: "Trinca", origem_nc: "inspecao_campo", prioridade: "urgente", prazo: "2026-12-31",
    });
    expect(sanearNc({ descricao: "x".repeat(2500) }).descricao).toHaveLength(2000);
    const r = sanearNc({ origem_nc: "removida", prioridade: "critica", prazo: "31/12/2026", titulo: 5 });
    expect(r).toEqual({});
  });

  it("prioridade: aceita exatamente as da fonte única (lib/domain/tarefa), nada além", () => {
    for (const p of Object.keys(TAREFA_PRIORIDADE_LABEL)) expect(sanearNc({ prioridade: p }).prioridade).toBe(p);
    expect(sanearNc({ prioridade: "critica" }).prioridade).toBeUndefined();
  });
});

const OPC = { rodovias: ["BR-116"], termometros: ["t-1"], aplicacoes: ["ap-1"], trechos: ["tr-1"], periodos: ["p-1"] };

describe("sanearDescarga", () => {
  it("mantém o que ainda existe", () => {
    expect(
      sanearDescarga(
        { hora: "09:30", rodovia: "BR-116", km: "12,300", faixa: "faixa_a", temperatura_c: "150", termometro_id: "t-1", aplicacao_id: "ap-1", justificativa_obra: "motivo" },
        OPC
      )
    ).toMatchObject({ hora: "09:30", rodovia: "BR-116", km: "12,300", temperatura_c: "150", termometro_id: "t-1", aplicacao_id: "ap-1", justificativa_obra: "motivo" });
  });

  it("ignora rodovia, termômetro, aplicação, trecho, período e faixa que não existem mais", () => {
    const r = sanearDescarga(
      { hora: "9h", rodovia: "BR-999", faixa: "faixa_x", termometro_id: "sumiu", aplicacao_id: "sumiu", nova: { trecho_id: "sumiu", motivo: "x", espessura_mm: "40" }, periodo_medicao_id: "sumiu" },
      OPC
    );
    expect(r).toEqual({ nova: { espessura_mm: "40" } });
  });

  it("aplicação 'nova' é aceita", () => {
    expect(sanearDescarga({ aplicacao_id: "nova" }, OPC)).toEqual({ aplicacao_id: "nova" });
  });
});
