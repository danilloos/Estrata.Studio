import { describe, it, expect, vi, beforeEach } from "vitest";
import ExcelJS from "exceljs";
import { reimportarPlanilha } from "../reimport";
import { gerarPlanilhaMalha } from "../planilha_xlsx";
import type { MarcoCompleto } from "../queries";

const autorizarMock = vi.fn();
vi.mock("../_autorizacao", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../_autorizacao")>()),
  autorizarConcessao: (id: string) => autorizarMock(id),
}));

const lerMarcosMock = vi.fn();
vi.mock("../queries", () => ({ lerMarcosCompletos: (id: string) => lerMarcosMock(id) }));

const rpcMock = vi.fn();
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => ({ rpc: rpcMock }) }));

const warnMock = vi.fn();
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: (...a: unknown[]) => warnMock(...a), info: vi.fn() } }));

const PROJETO_ID = "33333333-3333-3333-3333-333333333333";

const marcos: MarcoCompleto[] = [
  {
    id: "m1",
    rodovia: "BR-116/BA",
    uf: "BA",
    km: 422.5,
    rodovia_coincidente: null,
    km_coincidente: null,
    lon: -38.96,
    lat: -12.22,
    atributos: { zona: "Rural" },
    extras: {},
  },
];

async function planilhaComZona(zona: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await gerarPlanilhaMalha(marcos)) as unknown as ArrayBuffer);
  const ws = wb.getWorksheet("Malha")!;
  const col = (ws.getRow(1).values as string[]).indexOf("Zona");
  ws.getRow(2).getCell(col).value = zona;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

beforeEach(() => {
  vi.clearAllMocks();
  autorizarMock.mockResolvedValue({ ok: true, tenantId: "t1" });
  lerMarcosMock.mockResolvedValue(marcos);
  rpcMock.mockImplementation((nome: string) =>
    Promise.resolve({ data: nome === "obra_renomear_automaticas" ? 2 : 1, error: null })
  );
});

describe("T-169 f4 reimportarPlanilha — prévia e confirmação (§7)", () => {
  it("sem autorização não lê nada", async () => {
    autorizarMock.mockResolvedValue({ ok: false, status: 403, erro: "Concessão fora do seu cliente." });
    const r = await reimportarPlanilha(PROJETO_ID, await planilhaComZona("Urbana"), {});
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(lerMarcosMock).not.toHaveBeenCalled();
  });

  it("prévia devolve as mudanças e um hash, SEM gravar", async () => {
    const r = await reimportarPlanilha(PROJETO_ID, await planilhaComZona("Urbana"), {});
    expect(r).toMatchObject({
      ok: true,
      fase: "previa",
      alteracoes: [{ linha: 2, rodovia: "BR-116/BA", km: 422.5, mudancas: [{ campo: "Zona", antes: "Rural", depois: "Urbana" }] }],
      semMudanca: 0,
    });
    if (r.ok && r.fase === "previa") expect(r.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("confirmar com o hash da prévia grava pela função em lote, na concessão certa", async () => {
    const arquivo = await planilhaComZona("Urbana");
    const previa = await reimportarPlanilha(PROJETO_ID, arquivo, {});
    const hash = previa.ok && previa.fase === "previa" ? previa.hash : "";

    const r = await reimportarPlanilha(PROJETO_ID, arquivo, { confirmar: true, hash });
    expect(r).toEqual({ ok: true, fase: "gravado", gravados: 1, obrasRenomeadas: 2 });
    expect(rpcMock).toHaveBeenCalledWith("obra_renomear_automaticas", { p_projeto: PROJETO_ID });
    expect(rpcMock).toHaveBeenCalledWith("malha_marco_atualizar_atributos", {
      p_projeto_id: PROJETO_ID,
      p_alteracoes: [{ id: "m1", atributos: { zona: "Urbana" }, extras: {} }],
    });
  });

  it("confirmar com hash diferente (malha ou planilha mudou) → 409, sem gravar", async () => {
    const r = await reimportarPlanilha(PROJETO_ID, await planilhaComZona("Urbana"), {
      confirmar: true,
      hash: "0".repeat(64),
    });
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("confirmar sem mudanças não chama o banco", async () => {
    const arquivo = await gerarPlanilhaMalha(marcos);
    const previa = await reimportarPlanilha(PROJETO_ID, arquivo, {});
    const hash = previa.ok && previa.fase === "previa" ? previa.hash : "";
    expect(await reimportarPlanilha(PROJETO_ID, arquivo, { confirmar: true, hash })).toEqual({
      ok: true,
      fase: "gravado",
      gravados: 0,
      obrasRenomeadas: 0,
    });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("T-281: falha ao atualizar os trechos homogêneos vira aviso no resultado; sem falha, sem aviso", async () => {
    const arquivo = await planilhaComZona("Urbana");
    const previa = await reimportarPlanilha(PROJETO_ID, arquivo, {});
    const hash = previa.ok && previa.fase === "previa" ? previa.hash : "";
    const ok = await reimportarPlanilha(PROJETO_ID, arquivo, { confirmar: true, hash });
    expect(ok).not.toHaveProperty("aviso");
    rpcMock.mockImplementation((nome: string) =>
      Promise.resolve(nome === "obra_hierarquia_recalcular" ? { data: null, error: { message: "boom" } } : { data: 1, error: null })
    );
    const r = await reimportarPlanilha(PROJETO_ID, arquivo, { confirmar: true, hash });
    expect(r).toMatchObject({
      ok: true,
      fase: "gravado",
      aviso: 'A malha foi importada, mas os trechos homogêneos não foram atualizados. Abra Trechos homogêneos e use "Recalcular a partir da malha".',
    });
  });

  it("T-208: falha da renomeação não desfaz a gravação — avisa no log e devolve 0", async () => {
    rpcMock.mockImplementation((nome: string) =>
      Promise.resolve(
        nome === "obra_renomear_automaticas" ? { data: null, error: { message: "boom" } } : { data: 1, error: null }
      )
    );
    const arquivo = await planilhaComZona("Urbana");
    const previa = await reimportarPlanilha(PROJETO_ID, arquivo, {});
    const hash = previa.ok && previa.fase === "previa" ? previa.hash : "";
    const r = await reimportarPlanilha(PROJETO_ID, arquivo, { confirmar: true, hash });
    expect(r).toEqual({ ok: true, fase: "gravado", gravados: 1, obrasRenomeadas: 0 });
    expect(warnMock).toHaveBeenCalled();
  });

  it("arquivo que não é xlsx → 400", async () => {
    const r = await reimportarPlanilha(PROJETO_ID, Buffer.from("texto"), {});
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it("malha ilegível (leitura falhou no meio) → 500, nunca diff sobre malha pela metade", async () => {
    lerMarcosMock.mockResolvedValue(null);
    const r = await reimportarPlanilha(PROJETO_ID, await planilhaComZona("Urbana"), {});
    expect(r).toMatchObject({ ok: false, status: 500 });
  });

  it("falha da função no banco → 500 sem vazar a mensagem", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "segredo interno" } });
    const arquivo = await planilhaComZona("Urbana");
    const previa = await reimportarPlanilha(PROJETO_ID, arquivo, {});
    const hash = previa.ok && previa.fase === "previa" ? previa.hash : "";
    const r = await reimportarPlanilha(PROJETO_ID, arquivo, { confirmar: true, hash });
    expect(r).toMatchObject({ ok: false, status: 500 });
    if (!r.ok) expect(r.erro).not.toMatch(/segredo/);
  });
});
