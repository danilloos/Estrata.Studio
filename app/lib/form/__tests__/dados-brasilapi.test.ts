import { describe, it, expect } from "vitest";
import { lerDadosBrasilapi } from "@/lib/form/dados-brasilapi";

function fd(valor?: string): FormData {
  const f = new FormData();
  if (valor !== undefined) f.set("dados_brasilapi", valor);
  return f;
}

describe("lerDadosBrasilapi (T-260, D16)", () => {
  it("o JSON enviado pelo navegador é reduzido antes de gravar: sócios e contato ficam de fora", () => {
    const enviado = JSON.stringify({
      razao_social: "ACME LTDA",
      municipio: "SALVADOR",
      email: "socio@acme.com",
      qsa: [{ nome_socio: "FULANO" }],
    });
    expect(lerDadosBrasilapi(fd(enviado))).toEqual({ razao_social: "ACME LTDA", municipio: "SALVADOR" });
  });

  it("campo vazio, ausente ou JSON malformado → nulo", () => {
    expect(lerDadosBrasilapi(fd())).toBeNull();
    expect(lerDadosBrasilapi(fd("  "))).toBeNull();
    expect(lerDadosBrasilapi(fd("{quebrado"))).toBeNull();
  });

  it("JSON que não é objeto → nulo", () => {
    expect(lerDadosBrasilapi(fd("[1,2]"))).toBeNull();
    expect(lerDadosBrasilapi(fd('"texto"'))).toBeNull();
  });
});
