import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ user: { id: "u-1" } as { id: string } | null, resposta: {} as Record<string, unknown> }));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: h.user } }) } }),
}));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false, respostaRateLimit: () => new Response(null, { status: 429 }) }));
vi.mock("@/lib/brasilapi/client", () => ({
  isCnpjValido: () => true,
  normalizarCnpj: (c: string) => c,
  fetchCnpj: async () => h.resposta,
}));

import { GET } from "../route";

const RESPOSTA = {
  cnpj: "12345678000199",
  razao_social: "ACME LTDA",
  nome_fantasia: "ACME",
  descricao_situacao_cadastral: "ATIVA",
  cnae_fiscal: 4211101,
  cnae_fiscal_descricao: "Rodovias",
  descricao_tipo_de_logradouro: "RUA",
  logradouro: "A",
  numero: "1",
  complemento: "SALA 2",
  bairro: "CENTRO",
  municipio: "SALVADOR",
  uf: "BA",
  cep: "40000000",
  ddd_telefone_1: "7133334444",
  ddd_telefone_2: "7199998888",
  email: "socio@acme.com",
  capital_social: 1000,
  qsa: [{ nome_socio: "FULANO", cnpj_cpf_do_socio: "***123456**" }],
};

async function chamar() {
  const r = await GET({} as NextRequest, { params: Promise.resolve({ cnpj: "12345678000199" }) });
  return { status: r.status, cache: r.headers.get("Cache-Control"), json: (await r.json()) as { ok: boolean; data?: Record<string, unknown> } };
}

beforeEach(() => {
  h.user = { id: "u-1" };
  h.resposta = RESPOSTA;
});

describe("GET /api/brasilapi/cnpj/[cnpj] (T260b, DECISÃO-87 D16)", () => {
  it("devolve ao navegador só os campos gravados + o telefone da empresa que a tela de empreiteira usa", async () => {
    const r = await chamar();
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    const d = r.json.data ?? {};
    expect(d.razao_social).toBe("ACME LTDA");
    expect(d.cep).toBe("40000000");
    expect(d.ddd_telefone_1).toBe("7133334444");
    for (const k of ["qsa", "email", "ddd_telefone_2", "capital_social", "cnpj"]) expect(d).not.toHaveProperty(k);
  });

  it("resposta não fica em cache (nem no navegador)", async () => {
    expect((await chamar()).cache).toBe("private, no-store");
  });

  it("sem sessão = 401", async () => {
    h.user = null;
    expect((await chamar()).status).toBe(401);
  });
});
