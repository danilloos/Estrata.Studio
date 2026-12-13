import { describe, it, expect } from "vitest";
import {
  isLiganteCategoria,
  isMaterialPetreoCategoria,
  LIGANTE_FORM_SCHEMA,
  MATERIAL_PETREO_FORM_SCHEMA,
} from "../schema";

describe("isLiganteCategoria", () => {
  it("aceita as 6 categorias canônicas", () => {
    expect(isLiganteCategoria("cap_convencional")).toBe(true);
    expect(isLiganteCategoria("cap_modificado_polimero")).toBe(true);
    expect(isLiganteCategoria("cap_modificado_borracha")).toBe(true);
    expect(isLiganteCategoria("asfalto_diluido")).toBe(true);
    expect(isLiganteCategoria("emulsao_convencional")).toBe(true);
    expect(isLiganteCategoria("emulsao_modificada")).toBe(true);
  });

  it("rejeita string arbitrária", () => {
    expect(isLiganteCategoria("qualquer_coisa")).toBe(false);
  });
});

describe("isMaterialPetreoCategoria", () => {
  it("aceita as 3 categorias canônicas", () => {
    expect(isMaterialPetreoCategoria("petreo")).toBe(true);
    expect(isMaterialPetreoCategoria("solo_nobre")).toBe(true);
    expect(isMaterialPetreoCategoria("reciclado_rap")).toBe(true);
  });

  it("rejeita string arbitrária", () => {
    expect(isMaterialPetreoCategoria("outra")).toBe(false);
  });
});

describe("LIGANTE_FORM_SCHEMA", () => {
  it("aceita payload mínimo válido", () => {
    const result = LIGANTE_FORM_SCHEMA.safeParse({
      codigo: "CAP-50-70",
      nome: "CAP 50/70",
      categoria: "cap_convencional",
      ativo: true,
    });
    expect(result.success).toBe(true);
  });

  it("rejeita categoria inválida", () => {
    const result = LIGANTE_FORM_SCHEMA.safeParse({
      codigo: "CAP-50-70",
      nome: "CAP 50/70",
      categoria: "invalida",
      ativo: true,
    });
    expect(result.success).toBe(false);
  });

  it("rejeita URL de referência mal formada", () => {
    const result = LIGANTE_FORM_SCHEMA.safeParse({
      codigo: "CAP-50-70",
      nome: "CAP 50/70",
      categoria: "cap_convencional",
      url_referencia: "não é url",
      ativo: true,
    });
    expect(result.success).toBe(false);
  });

  it("aceita url_referencia vazia (transforma para undefined)", () => {
    const result = LIGANTE_FORM_SCHEMA.safeParse({
      codigo: "CAP-50-70",
      nome: "CAP 50/70",
      categoria: "cap_convencional",
      url_referencia: "",
      ativo: true,
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.url_referencia).toBeUndefined();
  });
});

describe("MATERIAL_PETREO_FORM_SCHEMA", () => {
  it("aceita payload mínimo válido", () => {
    const result = MATERIAL_PETREO_FORM_SCHEMA.safeParse({
      codigo: "PETREO-BRITA0",
      nome: "Brita 0",
      categoria: "petreo",
      ativo: true,
    });
    expect(result.success).toBe(true);
  });

  it("aceita densidades numéricas positivas", () => {
    const result = MATERIAL_PETREO_FORM_SCHEMA.safeParse({
      codigo: "PETREO-BRITA0",
      nome: "Brita 0",
      categoria: "petreo",
      densidade_solta_t_m3: 1.45,
      densidade_compactada_t_m3: 1.55,
      densidade_real_t_m3: 2.68,
      ativo: true,
    });
    expect(result.success).toBe(true);
  });

  it("rejeita densidade negativa", () => {
    const result = MATERIAL_PETREO_FORM_SCHEMA.safeParse({
      codigo: "PETREO-BRITA0",
      nome: "Brita 0",
      categoria: "petreo",
      densidade_solta_t_m3: -1,
      ativo: true,
    });
    expect(result.success).toBe(false);
  });
});

// T-224 F4 (B-19): a URL vira link na tela; `javascript:`/`data:` executariam código.
describe("T-224 F4 url_referencia só http/https", () => {
  const ligante = { codigo: "CAP-50-70", nome: "CAP 50/70", categoria: "cap_convencional", ativo: true };
  const petreo = { codigo: "PETREO-BRITA0", nome: "Brita 0", categoria: "petreo", ativo: true };

  it.each(["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "ftp://x.org/a", "vbscript:msgbox(1)"])(
    "recusa %s nos dois schemas",
    (url) => {
      expect(LIGANTE_FORM_SCHEMA.safeParse({ ...ligante, url_referencia: url }).success).toBe(false);
      expect(MATERIAL_PETREO_FORM_SCHEMA.safeParse({ ...petreo, url_referencia: url }).success).toBe(false);
    }
  );

  it.each(["https://www.gov.br/anp/norma.pdf", "http://dnit.gov.br/x", "HTTPS://Exemplo.org"])("aceita %s", (url) => {
    expect(LIGANTE_FORM_SCHEMA.safeParse({ ...ligante, url_referencia: url }).success).toBe(true);
    expect(MATERIAL_PETREO_FORM_SCHEMA.safeParse({ ...petreo, url_referencia: url }).success).toBe(true);
  });
});
