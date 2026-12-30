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
  lerMoldagem: vi.fn(),
  corrigir: vi.fn(),
  cancelar: vi.fn(),
  podeCancelarMoldagem: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  podeCancelarMoldagem: h.podeCancelarMoldagem,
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
  lerMoldagem: h.lerMoldagem,
  corrigirMoldagem: h.corrigir,
  cancelarMoldagem: h.cancelar,
}));
vi.mock("@/lib/ficha/queries", () => ({ createFicha: h.criarFicha }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));

import {
  abrirFichaDoCilindroAction,
  cancelarMoldagemAction,
  corrigirMoldagemAction,
  criarMoldagemAction,
  ligarCilindroAction,
  soltarCilindroAction,
} from "../actions";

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

describe("corrigirMoldagemAction", () => {
  const dados = { moldagemId: ID, peca: "Laje B", dataMoldagem: "2026-12-05", fckMpa: "35", motivo: "Data digitada errada", idade_1: "7", idade_2: "28" };
  const existente = { id: ID, projeto_id: "p9", obra_id: "o9", cancelada_em: null };

  beforeEach(() => {
    h.lerMoldagem.mockResolvedValue(existente);
    h.corrigir.mockResolvedValue({ ok: true });
  });

  it("exige sessão, valida os campos e o motivo e não grava com campo inválido", async () => {
    h.requireUser.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(corrigirMoldagemAction(null, form(dados))).rejects.toThrow("NEXT_REDIRECT");
    h.requireUser.mockResolvedValue({ id: "u1" });
    expect(await corrigirMoldagemAction(null, form({ ...dados, motivo: " " }))).toMatchObject({ ok: false, fieldErrors: { motivo: expect.any(String) } });
    expect(await corrigirMoldagemAction(null, form({ ...dados, idade_1: "0" }))).toMatchObject({ ok: false });
    expect(h.corrigir).not.toHaveBeenCalled();
  });

  it("a permissão é a de escrever na concessão DA MOLDAGEM (a mesma do botão), nunca a da obra ativa", async () => {
    await corrigirMoldagemAction(null, form(dados));
    expect(h.podeEscreverConcessao).toHaveBeenCalledWith("p9");
    h.podeEscreverConcessao.mockResolvedValue(false);
    expect(await corrigirMoldagemAction(null, form(dados))).toEqual({ ok: false, error: expect.stringMatching(/consulta/i) });
    expect(h.corrigir).toHaveBeenCalledTimes(1);
  });

  it("junta a idade de cada cilindro por número e manda ao banco com o motivo", async () => {
    const r = await corrigirMoldagemAction(null, form(dados));
    expect(h.corrigir).toHaveBeenCalledWith(
      expect.objectContaining({ moldagemId: ID, peca: "Laje B", fckMpa: 35, motivo: "Data digitada errada", idades: { "1": 7, "2": 28 } })
    );
    expect(r).toEqual({ ok: true });
    expect(h.revalidate).toHaveBeenCalledWith("/fichas");
  });

  it("moldagem que não aparece ou já cancelada: recusa sem gravar", async () => {
    h.lerMoldagem.mockResolvedValue(null);
    expect((await corrigirMoldagemAction(null, form(dados))).ok).toBe(false);
    h.lerMoldagem.mockResolvedValue({ ...existente, cancelada_em: "2026-12-06T10:00:00Z" });
    expect(await corrigirMoldagemAction(null, form(dados))).toEqual({ ok: false, error: expect.stringMatching(/cancelada/i) });
    expect(h.corrigir).not.toHaveBeenCalled();
  });

  it("recusa do banco volta como frase e não atualiza as telas", async () => {
    h.corrigir.mockResolvedValue({ ok: false, error: "Confira." });
    expect(await corrigirMoldagemAction(null, form(dados))).toEqual({ ok: false, error: "Confira." });
    expect(h.revalidate).not.toHaveBeenCalled();
  });
});

describe("cancelarMoldagemAction", () => {
  beforeEach(() => {
    h.lerMoldagem.mockResolvedValue({ id: ID, projeto_id: "p9", obra_id: "o9", cancelada_em: null });
    h.podeCancelarMoldagem.mockResolvedValue(true);
    h.cancelar.mockResolvedValue({ ok: true });
  });

  it("exige sessão, motivo e a permissão de cancelar pela obra DA MOLDAGEM", async () => {
    h.requireUser.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(cancelarMoldagemAction(ID, "Engano")).rejects.toThrow("NEXT_REDIRECT");
    h.requireUser.mockResolvedValue({ id: "u1" });
    expect((await cancelarMoldagemAction(ID, "  ")).ok).toBe(false);
    expect(await cancelarMoldagemAction(ID, "Cadastrada por engano")).toEqual({ ok: true });
    expect(h.podeCancelarMoldagem).toHaveBeenCalledWith("o9");
    expect(h.cancelar).toHaveBeenCalledWith(ID, "Cadastrada por engano");
    expect(h.revalidate).toHaveBeenCalledWith("/fichas");
  });

  it("quem não é gestor nem administrador não cancela", async () => {
    h.podeCancelarMoldagem.mockResolvedValue(false);
    expect(await cancelarMoldagemAction(ID, "Engano")).toEqual({ ok: false, error: expect.stringMatching(/gestor/i) });
    expect(h.cancelar).not.toHaveBeenCalled();
  });

  it("moldagem que não aparece ou já cancelada: recusa; erro do banco volta como frase", async () => {
    h.lerMoldagem.mockResolvedValue(null);
    expect((await cancelarMoldagemAction(ID, "Engano")).ok).toBe(false);
    h.lerMoldagem.mockResolvedValue({ id: ID, projeto_id: "p9", obra_id: "o9", cancelada_em: "2026-12-06T10:00:00Z" });
    expect((await cancelarMoldagemAction(ID, "Engano")).ok).toBe(false);
    h.lerMoldagem.mockResolvedValue({ id: ID, projeto_id: "p9", obra_id: "o9", cancelada_em: null });
    h.cancelar.mockResolvedValue({ ok: false, error: "Solte o cilindro antes." });
    expect(await cancelarMoldagemAction(ID, "Engano")).toEqual({ ok: false, error: "Solte o cilindro antes." });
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
