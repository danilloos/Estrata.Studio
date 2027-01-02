import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  podeEscrever: vi.fn(),
  analisar: vi.fn(),
  gravar: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  SO_CONSULTA: "so consulta",
  requireUser: async () => ({ id: "u1" }),
  requireActiveObra: async () => "obra-1",
  podeEscrever: (...a: unknown[]) => h.podeEscrever(...a),
}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: vi.fn() }));
vi.mock("@/lib/nfe/queries", () => ({ createNfe: vi.fn(), attachNfePdf: vi.fn() }));
vi.mock("@/lib/ligante_conta/queries", () => ({ lerPedidosEmAberto: vi.fn() }));
vi.mock("@/lib/nfe/arquivo/importar", () => ({
  analisarArquivoNfe: (...a: unknown[]) => h.analisar(...a),
  gravarArquivoNfe: (...a: unknown[]) => h.gravar(...a),
}));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => h.revalidate(p) }));

import { analisarArquivoNfeAction, gravarArquivoNfeAction } from "../actions";

const HASH = "a".repeat(64);
const PED = "00000000-0000-0000-0000-0000000000d1";

function form(campos: Record<string, string> = {}, arquivo: File | null = new File(["<xml/>"], "nota.xml")): FormData {
  const fd = new FormData();
  if (arquivo) fd.set("arquivo", arquivo);
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.podeEscrever.mockResolvedValue(true);
  h.analisar.mockResolvedValue({ ok: true, hash: HASH });
  h.gravar.mockResolvedValue({ ok: true, notaId: "n1", acao: "criar", avisos: [] });
});

describe("analisarArquivoNfeAction", () => {
  it("sem permissão de escrever: recusa e não lê o arquivo", async () => {
    h.podeEscrever.mockResolvedValue(false);
    const r = await analisarArquivoNfeAction(form());
    expect(r).toEqual({ ok: false, error: "so consulta" });
    expect(h.analisar).not.toHaveBeenCalled();
  });

  it("sem arquivo: pede o arquivo", async () => {
    const r = await analisarArquivoNfeAction(form({}, null));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("arquivo") });
  });

  it("arquivo acima do teto de 8 MB é recusado antes de ler", async () => {
    const grande = new File([new Uint8Array(8 * 1_048_576 + 1)], "nota.pdf");
    const r = await analisarArquivoNfeAction(form({}, grande));
    expect(r).toMatchObject({ ok: false });
    expect(h.analisar).not.toHaveBeenCalled();
  });

  it("repassa a obra ativa, os bytes e o nome", async () => {
    await analisarArquivoNfeAction(form());
    const [obra, bytes, nome] = h.analisar.mock.calls[0];
    expect(obra).toBe("obra-1");
    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(nome).toBe("nota.xml");
  });
});

describe("gravarArquivoNfeAction", () => {
  it("sem permissão de escrever: recusa", async () => {
    h.podeEscrever.mockResolvedValue(false);
    const r = await gravarArquivoNfeAction(form({ acao: "criar", hash: HASH, pedido_id: PED, quantidade_t: "30,5" }));
    expect(r).toEqual({ ok: false, error: "so consulta" });
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("hash ausente ou malformado: pede a conferência", async () => {
    const r = await gravarArquivoNfeAction(form({ acao: "criar", hash: "xyz", pedido_id: PED, quantidade_t: "30" }));
    expect(r).toEqual({ ok: false, error: expect.stringContaining("Confira") });
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("completar sem a nota: recusa com frase", async () => {
    const r = await gravarArquivoNfeAction(form({ acao: "completar", hash: HASH }));
    expect(r.ok).toBe(false);
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("criar sem pedido: recusa com a frase e não chama a importação", async () => {
    const r = await gravarArquivoNfeAction(form({ acao: "criar", hash: HASH, quantidade_t: "30" }));
    expect(r).toEqual({ ok: false, error: "Escolha o pedido de ligante desta nota." });
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("lê a quantidade com vírgula e repassa os valores validados; revalida a lista", async () => {
    const r = await gravarArquivoNfeAction(form({ acao: "criar", hash: HASH, pedido_id: PED, quantidade_t: "30,5", tanque_id: "", observacao: " ok ", destinatario_confirmado: "true" }));
    expect(r).toMatchObject({ ok: true, notaId: "n1" });
    const e = h.gravar.mock.calls[0][0];
    expect(e).toMatchObject({ obraId: "obra-1", userId: "u1", nome: "nota.xml" });
    expect(e.valores).toMatchObject({ acao: "criar", hash: HASH, pedido_id: PED, quantidade_t: 30.5, observacao: "ok", destinatario_confirmado: true });
    expect(e.valores.tanque_id).toBeUndefined();
    expect(h.revalidate).toHaveBeenCalledWith("/nfe");
  });

  it("ligante, usina e fornecedor enviados no formulário não chegam à importação", async () => {
    await gravarArquivoNfeAction(form({ acao: "criar", hash: HASH, pedido_id: PED, quantidade_t: "30", ligante_id: "x", usina_id: "y", fornecedor_id: "z" }));
    const e = h.gravar.mock.calls[0][0];
    for (const c of ["ligante_id", "usina_id", "fornecedor_id"]) expect(e.valores).not.toHaveProperty(c);
  });

  it("sem a confirmação do destinatário, o valor não vem marcado", async () => {
    await gravarArquivoNfeAction(form({ acao: "criar", hash: HASH, pedido_id: PED, quantidade_t: "30" }));
    expect(h.gravar.mock.calls[0][0].valores.destinatario_confirmado).not.toBe(true);
  });

  it("falha da importação não revalida", async () => {
    h.gravar.mockResolvedValue({ ok: false, error: "x" });
    const r = await gravarArquivoNfeAction(form({ acao: "criar", hash: HASH, pedido_id: PED, quantidade_t: "30" }));
    expect(r).toEqual({ ok: false, error: "x" });
    expect(h.revalidate).not.toHaveBeenCalled();
  });
});
