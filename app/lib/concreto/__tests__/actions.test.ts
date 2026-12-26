import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  requireUser: vi.fn(),
  contexto: vi.fn(),
  podeEscreverConcessao: vi.fn(),
  podePreencherFicha: vi.fn(),
  obraDaFicha: vi.fn(),
  criar: vi.fn(),
  ligar: vi.fn(),
  soltar: vi.fn(),
  fichaDoCilindro: vi.fn(),
  cilindroParaFicha: vi.fn(),
  valores: vi.fn(),
  nomes: vi.fn(),
  criarFicha: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: h.requireUser,
  getActiveObraContext: h.contexto,
  podeEscreverConcessao: h.podeEscreverConcessao,
  podePreencherFicha: h.podePreencherFicha,
  obraDaFicha: h.obraDaFicha,
  SO_CONSULTA: "Seu papel nesta obra é só de consulta. Peça a um gestor para fazer a alteração.",
}));
vi.mock("../queries", () => ({
  criarMoldagem: h.criar,
  ligarCilindro: h.ligar,
  soltarCilindro: h.soltar,
  fichaDoCilindro: h.fichaDoCilindro,
  cilindroParaFicha: h.cilindroParaFicha,
  valoresDaFichaPeloCilindro: h.valores,
  nomesDasObras: h.nomes,
}));
vi.mock("@/lib/ficha/queries", () => ({ createFicha: h.criarFicha }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));

import { abrirFichaDoCilindroAction, criarMoldagemAction, ligarCilindroAction, soltarCilindroAction } from "../actions";

const ID = "00000000-0000-0000-0000-0000000000f1";
const ID2 = "00000000-0000-0000-0000-0000000000f2";

function form(o: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
}
const valido = { peca: "Laje do bloco 3", dataMoldagem: "2026-12-01", fckMpa: "30", idades: ["7", "28"] };

beforeEach(() => {
  vi.clearAllMocks();
  h.requireUser.mockResolvedValue({ id: "u1" });
  h.contexto.mockResolvedValue({ obraId: "o1", projetoId: "p1" });
  h.podeEscreverConcessao.mockResolvedValue(true);
  h.podePreencherFicha.mockResolvedValue(true);
  h.obraDaFicha.mockResolvedValue("o1");
  h.fichaDoCilindro.mockResolvedValue({ ok: true, fichaId: "f9" });
});

describe("criarMoldagemAction", () => {
  it("confere a sessão antes de tudo", async () => {
    h.requireUser.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(criarMoldagemAction(null, form(valido))).rejects.toThrow("NEXT_REDIRECT");
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("campo inválido volta com erro por campo e não grava", async () => {
    const r = await criarMoldagemAction(null, form({ ...valido, peca: "" }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { peca: expect.any(String) } });
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("quem não escreve na concessão recebe a frase de só consulta e nada é gravado", async () => {
    h.podeEscreverConcessao.mockResolvedValue(false);
    const r = await criarMoldagemAction(null, form(valido));
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/consulta/i) });
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("grava na obra e na concessão do contexto do servidor, nunca nos do formulário", async () => {
    h.criar.mockResolvedValue({ ok: true, id: "m1", codigo: "CPC-0001" });
    const r = await criarMoldagemAction(null, form({ ...valido, projetoId: "forjado", obraId: "forjada" }));
    expect(h.podeEscreverConcessao).toHaveBeenCalledWith("p1");
    expect(h.criar).toHaveBeenCalledWith(expect.objectContaining({ projetoId: "p1", obraId: "o1", idades: [7, 28], fckMpa: 30 }));
    expect(r).toEqual({ ok: true, id: "m1", codigo: "CPC-0001" });
    // A lista de moldagens agora vive em /fichas (categoria Concreto).
    expect(h.revalidate).toHaveBeenCalledWith("/fichas");
  });

  it("sem concessão na obra ativa, recusa", async () => {
    h.contexto.mockResolvedValue({ obraId: "o1", projetoId: null });
    expect((await criarMoldagemAction(null, form(valido))).ok).toBe(false);
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("erro do banco volta como frase", async () => {
    h.criar.mockResolvedValue({ ok: false, error: "Confira os dados." });
    expect(await criarMoldagemAction(null, form(valido))).toEqual({ ok: false, error: "Confira os dados." });
    expect(h.revalidate).not.toHaveBeenCalled();
  });
});

describe("ligarCilindroAction", () => {
  const dados = { cilindroId: ID, fichaId: ID2, posicao: "cp1" };

  it("exige sessão e permissão de preencher ficha na obra DA FICHA", async () => {
    h.requireUser.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(ligarCilindroAction(null, form(dados))).rejects.toThrow("NEXT_REDIRECT");
    h.requireUser.mockResolvedValue({ id: "u1" });
    h.obraDaFicha.mockResolvedValue("o7");
    h.ligar.mockResolvedValue({ ok: true });
    await ligarCilindroAction(null, form(dados));
    expect(h.obraDaFicha).toHaveBeenCalledWith(ID2);
    expect(h.podePreencherFicha).toHaveBeenCalledWith("o7");
    expect(h.ligar).toHaveBeenCalledWith(ID, ID2, "cp1");
  });

  it("sem permissão ou ficha que não aparece: não liga", async () => {
    h.podePreencherFicha.mockResolvedValue(false);
    expect((await ligarCilindroAction(null, form(dados))).ok).toBe(false);
    h.podePreencherFicha.mockResolvedValue(true);
    h.obraDaFicha.mockResolvedValue(null);
    expect((await ligarCilindroAction(null, form(dados))).ok).toBe(false);
    expect(h.ligar).not.toHaveBeenCalled();
  });

  it("posição fora de cp1 e cp2 volta com erro de campo", async () => {
    const r = await ligarCilindroAction(null, form({ ...dados, posicao: "cp3" }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { posicao: expect.any(String) } });
    expect(h.ligar).not.toHaveBeenCalled();
  });

  it("devolve a frase do banco quando ele recusa", async () => {
    h.ligar.mockResolvedValue({ ok: false, error: "Esta posição da ficha já tem um cilindro." });
    expect(await ligarCilindroAction(null, form(dados))).toEqual({ ok: false, error: "Esta posição da ficha já tem um cilindro." });
  });
});

describe("abrirFichaDoCilindroAction", () => {
  const dados = { cilindroId: ID, feCode: "FE07" };
  const VALORES = {
    ok: true,
    valores: { atributos: { fck_projeto_mpa: 30 }, resultado_bruto: { data_moldagem: "2026-12-01", idade_dias: 7 } },
  };

  beforeEach(() => {
    h.cilindroParaFicha.mockResolvedValue({ ok: true, moldagemId: "m1", obraId: "o1", idade: 7, fichaId: null });
    h.valores.mockResolvedValue(VALORES);
    h.nomes.mockResolvedValue({ o1: "Obra Exemplo" });
    h.criarFicha.mockResolvedValue({ id: "f-nova" });
    h.ligar.mockResolvedValue({ ok: true });
  });

  it("cria a ficha com data da moldagem, idade e fck, e liga o cilindro à primeira posição", async () => {
    const r = await abrirFichaDoCilindroAction(null, form(dados));
    expect(r).toEqual({ ok: true, fichaId: "f-nova" });
    expect(h.podePreencherFicha).toHaveBeenCalledWith("o1");
    const [obraId, payload] = h.criarFicha.mock.calls[0];
    expect(obraId).toBe("o1");
    expect(payload).toMatchObject({
      fe_code: "FE07",
      obra: "Obra Exemplo",
      atributos: expect.objectContaining({ fck_projeto_mpa: 30 }),
      resultado_bruto: { data_moldagem: "2026-12-01", idade_dias: 7 },
    });
    expect(h.ligar).toHaveBeenCalledWith(ID, "f-nova", "cp1");
    // A lista, a página da moldagem e a página da ficha mostram o vínculo: as três atualizam.
    expect(h.revalidate).toHaveBeenCalledWith("/fichas");
    expect(h.revalidate).toHaveBeenCalledWith("/concreto/[id]", "page");
    expect(h.revalidate).toHaveBeenCalledWith("/fichas/[id]", "page");
  });

  it("só FE07 e FE08; sem permissão na obra da moldagem, nada é criado", async () => {
    expect((await abrirFichaDoCilindroAction(null, form({ ...dados, feCode: "FE17" }))).ok).toBe(false);
    h.podePreencherFicha.mockResolvedValue(false);
    expect((await abrirFichaDoCilindroAction(null, form(dados))).ok).toBe(false);
    expect(h.criarFicha).not.toHaveBeenCalled();
  });

  it("cilindro que já tem ficha não abre outra", async () => {
    h.cilindroParaFicha.mockResolvedValue({ ok: true, moldagemId: "m1", obraId: "o1", idade: 7, fichaId: "f9" });
    const r = await abrirFichaDoCilindroAction(null, form(dados));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/já está ligado/i) });
    expect(h.criarFicha).not.toHaveBeenCalled();
  });

  it("falha ao criar a ficha: frase do erro, sem ligar", async () => {
    h.criarFicha.mockResolvedValue({ error: "FE FE07 não está habilitada para esta obra." });
    expect(await abrirFichaDoCilindroAction(null, form(dados))).toEqual({ ok: false, error: "FE FE07 não está habilitada para esta obra." });
    expect(h.ligar).not.toHaveBeenCalled();
  });

  it("ficha criada e ligação recusada: diz isso, devolve o id da ficha e não a apaga", async () => {
    h.ligar.mockResolvedValue({ ok: false, error: "Esta posição da ficha já tem um cilindro." });
    const r = await abrirFichaDoCilindroAction(null, form(dados));
    expect(r).toMatchObject({ ok: false, fichaId: "f-nova", error: expect.stringMatching(/ficha foi criada/i) });
    expect(r).toMatchObject({ error: expect.stringContaining("Esta posição da ficha já tem um cilindro.") });
    expect(h.revalidate).toHaveBeenCalled();
  });
});

describe("soltarCilindroAction", () => {
  it("a permissão vale pela ficha em que o cilindro está ligado", async () => {
    h.soltar.mockResolvedValue({ ok: true });
    h.obraDaFicha.mockResolvedValue("o7");
    const r = await soltarCilindroAction(null, form({ cilindroId: ID }));
    expect(h.fichaDoCilindro).toHaveBeenCalledWith(ID);
    expect(h.obraDaFicha).toHaveBeenCalledWith("f9");
    expect(h.podePreencherFicha).toHaveBeenCalledWith("o7");
    expect(h.soltar).toHaveBeenCalledWith(ID);
    expect(r).toEqual({ ok: true });
  });

  it("cilindro que não está ligado: nada a soltar; sem permissão: recusa", async () => {
    h.fichaDoCilindro.mockResolvedValue({ ok: true, fichaId: null });
    expect((await soltarCilindroAction(null, form({ cilindroId: ID }))).ok).toBe(false);
    h.fichaDoCilindro.mockResolvedValue({ ok: true, fichaId: "f9" });
    h.podePreencherFicha.mockResolvedValue(false);
    expect((await soltarCilindroAction(null, form({ cilindroId: ID }))).ok).toBe(false);
    expect(h.soltar).not.toHaveBeenCalled();
  });
});
