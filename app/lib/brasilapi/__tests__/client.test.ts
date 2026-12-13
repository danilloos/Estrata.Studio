/**
 * Testes do client BrasilAPI (T-BrasilAPI).
 *
 * Mock do `fetch` global para simular respostas da BrasilAPI sem chamada
 * de rede real. Cobertura: happy path CNPJ/CEP, 404, timeout, dados parciais,
 * normalização de input (pontuação), validação de formato.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchCnpj,
  fetchCep,
  normalizarCnpj,
  normalizarCep,
  isCnpjValido,
  isCepValido,
} from "../client";

// T-260 (DECISÃO-97): o cache de 24 h do CNPJ é o `unstable_cache` do Next
// sobre a resposta JÁ REDUZIDA; no teste, passa direto.
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn }));

// ----------------------------------------------------------------------------
// Helpers de normalização (funções puras — sem mock necessário)
// ----------------------------------------------------------------------------

describe("Normalização de input", () => {
  it("normalizarCnpj remove pontuação", () => {
    expect(normalizarCnpj("12.345.678/0001-90")).toBe("12345678000190");
    expect(normalizarCnpj("12345678000190")).toBe("12345678000190");
    expect(normalizarCnpj("  12.345  ")).toBe("12345");
  });

  it("normalizarCep remove hífen", () => {
    expect(normalizarCep("01000-000")).toBe("01000000");
    expect(normalizarCep("01000000")).toBe("01000000");
  });

  it("isCnpjValido requer 14 dígitos", () => {
    expect(isCnpjValido("12345678000190")).toBe(true);
    expect(isCnpjValido("12.345.678/0001-90")).toBe(true);
    expect(isCnpjValido("123")).toBe(false);
    expect(isCnpjValido("")).toBe(false);
  });

  it("isCepValido requer 8 dígitos", () => {
    expect(isCepValido("01000000")).toBe(true);
    expect(isCepValido("01000-000")).toBe(true);
    expect(isCepValido("0100")).toBe(false);
  });
});

// ----------------------------------------------------------------------------
// fetchCnpj — mock global
// ----------------------------------------------------------------------------

// Formato FLAT do cnpj/v1 real (T-62: espelha o payload medido ao vivo —
// ex. CNPJ 00000000000191; endereço NÃO vem aninhado).
const MOCK_CNPJ_RESPONSE = {
  razao_social: "EMPRESA TESTE LTDA",
  nome_fantasia: "Teste",
  cnpj: "12345678000190",
  capital_social: 100000,
  porte: "DEMAIS",
  descricao_situacao_cadastral: "ATIVA",
  data_situacao_cadastral: "2010-01-01",
  situacao_especial: null,
  data_situacao_especial: null,
  descricao_tipo_de_logradouro: "RUA",
  logradouro: "DAS FLORES",
  numero: "100",
  complemento: "",
  bairro: "CENTRO",
  municipio: "SAO PAULO",
  codigo_municipio: 7107,
  codigo_municipio_ibge: 3550308,
  uf: "SP",
  cep: "01000000",
  cnae_fiscal: 4211101,
  cnae_fiscal_descricao: "Construção de rodovias e ferrovias",
  cnaes_secundarios: [],
  ddd_telefone_1: "11 3333-4444",
  ddd_telefone_2: "",
  email: null,
  data_inicio_atividade: "2010-01-01",
  descricao_identificador_matriz_filial: "MATRIZ",
};

describe("fetchCnpj", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("retorna dados cadastrais em happy path", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => MOCK_CNPJ_RESPONSE,
    }) as unknown as typeof fetch;

    const result = await fetchCnpj("12345678000190");
    expect(result.razao_social).toBe("EMPRESA TESTE LTDA");
    expect(result.descricao_situacao_cadastral).toBe("ATIVA");
    expect(result.municipio).toBe("SAO PAULO");
    expect(result.uf).toBe("SP");
  });

  it("T-260: guarda e devolve só os campos permitidos (sem sócios, e-mail) e não usa o cache HTTP do Next", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ...MOCK_CNPJ_RESPONSE,
        email: "socio@exemplo.com",
        qsa: [{ nome_socio: "FULANO DE TAL", faixa_etaria: "Entre 41 a 50 anos" }],
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = (await fetchCnpj("12345678000190")) as unknown as Record<string, unknown>;
    expect(result.razao_social).toBe("EMPRESA TESTE LTDA");
    expect(result.ddd_telefone_1).toBe("11 3333-4444");
    expect(result).not.toHaveProperty("qsa");
    expect(result).not.toHaveProperty("email");
    const init = fetchMock.mock.calls[0][1] as RequestInit & { next?: unknown };
    expect(init.cache).toBe("no-store");
    expect(init.next).toBeUndefined();
  });

  it("aceita CNPJ formatado (normaliza para 14 dígitos)", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => MOCK_CNPJ_RESPONSE,
    });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    await fetchCnpj("12.345.678/0001-90");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://brasilapi.com.br/api/cnpj/v1/12345678000190",
      // T-260: CNPJ sem cache HTTP do Next; o cache de 24 h é o unstable_cache da versão reduzida.
      expect.objectContaining({ cache: "no-store" })
    );
  });

  it("lança erro quando CNPJ não tem 14 dígitos", async () => {
    globalThis.fetch = vi.fn() as unknown as typeof fetch;

    await expect(fetchCnpj("123")).rejects.toMatchObject({
      erro: "nao_encontrado",
      mensagem: expect.stringContaining("14 dígitos"),
    });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("lança nao_encontrado em HTTP 404", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
    }) as unknown as typeof fetch;

    await expect(fetchCnpj("99999999000199")).rejects.toMatchObject({
      erro: "nao_encontrado",
    });
  });

  it("lança rate_limit em HTTP 429", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
    }) as unknown as typeof fetch;

    await expect(fetchCnpj("12345678000190")).rejects.toMatchObject({
      erro: "rate_limit",
    });
  });

  it("lança indisponivel em HTTP 500", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
    }) as unknown as typeof fetch;

    await expect(fetchCnpj("12345678000190")).rejects.toMatchObject({
      erro: "indisponivel",
    });
  });

  it("lança timeout quando fetch aborta (AbortError)", async () => {
    const abortError = new DOMException("The user aborted a request", "AbortError");
    globalThis.fetch = vi.fn().mockRejectedValue(abortError) as unknown as typeof fetch;

    await expect(fetchCnpj("12345678000190")).rejects.toMatchObject({
      erro: "timeout",
    });
  });
});

// ----------------------------------------------------------------------------
// fetchCep — mock global
// ----------------------------------------------------------------------------

const MOCK_CEP_RESPONSE = {
  cep: "01000000",
  street: "Rua das Flores",
  neighborhood: "Centro",
  city: "São Paulo",
  state: "SP",
  location: {
    type: "Point",
    coordinates: { longitude: "-46.6333", latitude: "-23.5505" },
  },
  ddd: "11",
};

describe("fetchCep", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("retorna endereço em happy path", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => MOCK_CEP_RESPONSE,
    }) as unknown as typeof fetch;

    const result = await fetchCep("01000000");
    expect(result.city).toBe("São Paulo");
    expect(result.state).toBe("SP");
    expect(result.location?.coordinates.latitude).toBe("-23.5505");
  });

  it("aceita CEP com hífen (normaliza)", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => MOCK_CEP_RESPONSE,
    });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    await fetchCep("01000-000");
    expect(mockFetch).toHaveBeenCalledWith(
      "https://brasilapi.com.br/api/cep/v2/01000000",
      expect.anything()
    );
  });

  it("lança erro quando CEP não tem 8 dígitos", async () => {
    globalThis.fetch = vi.fn() as unknown as typeof fetch;
    await expect(fetchCep("0100")).rejects.toMatchObject({
      erro: "nao_encontrado",
    });
  });

  it("lança nao_encontrado em HTTP 404", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
    }) as unknown as typeof fetch;

    await expect(fetchCep("00000000")).rejects.toMatchObject({
      erro: "nao_encontrado",
    });
  });
});
