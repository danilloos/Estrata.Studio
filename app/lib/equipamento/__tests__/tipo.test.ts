import { describe, it, expect } from "vitest";
import { EQUIPAMENTO_FORM_SCHEMA, EQUIPAMENTO_TIPOS, EQUIPAMENTO_TIPO_LABEL } from "../schema";
import { literaisDaRestricao } from "@/lib/__tests__/base_sql";

/** T-250 4a-b (DECISÃO-80): tipo do equipamento; só termômetro calibrado registra saída de carga. */
const base = { descricao: "Termômetro digital", ativo: true, tipos_ensaio: [] };

describe("tipo do equipamento", () => {
  it("vazio = sem tipo (equipamentos antigos); termometro aceito; outro valor recusado", () => {
    const vazio = EQUIPAMENTO_FORM_SCHEMA.safeParse({ ...base, tipo: "" });
    expect(vazio.success && vazio.data.tipo).toBeNull();
    const t = EQUIPAMENTO_FORM_SCHEMA.safeParse({ ...base, tipo: "termometro" });
    expect(t.success && t.data.tipo).toBe("termometro");
    expect(EQUIPAMENTO_FORM_SCHEMA.safeParse({ ...base, tipo: "balanca" }).success).toBe(false);
  });

  it("rótulo para cada tipo", () => {
    for (const t of EQUIPAMENTO_TIPOS) expect(EQUIPAMENTO_TIPO_LABEL[t]).toBeTruthy();
  });

  it("paridade com o CHECK equipamento_tipo_check", () => {
    expect(literaisDaRestricao("equipamento_tipo_check").sort()).toEqual([...EQUIPAMENTO_TIPOS].sort());
  });
});
