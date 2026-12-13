import { describe, it, expect } from "vitest";
import { BRASILAPI_CAMPOS_GRAVADOS, reduzirDadosBrasilapi } from "@/lib/domain/brasilapi";

// Resposta do cnpj/v1 com sócios (QSA), contato e outros campos que NÃO podem ser gravados (DECISÃO-87 D16).
const RESPOSTA = {
  cnpj: "12345678000199",
  razao_social: "CONSTRUTORA EXEMPLO LTDA",
  nome_fantasia: "EXEMPLO",
  descricao_situacao_cadastral: "ATIVA",
  data_situacao_cadastral: "2005-11-03",
  cnae_fiscal: 4211101,
  cnae_fiscal_descricao: "Construção de rodovias e ferrovias",
  cnaes_secundarios: [{ codigo: 4313400, descricao: "Obras de terraplenagem" }],
  descricao_tipo_de_logradouro: "RUA",
  logradouro: "DAS FLORES",
  numero: "100",
  complemento: "SALA 2",
  bairro: "CENTRO",
  municipio: "SALVADOR",
  codigo_municipio_ibge: 2927408,
  uf: "BA",
  cep: "40000000",
  ddd_telefone_1: "7133334444",
  email: "socio@exemplo.com.br",
  capital_social: 100000,
  qsa: [{ nome_socio: "FULANO DE TAL", cnpj_cpf_do_socio: "***123456**", qualificacao_socio: "Sócio-Administrador" }],
};

describe("reduzirDadosBrasilapi (DECISÃO-87 D16)", () => {
  it("guarda só razão social, fantasia, endereço, situação e CNAE principal", () => {
    expect(reduzirDadosBrasilapi(RESPOSTA)).toEqual({
      razao_social: "CONSTRUTORA EXEMPLO LTDA",
      nome_fantasia: "EXEMPLO",
      descricao_tipo_de_logradouro: "RUA",
      logradouro: "DAS FLORES",
      numero: "100",
      complemento: "SALA 2",
      bairro: "CENTRO",
      municipio: "SALVADOR",
      uf: "BA",
      cep: "40000000",
      descricao_situacao_cadastral: "ATIVA",
      cnae_fiscal: 4211101,
      cnae_fiscal_descricao: "Construção de rodovias e ferrovias",
    });
  });

  it("não deixa passar sócios, e-mail, telefone nem capital", () => {
    const r = reduzirDadosBrasilapi(RESPOSTA) as Record<string, unknown>;
    for (const k of ["qsa", "email", "ddd_telefone_1", "capital_social", "cnaes_secundarios", "cnpj"]) {
      expect(r).not.toHaveProperty(k);
    }
  });

  it("campo ausente na resposta não vira chave nova", () => {
    expect(reduzirDadosBrasilapi({ razao_social: "X", qsa: [] })).toEqual({ razao_social: "X" });
  });

  it("nulo, lista ou valor que não é objeto → nulo (nada é gravado)", () => {
    expect(reduzirDadosBrasilapi(null)).toBeNull();
    expect(reduzirDadosBrasilapi(undefined)).toBeNull();
    expect(reduzirDadosBrasilapi([RESPOSTA])).toBeNull();
    expect(reduzirDadosBrasilapi("texto")).toBeNull();
  });

  it("objeto sem nenhum campo permitido → nulo", () => {
    expect(reduzirDadosBrasilapi({ qsa: [{ nome_socio: "A" }] })).toBeNull();
  });

  it("lista de campos gravados tem 13 chaves (endereço completo da empresa, T260b), sem dado de pessoa", () => {
    expect(BRASILAPI_CAMPOS_GRAVADOS).toHaveLength(13);
    expect(BRASILAPI_CAMPOS_GRAVADOS).not.toContain("qsa");
  });
});
