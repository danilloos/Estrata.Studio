import { describe, it, expect, vi, beforeEach } from "vitest";
import ExcelJS from "exceljs";
import { COLUNAS, cabecalhoDaColuna, type AbaPlanilha } from "@/lib/domain/sondagem/planilha";

const h = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  camadas: vi.fn(),
  spt: vi.fn(),
  na: vi.fn(),
  manobras: vi.fn(),
  existentes: vi.fn(),
  unidades: vi.fn(),
  garantir: vi.fn(),
  kmTemMalha: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: async () => ({ id: "u1" }),
  getActiveObraContext: async () => ({ projetoId: "p1" }),
}));
vi.mock("@/lib/sondagem/queries", () => ({
  createSondagem: (...a: unknown[]) => h.create(...a),
  updateSondagem: (...a: unknown[]) => h.update(...a),
  salvarCamadas: (...a: unknown[]) => h.camadas(...a),
  salvarSpt: (...a: unknown[]) => h.spt(...a),
  salvarNa: (...a: unknown[]) => h.na(...a),
  salvarManobras: (...a: unknown[]) => h.manobras(...a),
  listUnidades: (...a: unknown[]) => h.unidades(...a),
  garantirUnidadesPadrao: (...a: unknown[]) => h.garantir(...a),
  kmTemMalha: (...a: unknown[]) => h.kmTemMalha(...a),
}));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        order: () => q,
        range: (a: number, b: number) => Promise.resolve(h.existentes(t, a, b)),
      };
      return q;
    },
  }),
}));

import { analisarImportacaoAction, confirmarImportacaoAction } from "../importar_actions";

type Linha = Record<string, string>;
async function xlsx(abas: Partial<Record<AbaPlanilha, Linha[]>>): Promise<File> {
  const wb = new ExcelJS.Workbook();
  for (const aba of ["LOCA", "GEOL", "ISPT", "WSTG", "CORE"] as const) {
    const ws = wb.addWorksheet(aba);
    ws.addRow(COLUNAS[aba].map(cabecalhoDaColuna));
    for (const l of abas[aba] ?? []) ws.addRow(COLUNAS[aba].map((c) => l[c.chave] ?? null));
  }
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return new File([buf], "sondagens.xlsx");
}
const form = (arquivo: File, hash?: string) => {
  const f = new FormData();
  f.set("arquivo", arquivo);
  if (hash) f.set("hash", hash);
  return f;
};
const loca = (codigo: string, p: Linha = {}): Linha => ({
  codigo, tipo: "SP", prof_final_m: "10", rodovia: "BR-116/BA", km: "56+300", ...p,
});

const ARQUIVO: Partial<Record<AbaPlanilha, Linha[]>> = {
  LOCA: [loca("SP-01"), loca("SP-02"), loca("SP-03", { utm_n: "90791327888", utm_e: "485284", utm_fuso: "23", datum: "SIRGAS 2000" })],
  GEOL: [
    { furo: "SP-01", prof_de_m: "0", prof_ate_m: "10", descricao: "Areia", unidade: "aterro" },
    { furo: "SP-03", prof_de_m: "0", prof_ate_m: "10", descricao: "Areia" },
  ],
  ISPT: [{ furo: "SP-02", prof_m: "1", golpes_1: "2", golpes_2: "3", golpes_3: "4" }],
};

beforeEach(() => {
  for (const f of Object.values(h)) f.mockReset();
  h.existentes.mockImplementation((_t: string, desde: number) => ({
    data: desde === 0 ? [{ id: "id-sp-02", codigo: "SP-02", status: "conferida", tipo: "SP" }] : [],
    error: null,
  }));
  h.unidades.mockResolvedValue([{ id: "u-aterro", codigo: "aterro", nome: "Aterro" }]);
  h.kmTemMalha.mockResolvedValue(true);
  h.create.mockImplementation(async () => ({ id: "novo", avisos: [] }));
  h.update.mockResolvedValue({ ok: true, avisos: [] });
  for (const f of [h.camadas, h.spt, h.na, h.manobras]) f.mockResolvedValue({ ok: true });
});

describe("analisarImportacaoAction", () => {
  it("conta criar/atualizar/excluídos e não grava nada", async () => {
    const r = await analisarImportacaoAction(form(await xlsx(ARQUIVO)));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.resumo).toMatchObject({ furosNoArquivo: 3, aCriar: 1, aAtualizar: 1, excluidos: 1, erros: 1 });
    expect(r.problemas[0]).toMatchObject({ aba: "LOCA", linha: 4, codigo: "utm_fora_da_faixa", furo: "SP-03" });
    expect(r.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(h.create).not.toHaveBeenCalled();
    expect(h.update).not.toHaveBeenCalled();
  });

  it("concessão sem malha no km do furo: a análise já aponta o erro por furo, antes de gravar", async () => {
    h.kmTemMalha.mockResolvedValue(false);
    const r = await analisarImportacaoAction(form(await xlsx(ARQUIVO)));
    if (!r.ok) throw new Error(r.error);
    expect(r.resumo).toMatchObject({ furosNoArquivo: 3, aCriar: 0, aAtualizar: 0, excluidos: 3, erros: 3 });
    expect(r.problemas.filter((p) => p.codigo === "km_sem_malha").map((p) => [p.linha, p.furo])).toEqual([
      [2, "SP-01"],
      [3, "SP-02"],
    ]);
    expect(r.problemas.find((p) => p.codigo === "km_sem_malha")!.mensagem).toContain("Não há malha cadastrada neste intervalo");
    expect(h.kmTemMalha).toHaveBeenCalledTimes(1); // mesmo rodovia+km: uma consulta só
  });

  it("falha com erro claro (sem planejar tudo como criar) se a leitura dos furos existentes falhar", async () => {
    h.existentes.mockReturnValue({ data: null, error: { message: "boom" } });
    const r = await analisarImportacaoAction(form(await xlsx(ARQUIVO)));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("consultar os furos já cadastrados") });
  });

  it("pagina até página vazia mesmo que o servidor limite as linhas por requisição (200 < página)", async () => {
    const todos = Array.from({ length: 1100 }, (_, i) => ({ id: `x${i}`, codigo: `A-${String(i).padStart(4, "0")}`, status: "rascunho", tipo: "SP" }));
    todos[1050] = { id: "id-sp-02", codigo: "SP-02", status: "rascunho", tipo: "SP" };
    h.existentes.mockImplementation((_t: string, desde: number, ate: number) => ({
      data: todos.slice(desde, Math.min(ate + 1, desde + 200)),
      error: null,
    }));
    const r = await analisarImportacaoAction(form(await xlsx(ARQUIVO)));
    if (!r.ok) throw new Error(r.error);
    expect(r.resumo).toMatchObject({ aAtualizar: 1, aCriar: 1 });
    expect(h.existentes).toHaveBeenCalledTimes(7); // 6 páginas de 200 (a última com 100) + a vazia
  });

  it("servidor que nunca devolve página vazia → análise falha com a mensagem clara", async () => {
    h.existentes.mockReturnValue({ data: [{ id: "x", codigo: "A-1", status: "rascunho", tipo: "SP" }], error: null });
    const r = await analisarImportacaoAction(form(await xlsx(ARQUIVO)));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("consultar os furos já cadastrados") });
    expect(h.existentes).toHaveBeenCalledTimes(2000);
  });

  it("lista os conferidos a atualizar e conta as linhas sem furo", async () => {
    const r = await analisarImportacaoAction(form(await xlsx({ ...ARQUIVO, GEOL: [...ARQUIVO.GEOL!, { furo: "XX-9", prof_de_m: "0", prof_ate_m: "1", descricao: "Areia" }] })));
    if (!r.ok) throw new Error(r.error);
    expect(r.conferidosAAtualizar).toEqual(["SP-02"]);
    expect(r.linhasSemFuro).toBe(1);
  });

  it("recusa arquivo que não é xlsx e formulário sem arquivo", async () => {
    const f = new FormData();
    f.set("arquivo", new File(["%PDF-1.4"], "a.xlsx"));
    expect(await analisarImportacaoAction(f)).toMatchObject({ ok: false, error: expect.stringContaining(".xlsx") });
    expect(await analisarImportacaoAction(new FormData())).toMatchObject({ ok: false });
  });
});

describe("confirmarImportacaoAction", () => {
  async function hashDe(arquivo: File) {
    const a = await analisarImportacaoAction(form(arquivo));
    if (!a.ok) throw new Error(a.error);
    return a.hash;
  }

  it("cria os novos, atualiza os existentes, grava só as listas presentes e ignora o furo com erro", async () => {
    const arquivo = await xlsx(ARQUIVO);
    const r = await confirmarImportacaoAction(form(arquivo, await hashDe(arquivo)));
    expect(r).toMatchObject({ ok: true, criados: 1, atualizados: 1, falhas: 0, excluidos: 1 });
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.create.mock.calls[0][0]).toBe("p1");
    expect(h.update).toHaveBeenCalledWith("id-sp-02", expect.objectContaining({ codigo: "SP-02" }));
    // SP-01 tem camadas (com a unidade resolvida para o id), SP-02 só SPT
    expect(h.camadas).toHaveBeenCalledTimes(1);
    expect(h.camadas.mock.calls[0][1][0]).toMatchObject({ unidade_id: "u-aterro" });
    expect(h.spt).toHaveBeenCalledTimes(1);
    expect(h.spt.mock.calls[0][0]).toBe("id-sp-02");
    expect(h.na).not.toHaveBeenCalled();
    expect(h.manobras).not.toHaveBeenCalled();
  });

  it("não grava nada com hash divergente (arquivo adulterado após a análise)", async () => {
    const original = await xlsx(ARQUIVO);
    const outro = await xlsx({ LOCA: [loca("SP-01"), loca("SP-99")] });
    const r = await confirmarImportacaoAction(form(outro, await hashDe(original)));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("mudou") });
    expect(h.create).not.toHaveBeenCalled();
    expect(h.update).not.toHaveBeenCalled();
  });

  it("não grava sem hash", async () => {
    const r = await confirmarImportacaoAction(form(await xlsx(ARQUIVO)));
    expect(r.ok).toBe(false);
    expect(h.create).not.toHaveBeenCalled();
  });

  it("falha num furo não derruba os outros e a mensagem do servidor chega ao resumo", async () => {
    const arquivo = await xlsx(ARQUIVO);
    const hash = await hashDe(arquivo);
    h.update.mockResolvedValue({ ok: false, error: "Há 2 linhas de SPT: não dá para trocar o tipo.", avisos: [] });
    const r = await confirmarImportacaoAction(form(arquivo, hash));
    expect(r).toMatchObject({ ok: true, criados: 1, atualizados: 0, falhas: 1 });
    if (!r.ok) return;
    expect(r.resultados.find((x) => x.codigo === "SP-02")).toMatchObject({
      resultado: "falhou",
      mensagem: "Há 2 linhas de SPT: não dá para trocar o tipo.",
    });
    expect(h.spt).not.toHaveBeenCalled();
  });

  it("falha numa lista depois de criar o furo é reportada como falha, com o que ficou gravado", async () => {
    const arquivo = await xlsx(ARQUIVO);
    const hash = await hashDe(arquivo);
    h.camadas.mockResolvedValue({ ok: false, error: "Camadas sobrepostas no mesmo furo." });
    const r = await confirmarImportacaoAction(form(arquivo, hash));
    if (!r.ok) throw new Error(r.error);
    const sp01 = r.resultados.find((x) => x.codigo === "SP-01")!;
    expect(sp01.resultado).toBe("falhou");
    expect(sp01.mensagem).toContain("O furo foi criado, mas");
    expect(sp01.mensagem).toContain("Camadas sobrepostas no mesmo furo. Reimporte o arquivo para completar.");
    expect(r.atualizados).toBe(1);
  });

  it("camada com ensaios ligados recusada: mensagem diz como resolver, sem sugerir reimportar o mesmo arquivo", async () => {
    const arquivo = await xlsx(ARQUIVO);
    const hash = await hashDe(arquivo);
    h.camadas.mockResolvedValue({
      ok: false,
      error: "A camada 1,00–2,45 m tem 2 ensaios ligados. Mova ou exclua os ensaios antes de alterar o intervalo.",
    });
    const r = await confirmarImportacaoAction(form(arquivo, hash));
    if (!r.ok) throw new Error(r.error);
    const sp01 = r.resultados.find((x) => x.codigo === "SP-01")!;
    expect(sp01.resultado).toBe("falhou");
    expect(sp01.mensagem).not.toContain("Reimporte");
    expect(sp01.mensagem).toContain("Mova ou exclua os ensaios ligados, ou mantenha os intervalos dessas camadas na planilha.");
  });

  it("reimportar furo conferido idêntico ao arquivo: 'sem alterações', não 'atualizado', e não volta a rascunho (R23)", async () => {
    const arquivo = await xlsx(ARQUIVO);
    const hash = await hashDe(arquivo);
    h.update.mockResolvedValue({ ok: true, alterado: false, avisos: [] });
    h.spt.mockResolvedValue({ ok: true, alterado: false });
    const r = await confirmarImportacaoAction(form(arquivo, hash));
    if (!r.ok) throw new Error(r.error);
    expect(r).toMatchObject({ criados: 1, atualizados: 0, semAlteracoes: 1, falhas: 0 });
    expect(r.resultados.find((x) => x.codigo === "SP-02")).toMatchObject({ resultado: "sem_alteracoes", voltouRascunho: false });
  });

  it("pai idêntico mas lista diferente: conta como atualizado", async () => {
    const arquivo = await xlsx(ARQUIVO);
    const hash = await hashDe(arquivo);
    h.update.mockResolvedValue({ ok: true, alterado: false, avisos: [] });
    h.spt.mockResolvedValue({ ok: true, alterado: true, avisos: ["Sondagem voltou a rascunho: confira novamente."] });
    const r = await confirmarImportacaoAction(form(arquivo, hash));
    if (!r.ok) throw new Error(r.error);
    expect(r).toMatchObject({ atualizados: 1, semAlteracoes: 0 });
    expect(r.resultados.find((x) => x.codigo === "SP-02")).toMatchObject({ resultado: "atualizado", voltouRascunho: true });
  });

  it("resultado por furo marca quem voltou a rascunho e os avisos de posição", async () => {
    const arquivo = await xlsx(ARQUIVO);
    const hash = await hashDe(arquivo);
    h.update.mockResolvedValue({ ok: true, avisos: ["Coordenada e km divergem 900 m.", "Sondagem voltou a rascunho: confira novamente."] });
    const r = await confirmarImportacaoAction(form(arquivo, hash));
    if (!r.ok) throw new Error(r.error);
    expect(r.resultados.find((x) => x.codigo === "SP-02")).toMatchObject({
      voltouRascunho: true,
      avisosPosicao: ["Coordenada e km divergem 900 m."],
    });
    expect(r.resultados.find((x) => x.codigo === "SP-01")).toMatchObject({ voltouRascunho: false, avisosPosicao: [] });
  });

  it("concessão sem catálogo: semeia o padrão antes de resolver as unidades", async () => {
    h.unidades.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "u-aterro", codigo: "aterro", nome: "Aterro" }]);
    const arquivo = await xlsx(ARQUIVO);
    const hash = await hashDe(arquivo);
    h.unidades.mockReset();
    h.unidades.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "u-aterro", codigo: "aterro", nome: "Aterro" }]);
    const r = await confirmarImportacaoAction(form(arquivo, hash));
    expect(r.ok).toBe(true);
    expect(h.garantir).toHaveBeenCalledWith("p1");
    expect(h.camadas.mock.calls[0][1][0]).toMatchObject({ unidade_id: "u-aterro" });
  });
});

describe("planilha antiga reimportada", () => {
  it("sem as colunas da janela, a gravação das camadas recebe o que deve manter", async () => {
    const wb = new ExcelJS.Workbook();
    const novas = ["material_pavimento_cod", "tipo_camada_outro", "estados_pavimento", "estado_outro_texto", "estados_visuais"];
    const abas = { LOCA: [loca("SP-02", { tipo: "PP" })], GEOL: [{ furo: "SP-02", prof_de_m: "0", prof_ate_m: "0,2", descricao: "Base" } as Linha] };
    for (const aba of ["LOCA", "GEOL"] as const) {
      const ws = wb.addWorksheet(aba);
      const cols = COLUNAS[aba].filter((c) => !novas.includes(c.chave));
      ws.addRow(cols.map(cabecalhoDaColuna));
      for (const l of abas[aba]) ws.addRow(cols.map((c) => l[c.chave] ?? null));
    }
    const arquivo = new File([Buffer.from(await wb.xlsx.writeBuffer())], "antiga.xlsx");
    const a = await analisarImportacaoAction(form(arquivo));
    if (!a.ok) throw new Error(a.error);
    const r = await confirmarImportacaoAction(form(arquivo, a.hash));
    expect(r).toMatchObject({ ok: true, falhas: 0 });
    expect([...(h.camadas.mock.calls[0][2] as string[])].sort()).toEqual([...novas].sort());
  });
});
