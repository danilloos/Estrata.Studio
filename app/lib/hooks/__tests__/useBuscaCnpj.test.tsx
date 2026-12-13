/**
 * Testes do useBuscaCnpj (T-62 — suite nova do passe visual T-48).
 *
 * Motivação: o tipo `CnpjResponse` historicamente declarava `endereco`
 * aninhado — formato que o cnpj/v1 da BrasilAPI NUNCA retornou (payload é
 * FLAT). Os testes dos 3 FormPanels mockam o hook inteiro e o client.test
 * mockava o payload no formato errado, então o TypeError de runtime
 * (falso "Falha de rede ao buscar CNPJ") nunca foi pego. Aqui o parse é
 * exercitado de ponta a ponta com o payload REAL (medido ao vivo contra
 * brasilapi.com.br em 2026-08-16, ex. CNPJ 00000000000191).
 *
 * O hook preenche inputs via document.querySelector (DOM direto), então o
 * harness monta os inputs no body em vez de mockar o hook.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useBuscaCnpj } from "../useBuscaCnpj";

// Payload FLAT real do cnpj/v1 (ver cabeçalho do arquivo).
const PAYLOAD_FLAT = {
  razao_social: "BANCO DO BRASIL SA",
  nome_fantasia: "DIRECAO GERAL",
  cnpj: "00000000000191",
  descricao_situacao_cadastral: "ATIVA",
  cnae_fiscal_descricao: "Bancos múltiplos, com carteira comercial",
  ddd_telefone_1: "6134939002",
  descricao_tipo_de_logradouro: "EDIF",
  logradouro: "SAF/SUL QUADRA 3 LOTE 3",
  numero: "0",
  complemento: "",
  bairro: "ZONA CIVICO-ADMINISTRATIVA",
  municipio: "BRASILIA",
  codigo_municipio: 9701,
  codigo_municipio_ibge: 5300108,
  uf: "DF",
  cep: "70040912",
};

/** Monta inputs com os `name`s que o hook preenche; devolve getter de valor. */
function montarInputs(names: string[]): (name: string) => string {
  for (const name of names) {
    const el = document.createElement("input");
    el.name = name;
    document.body.appendChild(el);
  }
  return (name: string) =>
    (document.querySelector(`[name="${name}"]`) as HTMLInputElement).value;
}

function limparInputs(): void {
  document.body.innerHTML = "";
}

describe("useBuscaCnpj — parse do payload real (flat)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    limparInputs();
  });

  it("preenche razão social, situação, CNAE e endereço FLAT (T-62 regressão)", async () => {
    const valor = montarInputs([
      "razao_social",
      "nome_fantasia",
      "situacao_cadastral",
      "cnae_descricao",
      "municipio",
      "uf",
      "cep",
    ]);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, data: PAYLOAD_FLAT }),
    }) as unknown as typeof fetch;

    const { result } = renderHook(() =>
      useBuscaCnpj({ entidadeLabel: "deste fornecedor" })
    );

    act(() => result.current.setCnpjInput("00000000000191"));
    await act(async () => {
      await result.current.handleBuscarCnpj();
    });

    expect(valor("razao_social")).toBe("BANCO DO BRASIL SA");
    expect(valor("situacao_cadastral")).toBe("ATIVA");
    expect(valor("cnae_descricao")).toBe(
      "Bancos múltiplos, com carteira comercial"
    );
    // O bug original: data.endereco.municipio → TypeError → falso erro de rede.
    expect(valor("municipio")).toBe("BRASILIA");
    expect(valor("uf")).toBe("DF");
    expect(valor("cep")).toBe("70040912");
    expect(result.current.buscaErro).toBeNull();
  });

  it("T-260 (D16): o campo oculto guarda só os campos permitidos, sem sócios nem telefone", async () => {
    montarInputs(["razao_social"]);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, data: { ...PAYLOAD_FLAT, qsa: [{ nome_socio: "FULANO" }], email: "a@b.com" } }),
    }) as unknown as typeof fetch;
    const { result } = renderHook(() => useBuscaCnpj({ entidadeLabel: "deste fornecedor" }));
    act(() => result.current.setCnpjInput("00000000000191"));
    await act(async () => {
      await result.current.handleBuscarCnpj();
    });
    const snap = JSON.parse(result.current.dadosSnap) as Record<string, unknown>;
    expect(snap.razao_social).toBe("BANCO DO BRASIL SA");
    expect(snap.municipio).toBe("BRASILIA");
    for (const k of ["qsa", "email", "ddd_telefone_1", "cnpj"]) expect(snap).not.toHaveProperty(k);
    expect(snap.descricao_tipo_de_logradouro).toBe("EDIF");
    expect(snap).toHaveProperty("complemento");
  });

  it("situação não-ATIVA gera alerta sem bloquear o preenchimento", async () => {
    const valor = montarInputs(["razao_social", "municipio"]);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        data: { ...PAYLOAD_FLAT, descricao_situacao_cadastral: "SUSPENSA" },
      }),
    }) as unknown as typeof fetch;

    const { result } = renderHook(() =>
      useBuscaCnpj({ entidadeLabel: "desta usina" })
    );

    act(() => result.current.setCnpjInput("00000000000191"));
    await act(async () => {
      await result.current.handleBuscarCnpj();
    });

    expect(valor("razao_social")).toBe("BANCO DO BRASIL SA");
    expect(result.current.buscaAlerta).toContain("SUSPENSA");
    expect(result.current.buscaAlerta).toContain("desta usina");
    expect(result.current.buscaErro).toBeNull();
  });

  it("CNPJ com menos de 14 dígitos: erro local, sem fetch", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { result } = renderHook(() =>
      useBuscaCnpj({ entidadeLabel: "deste fornecedor" })
    );

    await act(async () => {
      result.current.setCnpjInput("123");
      await result.current.handleBuscarCnpj();
    });

    expect(result.current.buscaErro).toContain("14 dígitos");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("onData específico da entidade recebe o payload e o setVal", async () => {
    const valor = montarInputs(["cep"]);
    const onData = vi.fn((data, setVal) => {
      setVal("cep", data.cep);
    });
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, data: PAYLOAD_FLAT }),
    }) as unknown as typeof fetch;

    const { result } = renderHook(() =>
      useBuscaCnpj({ entidadeLabel: "desta empreiteira", onData })
    );

    act(() => result.current.setCnpjInput("00000000000191"));
    await act(async () => {
      await result.current.handleBuscarCnpj();
    });

    expect(onData).toHaveBeenCalledTimes(1);
    expect(valor("cep")).toBe("70040912");
  });
});
