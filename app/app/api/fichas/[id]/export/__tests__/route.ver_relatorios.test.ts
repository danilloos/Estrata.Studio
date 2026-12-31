/**
 * P-04 (decisão do dono, 2026-12-14): exportar ficha (PDF/Excel) é "Ver relatórios". Fiscal da usina e
 * apontador recebem 403 sem dado no corpo e a ficha nem é lida; os outros papéis baixam (200).
 * O papel chega à rota pela RPC `pode_ver_relatorios` (lib/auth.ts, podeVerRelatorios); aqui a RPC
 * falsa responde pela regra de `papelVeRelatorios`, para cada papel.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { USER_ROLES, papelVeFichas } from "@/lib/admin/schema";

const h = vi.hoisted(() => ({ papel: "leitor" as string, getFichaById: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false, respostaRateLimit: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "obra-1" }) }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: h.rpc,
  }),
}));
vi.mock("@/lib/ficha/assinatura_leitura", () => ({
  situacaoDaAssinatura: async () => ({ assinatura: { nome: "Pessoa Exemplo", funcao: "Laboratorista", laboratorio: "Lab", em: "2031-08-02T15:30:00Z" }, anulada: false }),
}));
vi.mock("@/lib/amostra_campo/queries", () => ({ amostraDaFicha: async () => ({ material: null, exige: false, amostra: null }) }));
vi.mock("@/lib/ficha/queries", () => ({ getFichaById: h.getFichaById }));
vi.mock("@/lib/export/excel", () => ({ EXPORTERS: { FE17: async () => Buffer.from("PK-planilha") } }));

import { GET } from "../route";

const pedir = () =>
  GET({ nextUrl: new URL("http://localhost/api/fichas/f1/export?format=xlsx") } as never, {
    params: Promise.resolve({ id: "f1" }),
  });

beforeEach(() => {
  h.getFichaById.mockReset().mockResolvedValue({
    id: "f1", fe_code: "FE17", codigo_exibicao: "F-1", resultado_calc: { x: 1 }, status: "validado",
  });
  h.rpc.mockReset().mockImplementation(async (fn: string, args: { p_obra?: string }) =>
    fn === "pode_ver_fichas" && args?.p_obra === "obra-1"
      ? { data: papelVeFichas(h.papel), error: null }
      : { data: null, error: { code: "42501", message: "negado" } }
  );
});

describe("GET /api/fichas/[id]/export — Ver relatórios", () => {
  // 0228: a exportação da ficha validada segue a regra de "Ver fichas" (pode_ver_fichas): inclui o laboratório; fiscal da usina e apontador não.
  it.each(["fiscal_usina", "apontador"])("%s: 403 com a mensagem padrão, sem dado da ficha e sem ler a ficha", async (papel) => {
    h.papel = papel;
    const res = await pedir();
    expect(res.status).toBe(403);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const corpo = await res.json();
    expect(Object.keys(corpo)).toEqual(["error"]);
    expect(corpo.error).toMatch(/relatórios/);
    expect(JSON.stringify(corpo)).not.toMatch(/F-1|FE17/);
    expect(h.getFichaById).not.toHaveBeenCalled();
  });

  it.each(USER_ROLES.filter((r) => r !== "fiscal_usina" && r !== "apontador"))("%s: 200 com o arquivo", async (papel) => {
    h.papel = papel;
    const res = await pedir();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("spreadsheetml");
  });
});
