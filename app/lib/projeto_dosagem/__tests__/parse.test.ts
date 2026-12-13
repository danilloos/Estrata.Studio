import { describe, it, expect } from "vitest";
import { parseDosagemRaw } from "../parse";
import { DOSAGEM_FORM_SCHEMA } from "../schema";

const LIGANTE_ID = "00000000-0000-0000-0000-0000000000a1";
const MATERIAL_ID = "00000000-0000-0000-0000-0000000000b2";
const ORIGEM_ID = "00000000-0000-0000-0000-0000000000c3";

function buildFormData(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
}

describe("parseDosagemRaw", () => {
  it("extrai cabeçalho + componentes indexados em ordem crescente", () => {
    const fd = buildFormData({
      numero: "DOS-2026-001",
      tipo_ligante: "CAP 50/70",
      faixa: "B",
      temperatura_alvo: "150",
      mistura_tipo: "cbuq_tradicional",
      "comp[1][classe]": "AGREGADO",
      "comp[1][material_petreo_id]": MATERIAL_ID,
      "comp[1][percentual]": "60",
      "comp[0][classe]": "CAP",
      "comp[0][ligante_id]": LIGANTE_ID,
      "comp[0][percentual]": "5.5",
      "comp[0][origem_id]": ORIGEM_ID,
    });

    const raw = parseDosagemRaw(fd);

    expect(raw.numero).toBe("DOS-2026-001");
    expect(raw.tipo_ligante).toBe("CAP 50/70");
    expect(raw.faixa).toBe("B");
    expect(raw.temperatura_alvo).toBe(150);
    expect(raw.mistura_tipo).toBe("cbuq_tradicional");
    expect(raw.componentes).toEqual([
      { classe: "CAP", ligante_id: LIGANTE_ID, percentual: 5.5, origem_id: ORIGEM_ID },
      { classe: "AGREGADO", material_petreo_id: MATERIAL_ID, percentual: 60 },
    ]);
  });

  it("percentual aceita vírgula pt-BR", () => {
    const fd = buildFormData({
      numero: "DOS-1",
      tipo_ligante: "CAP",
      "comp[0][classe]": "CAP",
      "comp[0][ligante_id]": LIGANTE_ID,
      "comp[0][percentual]": "5,5",
    });
    const raw = parseDosagemRaw(fd);
    expect(raw.componentes?.[0]?.percentual).toBe(5.5);
  });

  it("componentes ausente retorna array vazio (schema acusa min(1))", () => {
    const fd = buildFormData({ numero: "DOS-1", tipo_ligante: "CAP" });
    const raw = parseDosagemRaw(fd);
    expect(raw.componentes).toEqual([]);
  });

  it("ids vazios viram undefined (select não preenchido)", () => {
    const fd = buildFormData({
      numero: "DOS-1",
      tipo_ligante: "CAP",
      "comp[0][classe]": "AGREGADO",
      "comp[0][material_petreo_id]": "",
      "comp[0][percentual]": "60",
    });
    const raw = parseDosagemRaw(fd);
    expect(raw.componentes?.[0]?.material_petreo_id).toBeUndefined();
  });

  it("temperatura/faixa/mistura vazias viram undefined", () => {
    const fd = buildFormData({
      numero: "DOS-1",
      tipo_ligante: "CAP",
      temperatura_alvo: "",
      faixa: "",
      mistura_tipo: "",
      "comp[0][classe]": "CAP",
      "comp[0][ligante_id]": LIGANTE_ID,
      "comp[0][percentual]": "5",
    });
    const raw = parseDosagemRaw(fd);
    expect(raw.temperatura_alvo).toBeUndefined();
    expect(raw.faixa).toBeUndefined();
    expect(raw.mistura_tipo).toBeUndefined();
  });

  it("ativo respeita 'on' (checkbox marcado) e ausência (desmarcado)", () => {
    const base = {
      numero: "DOS-1",
      tipo_ligante: "CAP",
      "comp[0][classe]": "CAP",
      "comp[0][ligante_id]": LIGANTE_ID,
      "comp[0][percentual]": "5",
    };
    expect(parseDosagemRaw(buildFormData({ ...base, ativo: "on" })).ativo).toBe(true);
    expect(parseDosagemRaw(buildFormData(base)).ativo).toBe(false);
  });

  it("integra com DOSAGEM_FORM_SCHEMA — form completo passa", () => {
    const fd = buildFormData({
      numero: "DOS-2026-001",
      tipo_ligante: "CAP 50/70",
      ativo: "on",
      "comp[0][classe]": "CAP",
      "comp[0][ligante_id]": LIGANTE_ID,
      "comp[0][percentual]": "5,5",
      "comp[1][classe]": "AGREGADO",
      "comp[1][material_petreo_id]": MATERIAL_ID,
      "comp[1][percentual]": "94,5",
    });
    const parsed = DOSAGEM_FORM_SCHEMA.safeParse(parseDosagemRaw(fd));
    expect(parsed.success).toBe(true);
  });
});
