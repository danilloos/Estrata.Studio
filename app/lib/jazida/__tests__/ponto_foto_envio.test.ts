import { describe, it, expect, vi, beforeEach } from "vitest";

// Foto do ponto de coleta (sondagem): o mesmo identificador de envio duas vezes grava uma linha e um arquivo só.

const ENVIO = "9b1f6c1e-3c2a-4d57-8a77-2f0c6f5a1e11";
const FILE = new File(["fake"], "ponto.jpg", { type: "image/jpeg" });

let gravados: Map<string, Record<string, unknown>>;
let upload: ReturnType<typeof vi.fn>;
let remove: ReturnType<typeof vi.fn>;
let supabaseMock: unknown;

function banco() {
  gravados = new Map();
  upload = vi.fn().mockResolvedValue({ error: null });
  remove = vi.fn().mockResolvedValue({ error: null });
  const insert = vi.fn((row: Record<string, unknown>) => {
    const id = String(row.id ?? `auto-${gravados.size}`);
    if (gravados.has(id)) {
      return { select: () => ({ single: () => Promise.resolve({ data: null, error: { code: "23505", message: "dup" } }) }) };
    }
    gravados.set(id, row);
    return { select: () => ({ single: () => Promise.resolve({ data: { id }, error: null }) }) };
  });
  const select = () => {
    const filtros: Record<string, unknown> = {};
    const cadeia = {
      eq: (c: string, v: unknown) => ((filtros[c] = v), cadeia),
      maybeSingle: () =>
        Promise.resolve({
          data:
            gravados.has(String(filtros.id)) &&
            gravados.get(String(filtros.id))?.ponto_coleta_id === filtros.ponto_coleta_id
              ? { id: filtros.id }
              : null,
          error: null,
        }),
    };
    return cadeia;
  };
  supabaseMock = {
    storage: { from: () => ({ upload, remove }) },
    from: (table: string) =>
      table === "ponto_coleta_foto"
        ? { insert, select }
        : { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { tenant_id: "tenant-1" }, error: null }) }) }) },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => supabaseMock }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "tenant-1" }));

import { attachPontoFoto } from "../queries";

describe("attachPontoFoto: envio único", () => {
  beforeEach(banco);

  it("mesmo envio duas vezes: uma linha só, mesmo id, um arquivo só", async () => {
    const a = await attachPontoFoto({ pontoColetaId: "p-1", jazidaId: "j-1", file: FILE, envioId: ENVIO });
    const b = await attachPontoFoto({ pontoColetaId: "p-1", jazidaId: "j-1", file: FILE, envioId: ENVIO });
    expect(a).toEqual({ id: ENVIO });
    expect(b).toEqual({ id: ENVIO });
    expect(gravados.size).toBe(1);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("envios diferentes: duas linhas", async () => {
    await attachPontoFoto({ pontoColetaId: "p-1", jazidaId: "j-1", file: FILE, envioId: ENVIO });
    await attachPontoFoto({ pontoColetaId: "p-1", jazidaId: "j-1", file: FILE, envioId: "1c9d3a52-7b6e-4f10-9a21-5d8e0b7c4f33" });
    expect(gravados.size).toBe(2);
  });

  it("sem identificador (tela antiga): grava como sempre", async () => {
    await attachPontoFoto({ pontoColetaId: "p-1", jazidaId: "j-1", file: FILE });
    await attachPontoFoto({ pontoColetaId: "p-1", jazidaId: "j-1", file: FILE });
    expect(gravados.size).toBe(2);
  });

  it("envio que subiu o arquivo e morreu antes de gravar: o reenvio segue e grava, sem erro", async () => {
    upload.mockResolvedValueOnce({ error: { message: "The resource already exists", statusCode: "409" } });
    const r = await attachPontoFoto({ pontoColetaId: "p-1", jazidaId: "j-1", file: FILE, envioId: ENVIO });
    expect(r).toEqual({ id: ENVIO });
    expect(gravados.size).toBe(1);
  });

  it("identificador já usado por outro ponto: recusa e apaga o arquivo que subiu", async () => {
    await attachPontoFoto({ pontoColetaId: "p-1", jazidaId: "j-1", file: FILE, envioId: ENVIO });
    const r = await attachPontoFoto({ pontoColetaId: "p-2", jazidaId: "j-1", file: FILE, envioId: ENVIO });
    expect(r.error).toMatch(/confirmar este envio/);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(gravados.size).toBe(1);
  });
});
