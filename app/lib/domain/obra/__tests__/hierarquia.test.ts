import { describe, expect, it } from "vitest";
import { FILTRO_PADRAO, type ObraEscolha } from "../escolha";
import {
  COR_GRUPO_NEUTRA, LOTE_CONCESSAO, LOTE_SEM, PALETA_GRUPOS, TH_SEM, agruparConcessoes, agruparNiveis,
  corDoGrupo, enquadramentoLinhas, irmasDoTh, nivelDeParams, nivelEfetivo, nivelParaParams,
  niveisParaGeoJson, obrasDoNivel, selecionavel, noPacote, entraNaEscolha, rotuloPacote, acessosDoPacote,
  type NiveisEscolha,
} from "../hierarquia";

const ml = (...pts: [number, number][][]): GeoJSON.MultiLineString => ({ type: "MultiLineString", coordinates: pts });

const NIVEIS: NiveisEscolha = {
  projetos: [{ id: "p1", rotulo_lote: "Zona" }],
  lotes: [
    { id: "L2", codigo: "Z02", descricao: "Sul", projeto_id: "p1" },
    { id: "L1", codigo: "Z01", descricao: "Norte", projeto_id: "p1" },
  ],
  ths: [
    { id: "t1", codigo: "TH01", projeto_id: "p1", lote_concessao_id: "L1", ordem: 1, extensao_km: 10,
      linha: ml([[-40, -12], [-40, -11]]), faixas: [{ rodovia: "BR-116", km_inicial: 0, km_final: 10 }] },
    { id: "t2", codigo: "TH02", projeto_id: "p1", lote_concessao_id: "L1", ordem: 2, extensao_km: 10,
      linha: ml([[-40, -11], [-40, -10]]), faixas: [{ rodovia: "BR-116", km_inicial: 10, km_final: 20 }] },
    { id: "t3", codigo: "TH03", projeto_id: "p1", lote_concessao_id: "L2", ordem: 3, extensao_km: 10,
      linha: ml([[-39, -10], [-39, -9]]), faixas: [{ rodovia: "BR-116", km_inicial: 20, km_final: 30 }] },
  ],
};

function obra(p: Partial<ObraEscolha> & { id: string }): ObraEscolha {
  return {
    nome: `Obra ${p.id}`, codigo: null, role: "operador", situacao: "ativo",
    projeto_id: "p1", projeto_nome: "Rota", ponto: null, faixas: [], tipo_rotulo: null, tipo_chave: "duplicacao",
    lote_id: null, th_id: null, principal_id: null, lado_pista_nova: null, ...p,
  };
}
const fx = (a: number, b: number) => ({ id: `f${a}`, rodovia: "BR-116", km_inicial: a, km_final: b, sentido: null, linha: null });

const OBRAS: ObraEscolha[] = [
  obra({ id: "o1", th_id: "t1", lote_id: "L1", faixas: [fx(1, 5)] }),
  obra({ id: "o2", th_id: "t1", lote_id: "L1", situacao: "pausado", faixas: [fx(5, 9)] }),
  obra({ id: "ac1", th_id: "t1", lote_id: "L1", tipo_chave: "acessos", principal_id: "o1", faixas: [fx(2, 3)] }),
  obra({ id: "o3", th_id: "t2", lote_id: "L1", faixas: [fx(11, 15)] }),
  obra({ id: "o4", th_id: "t3", lote_id: "L2", faixas: [fx(21, 25)] }),
  // sem TH, dentro de um lote (km sem marco de TH)
  obra({ id: "o5", th_id: null, lote_id: "L2", faixas: [fx(40, 45)] }),
  // sem TH e sem lote, não atravessa nada
  obra({ id: "o6", th_id: null, lote_id: null, faixas: [fx(50, 55)] }),
  // sem TH, atravessa 3 THs → "Toda a concessão"
  obra({ id: "o7", th_id: null, lote_id: null, tipo_chave: null, faixas: [fx(0, 30)] }),
];
const TODAS = { ...FILTRO_PADRAO };
const ids = (os: readonly { id: string }[]) => os.map((o) => o.id);

describe("estado do nível na URL", () => {
  it("vai e volta", () => {
    const e = { concessao: "p1", lote: "L1", th: "t1", pacote: false };
    expect(nivelDeParams(nivelParaParams(e))).toEqual(e);
  });
  it("estado vazio não escreve nada", () => {
    expect(nivelParaParams({ concessao: null, lote: null, th: null, pacote: false }).toString()).toBe("");
    expect(nivelDeParams(new URLSearchParams())).toEqual({ concessao: null, lote: null, th: null, pacote: false });
  });
  it("th sem lote é ignorado; lote 'concessao' não tem th", () => {
    expect(nivelDeParams(new URLSearchParams("th=t1"))).toEqual({ concessao: null, lote: null, th: null, pacote: false });
    expect(nivelDeParams(new URLSearchParams("lote=concessao&th=t1")).th).toBeNull();
    expect(nivelParaParams({ concessao: "p1", lote: LOTE_CONCESSAO, th: "t1", pacote: false }).has("th")).toBe(false);
  });
  it("tokens especiais documentados", () => {
    expect(LOTE_SEM).toBe("sem");
    expect(TH_SEM).toBe("sem");
    expect(LOTE_CONCESSAO).toBe("concessao");
    expect(nivelDeParams(new URLSearchParams("lote=sem&th=sem"))).toEqual({ concessao: null, lote: "sem", th: "sem", pacote: false });
  });
});

describe("selecionavel / noPacote / entraNaEscolha (T-282)", () => {
  // T-282 (DECISÃO-133/134): adaptado de propósito — antes o acesso sem principal era "selecionavel" por si;
  // agora só o acesso sem principal E sem trecho. Com trecho ele compõe o pacote do TH.
  it("selecionavel: não-acesso, ou acesso sem principal e sem trecho", () => {
    expect(selecionavel({ tipo_chave: "acessos", principal_id: "o1", th_id: "t1" })).toBe(false);
    expect(selecionavel({ tipo_chave: "acessos", principal_id: null, th_id: "t1" })).toBe(false);
    expect(selecionavel({ tipo_chave: "acessos", principal_id: null, th_id: null })).toBe(true);
    expect(selecionavel({ tipo_chave: "acessos" })).toBe(true);
    expect(selecionavel({ tipo_chave: "duplicacao", principal_id: null, th_id: "t1" })).toBe(true);
    expect(selecionavel({ tipo_chave: null })).toBe(true);
  });
  it("noPacote: acesso sem principal e com trecho", () => {
    expect(noPacote({ tipo_chave: "acessos", principal_id: null, th_id: "t1" })).toBe(true);
    expect(noPacote({ tipo_chave: "acessos", principal_id: "o1", th_id: "t1" })).toBe(false);
    expect(noPacote({ tipo_chave: "acessos", principal_id: null, th_id: null })).toBe(false);
    expect(noPacote({ tipo_chave: "duplicacao", principal_id: null, th_id: "t1" })).toBe(false);
  });
  it("entraNaEscolha = selecionavel ou noPacote; acesso com principal fica de fora", () => {
    expect(entraNaEscolha({ tipo_chave: "acessos", principal_id: "o1", th_id: "t1" })).toBe(false);
    expect(entraNaEscolha({ tipo_chave: "acessos", principal_id: null, th_id: "t1" })).toBe(true);
    expect(entraNaEscolha({ tipo_chave: "acessos", principal_id: null, th_id: null })).toBe(true);
    expect(entraNaEscolha({ tipo_chave: "oae", th_id: "t1" })).toBe(true);
  });
  it("rotuloPacote", () => {
    expect(rotuloPacote("TH20")).toBe("Acessos do TH20");
  });
});

describe("pacote de acessos (DECISÃO-133/134)", () => {
  const PAC = [
    obra({ id: "p", th_id: "t3", lote_id: "L2" }),
    obra({ id: "ac-a", th_id: "t3", lote_id: "L2", tipo_chave: "acessos", principal_id: null, localizacao: "provisoria", faixas: [fx(21, 22)] }),
    obra({ id: "ac-b", th_id: "t3", lote_id: "L2", tipo_chave: "acessos", principal_id: null, localizacao: "confirmada", faixas: [fx(23, 24)] }),
    obra({ id: "so-pac", th_id: "t2", lote_id: "L1", tipo_chave: "acessos", principal_id: null, localizacao: "provisoria", faixas: [fx(12, 13)] }),
    obra({ id: "filho", th_id: "t3", lote_id: "L2", tipo_chave: "acessos", principal_id: "p" }),
    obra({ id: "sem-th", th_id: null, lote_id: "L2", tipo_chave: "acessos", principal_id: null, faixas: [fx(40, 41)] }),
  ];
  it("contagens no lote e no TH: obra, acesso ligado e pacote são disjuntos", () => {
    const l2 = agruparNiveis(PAC, NIVEIS, TODAS).find((x) => x.chave === "L2")!;
    // obras: p + sem-th (acesso sem principal e sem TH segue como obra própria)
    expect([l2.n_obras, l2.n_acessos, l2.n_pacote, l2.n_pacote_provisorios, l2.total_pacote]).toEqual([2, 1, 2, 1, 2]);
    expect(l2.ths.find((t) => t.chave === "t3")).toMatchObject({ n_obras: 1, n_acessos: 1, n_pacote: 2, n_pacote_provisorios: 1, total_pacote: 2 });
  });
  it("lote só com pacote não fica sem grupo; total_pacote ignora filtros, n_pacote não", () => {
    const so = [PAC[3]];
    const g = agruparNiveis(so, NIVEIS, TODAS).find((x) => x.chave === "L1")!;
    expect(g).toMatchObject({ n_obras: 0, n_pacote: 1, n_pacote_provisorios: 1, total_pacote: 1 });
    const f = agruparNiveis(so, NIVEIS, { ...TODAS, situacoes: ["pausado"] }).find((x) => x.chave === "L1")!;
    expect(f).toMatchObject({ n_pacote: 0, total_pacote: 1 });
  });
  it("obrasDoNivel esconde o pacote e o acesso ligado; acessosDoPacote lista só o pacote do TH", () => {
    const est = { concessao: "p1", lote: "L2", th: "t3", pacote: false };
    expect(ids(obrasDoNivel(PAC, NIVEIS, TODAS, est))).toEqual(["p"]);
    expect(ids(acessosDoPacote(PAC, NIVEIS, TODAS, est))).toEqual(["ac-a", "ac-b"]);
    expect(ids(acessosDoPacote(PAC, NIVEIS, { ...TODAS, situacoes: ["pausado"] }, est))).toEqual([]);
  });
  it("acessosDoPacote em ordem de km numérica, não de texto (T-282 N1)", () => {
    const est = { concessao: "p1", lote: "L2", th: "t3", pacote: true };
    const pac = (id: string, a: number, b: number) =>
      obra({ id, th_id: "t3", lote_id: "L2", tipo_chave: "acessos", nome: `Acesso ${id}`, faixas: [fx(a, b)] });
    const lista = [pac("c", 100, 110), pac("b", 74.6, 80), pac("a", 9, 10)];
    expect(ids(acessosDoPacote(lista, NIVEIS, TODAS, est))).toEqual(["a", "b", "c"]);
  });
  it("agruparConcessoes: pacote à parte", () => {
    expect(agruparConcessoes(PAC, NIVEIS, TODAS)).toEqual([
      { projeto_id: "p1", rotulo: "Rota", n_obras: 2, n_acessos: 1, n_pacote: 3 },
    ]);
  });
  it("irmasDoTh: pacote separado das obras; ativa no pacote usa o TH do próprio acesso", () => {
    const r = irmasDoTh(PAC, "p")!;
    expect(r.th_id).toBe("t3");
    expect(r.obras.map((x) => [x.obra.id, ids(x.acessos)])).toEqual([["p", ["filho"]]]);
    expect(ids(r.pacote)).toEqual(["ac-a", "ac-b"]);
    const a = irmasDoTh(PAC, "ac-b")!;
    expect(a.th_id).toBe("t3");
    expect(ids(a.pacote)).toEqual(["ac-a", "ac-b"]);
    expect(ids(a.obras.map((x) => x.obra))).toEqual(["p"]);
  });
  it("irmasDoTh de TH cujo único conteúdo é um pacote", () => {
    const r = irmasDoTh(PAC, "so-pac")!;
    expect(r).toMatchObject({ th_id: "t2", obras: [] });
    expect(ids(r.pacote)).toEqual(["so-pac"]);
  });
  it("irmasDoTh: acesso ligado usa o TH da principal; obra sem pacote devolve pacote vazio", () => {
    expect(irmasDoTh(PAC, "filho")!.th_id).toBe("t3");
    expect(irmasDoTh(OBRAS, "o2")!.pacote).toEqual([]);
  });
  it("irmasDoTh: acesso sem TH nem principal → null", () => {
    expect(irmasDoTh(PAC, "sem-th")).toBeNull();
  });
});

describe("pacote na URL e no nível efetivo", () => {
  const PAC = [
    obra({ id: "p", th_id: "t1", lote_id: "L1" }),
    obra({ id: "ac1", th_id: "t1", lote_id: "L1", tipo_chave: "acessos", localizacao: "provisoria" }),
    obra({ id: "ac2", th_id: "t2", lote_id: "L1", tipo_chave: "acessos", localizacao: "provisoria" }),
  ];
  it("pacote=1 vai e volta; sem TH real é ignorado", () => {
    const e = { concessao: "p1", lote: "L1", th: "t1", pacote: true };
    expect(nivelParaParams(e).get("pacote")).toBe("1");
    expect(nivelDeParams(nivelParaParams(e))).toEqual(e);
    expect(nivelDeParams(new URLSearchParams("lote=L1&pacote=1")).pacote).toBe(false);
    expect(nivelDeParams(new URLSearchParams("lote=L1&th=sem&pacote=1")).pacote).toBe(false);
    expect(nivelDeParams(new URLSearchParams("lote=concessao&pacote=1")).pacote).toBe(false);
    expect(nivelDeParams(new URLSearchParams("lote=L1&th=t1&pacote=2")).pacote).toBe(false);
    expect(nivelParaParams({ concessao: "p1", lote: "L1", th: "t1", pacote: false }).has("pacote")).toBe(false);
    expect(nivelParaParams({ concessao: "p1", lote: "L1", th: null, pacote: true }).has("pacote")).toBe(false);
  });
  it("TH com obras e pacote: fica no nível obra; pacote=1 vai ao nível pacote", () => {
    const base = { concessao: "p1", lote: "L1", th: "t1" };
    expect(nivelEfetivo(PAC, NIVEIS, TODAS, { ...base, pacote: false })).toMatchObject({ nivel: "obra", estado: { pacote: false } });
    expect(nivelEfetivo(PAC, NIVEIS, TODAS, { ...base, pacote: true })).toMatchObject({ nivel: "pacote", estado: { ...base, pacote: true } });
  });
  it("pacote=1 sem pacote no TH é ignorado", () => {
    const r = nivelEfetivo([PAC[0]], NIVEIS, TODAS, { concessao: "p1", lote: "L1", th: "t1", pacote: true });
    expect(r).toMatchObject({ nivel: "obra", estado: { pacote: false } });
  });
  it("TH só com pacote: pula a obra e cai no pacote; 'obra' fica em pulados", () => {
    const r = nivelEfetivo(PAC, NIVEIS, TODAS, { concessao: "p1", lote: "L1", th: "t2", pacote: false });
    expect(r.nivel).toBe("pacote");
    expect(r.estado).toEqual({ concessao: "p1", lote: "L1", th: "t2", pacote: true });
    expect(r.pulados).toContain("obra");
  });
  it("um único TH visível e só pacote: pula concessão, lote, TH e obra", () => {
    const r = nivelEfetivo([PAC[2]], NIVEIS, TODAS, { concessao: null, lote: null, th: null, pacote: false });
    expect(r.nivel).toBe("pacote");
    expect(r.estado).toEqual({ concessao: "p1", lote: "L1", th: "t2", pacote: true });
    expect(r.pulados).toEqual(["concessao", "lote", "th", "obra"]);
  });
  it("lote 'Toda a concessão' ignora pacote", () => {
    const larga = obra({ id: "larga", th_id: null, lote_id: null, faixas: [fx(0, 30)] });
    const r = nivelEfetivo([...PAC, larga], NIVEIS, TODAS, { concessao: "p1", lote: LOTE_CONCESSAO, th: null, pacote: true });
    expect(r).toMatchObject({ nivel: "obra", estado: { pacote: false } });
  });
});

describe("zona ZN09: cinco trechos, cada um com um único acesso sem principal", () => {
  const ths = ["TH40", "TH41", "TH42", "TH43", "TH44"].map((codigo, i) => ({
    id: `z${i}`, codigo, projeto_id: "p1", lote_concessao_id: "ZN09", ordem: 40 + i, extensao_km: 10,
    linha: ml([[-38, -8 + i], [-38, -7 + i]]), faixas: [{ rodovia: "BR-324", km_inicial: i * 10, km_final: i * 10 + 10 }],
  }));
  const ZN: NiveisEscolha = {
    projetos: [{ id: "p1", rotulo_lote: "Zona" }],
    lotes: [{ id: "ZN09", codigo: "ZN09", descricao: null, projeto_id: "p1" }],
    ths,
  };
  const acessos = ths.map((t, i) => obra({
    id: `a${i}`, th_id: t.id, lote_id: "ZN09", tipo_chave: "acessos", principal_id: null,
    localizacao: "provisoria", faixas: [fx(i * 10 + 1, i * 10 + 2)],
  }));
  it("a zona fica habilitada (n_obras + n_pacote > 0) e conta 5 acessos de pacote", () => {
    const g = agruparNiveis(acessos, ZN, TODAS).find((x) => x.chave === "ZN09")!;
    expect(g).toMatchObject({ n_obras: 0, n_pacote: 5, n_pacote_provisorios: 5, total_pacote: 5, n_ths: 5 });
    expect(g.ths.map((t) => [t.codigo, t.n_obras, t.n_pacote])).toEqual([
      ["TH40", 0, 1], ["TH41", 0, 1], ["TH42", 0, 1], ["TH43", 0, 1], ["TH44", 0, 1],
    ]);
  });
  it("nível efetivo: a zona única vai ao nível TH; escolher TH40 cai no pacote com 1 acesso", () => {
    const vazio = { concessao: null, lote: null, th: null, pacote: false };
    expect(nivelEfetivo(acessos, ZN, TODAS, vazio)).toMatchObject({ nivel: "th", estado: { lote: "ZN09", th: null } });
    const r = nivelEfetivo(acessos, ZN, TODAS, { concessao: "p1", lote: "ZN09", th: "z0", pacote: false });
    expect(r).toMatchObject({ nivel: "pacote", estado: { th: "z0", pacote: true } });
    expect(r.pulados).toContain("obra");
    expect(ids(acessosDoPacote(acessos, ZN, TODAS, r.estado))).toEqual(["a0"]);
  });
  it("irmasDoTh: seção com só um pacote devolve th e o acesso", () => {
    const r = irmasDoTh(acessos, "a3")!;
    expect(r.th_id).toBe("z3");
    expect(r.obras).toEqual([]);
    expect(ids(r.pacote)).toEqual(["a3"]);
  });
});

describe("agruparNiveis", () => {
  const grupos = agruparNiveis(OBRAS, NIVEIS, TODAS);
  const porChave = (c: string) => grupos.find((g) => g.chave === c)!;

  it("ordem: lotes por código, depois 'Toda a concessão', depois 'Sem {rótulo}'", () => {
    expect(grupos.map((g) => g.chave)).toEqual(["L1", "L2", LOTE_CONCESSAO, LOTE_SEM]);
  });
  it("rótulos usam a palavra da concessão", () => {
    expect(porChave("L1").rotulo).toBe("Zona Z01 · Norte");
    expect(porChave(LOTE_SEM).rotulo).toBe("Sem Zona");
    expect(porChave(LOTE_CONCESSAO).rotulo).toBe("Toda a concessão");
  });
  it("conta obras sem acessos; acessos contados à parte; THs do lote", () => {
    const l1 = porChave("L1");
    expect(l1.n_obras).toBe(3); // o1 o2 o3
    expect(l1.n_acessos).toBe(1);
    expect(l1.ths.map((t) => [t.codigo, t.n_obras, t.n_acessos])).toEqual([["TH01", 2, 1], ["TH02", 1, 0]]);
    expect(l1.n_ths).toBe(2);
  });
  it("obra sem TH fica em 'Fora dos trechos homogêneos' dentro do lote", () => {
    const l2 = porChave("L2");
    expect(l2.ths.map((t) => [t.chave, t.rotulo, t.n_obras])).toEqual([
      ["t3", "TH03", 1], [TH_SEM, "Fora dos trechos homogêneos", 1],
    ]);
  });
  it("obra sem lote e sem TH vai para 'Sem {rótulo}'; a que cruza vários THs vai para 'Toda a concessão'", () => {
    expect(porChave(LOTE_SEM).n_obras).toBe(1);
    expect(porChave(LOTE_CONCESSAO).n_obras).toBe(1);
    expect(porChave(LOTE_CONCESSAO).ths).toEqual([]);
  });
  it("contagem segue os filtros; grupo zerado continua listado (para ficar desabilitado)", () => {
    const g = agruparNiveis(OBRAS, NIVEIS, { ...FILTRO_PADRAO, situacoes: ["pausado"] });
    expect(g.find((x) => x.chave === "L1")!.n_obras).toBe(1);
    expect(g.find((x) => x.chave === "L2")!.n_obras).toBe(0);
    expect(g.find((x) => x.chave === "L2")!.total_obras).toBe(2);
    expect(g.find((x) => x.chave === "L2")!.ths.map((t) => t.chave)).toContain("t3");
  });
  it("grupos especiais sem nenhuma obra não aparecem", () => {
    const g = agruparNiveis([OBRAS[0]], NIVEIS, TODAS);
    expect(g.map((x) => x.chave)).toEqual(["L1", "L2"]);
  });
  it("TH atravessado a 50 m não conta como segundo TH (tolerância da malha)", () => {
    const quase = obra({ id: "q", th_id: null, lote_id: "L1", faixas: [fx(5, 10.05)] });
    const g = agruparNiveis([quase], NIVEIS, TODAS);
    expect(g.map((x) => x.chave)).toEqual(["L1", "L2"]); // não é "Toda a concessão"
    expect(g[0].ths.find((t) => t.chave === TH_SEM)?.n_obras).toBe(1);
  });
});

describe("agruparConcessoes", () => {
  it("conta obras selecionáveis por concessão sob os filtros", () => {
    const r = agruparConcessoes(OBRAS, NIVEIS, TODAS);
    expect(r).toEqual([{ projeto_id: "p1", rotulo: "Rota", n_obras: 7, n_acessos: 1, n_pacote: 0 }]);
  });
});

describe("nivelEfetivo", () => {
  it("com 1 concessão e vários lotes: pula a concessão e para no lote", () => {
    const r = nivelEfetivo(OBRAS, NIVEIS, TODAS, { concessao: null, lote: null, th: null, pacote: false });
    expect(r.nivel).toBe("lote");
    expect(r.estado).toEqual({ concessao: "p1", lote: null, th: null, pacote: false });
    expect(r.pulados).toEqual(["concessao"]);
  });
  it("2 concessões: fica no nível concessão", () => {
    const duas = [...OBRAS, obra({ id: "x", projeto_id: "p2", th_id: null })];
    const r = nivelEfetivo(duas, { ...NIVEIS, projetos: [...NIVEIS.projetos, { id: "p2", rotulo_lote: "Lote" }] }, TODAS,
      { concessao: null, lote: null, th: null, pacote: false });
    expect(r.nivel).toBe("concessao");
    expect(r.pulados).toEqual([]);
  });
  it("um só lote com obras sob os filtros: pula o lote; vários THs: para no TH", () => {
    const r = nivelEfetivo(OBRAS, NIVEIS, { ...TODAS, tipos: ["duplicacao"], rodovia: "BR-116", kmDe: 0, kmAte: 15 }, { concessao: "p1", lote: null, th: null, pacote: false });
    expect(r.estado.lote).toBe("L1");
    expect(r.nivel).toBe("th");
    expect(r.pulados).toEqual(["lote"]);
  });
  it("um só TH com obras: pula lote e TH e chega nas obras", () => {
    const r = nivelEfetivo(OBRAS, NIVEIS, { ...TODAS, tipos: ["duplicacao"], rodovia: "BR-116", kmDe: 0, kmAte: 9 }, { concessao: "p1", lote: null, th: null, pacote: false });
    expect(r.estado).toEqual({ concessao: "p1", lote: "L1", th: "t1", pacote: false });
    expect(r.nivel).toBe("obra");
    expect(r.pulados).toEqual(["lote", "th"]);
  });
  it("respeita o que o usuário escolheu; id vencido na URL é ignorado", () => {
    expect(nivelEfetivo(OBRAS, NIVEIS, TODAS, { concessao: "p1", lote: "L1", th: "t2", pacote: false }).nivel).toBe("obra");
    const r = nivelEfetivo(OBRAS, NIVEIS, TODAS, { concessao: "p1", lote: "inexistente", th: "t2", pacote: false });
    expect(r.nivel).toBe("lote");
    expect(r.estado.lote).toBeNull();
    expect(r.estado.th).toBeNull();
  });
  it("lote 'Toda a concessão' vai direto às obras", () => {
    const r = nivelEfetivo(OBRAS, NIVEIS, TODAS, { concessao: "p1", lote: LOTE_CONCESSAO, th: null, pacote: false });
    expect(r.nivel).toBe("obra");
    expect(r.estado.th).toBeNull();
  });
  it("sem nenhuma obra sob os filtros: fica no nível lote (lista tudo desabilitado)", () => {
    const r = nivelEfetivo(OBRAS, NIVEIS, { ...TODAS, q: "nada-casa" }, { concessao: null, lote: null, th: null, pacote: false });
    expect(r.nivel).toBe("lote");
  });
});

describe("obrasDoNivel", () => {
  it("TH: só as obras do TH, sem acessos", () => {
    expect(ids(obrasDoNivel(OBRAS, NIVEIS, TODAS, { concessao: "p1", lote: "L1", th: "t1", pacote: false }))).toEqual(["o1", "o2"]);
  });
  it("lote: todas as selecionáveis do lote", () => {
    expect(ids(obrasDoNivel(OBRAS, NIVEIS, TODAS, { concessao: "p1", lote: "L1", th: null, pacote: false }))).toEqual(["o1", "o2", "o3"]);
  });
  it("grupos especiais", () => {
    expect(ids(obrasDoNivel(OBRAS, NIVEIS, TODAS, { concessao: "p1", lote: LOTE_CONCESSAO, th: null, pacote: false }))).toEqual(["o7"]);
    expect(ids(obrasDoNivel(OBRAS, NIVEIS, TODAS, { concessao: "p1", lote: LOTE_SEM, th: null, pacote: false }))).toEqual(["o6"]);
    expect(ids(obrasDoNivel(OBRAS, NIVEIS, TODAS, { concessao: "p1", lote: "L2", th: TH_SEM, pacote: false }))).toEqual(["o5"]);
  });
  it("aplica filtros", () => {
    expect(ids(obrasDoNivel(OBRAS, NIVEIS, { ...TODAS, situacoes: ["pausado"] }, { concessao: "p1", lote: "L1", th: "t1", pacote: false }))).toEqual(["o2"]);
  });
});

describe("enquadramentoLinhas", () => {
  it("união das linhas; vazio → null", () => {
    expect(enquadramentoLinhas([NIVEIS.ths[0].linha, NIVEIS.ths[2].linha, null])).toEqual([[-40, -12], [-39, -9]]);
    expect(enquadramentoLinhas([null])).toBeNull();
    expect(enquadramentoLinhas([])).toBeNull();
  });
  it("junta com um enquadramento extra (ex.: obras do TH)", () => {
    expect(enquadramentoLinhas([NIVEIS.ths[0].linha], [[-41, -13], [-38, -8]])).toEqual([[-41, -13], [-38, -8]]);
    expect(enquadramentoLinhas([], [[0, 0], [1, 1]])).toEqual([[0, 0], [1, 1]]);
  });
  it("aguenta muitos pontos (sem spread)", () => {
    const pts = Array.from({ length: 200_000 }, (_, i) => [i / 1000, -i / 1000] as [number, number]);
    expect(enquadramentoLinhas([ml(pts)])).toEqual([[0, -199.999], [199.999, -0]]);
  });
});

describe("corDoGrupo", () => {
  it("ciclo na paleta; vizinhos diferem; neutra não está na paleta", () => {
    expect(corDoGrupo(0)).toBe(PALETA_GRUPOS[0]);
    expect(corDoGrupo(PALETA_GRUPOS.length)).toBe(PALETA_GRUPOS[0]);
    for (let i = 0; i < 20; i++) expect(corDoGrupo(i)).not.toBe(corDoGrupo(i + 1));
    expect(PALETA_GRUPOS).not.toContain(COR_GRUPO_NEUTRA);
  });
  it("ordem negativa ou fracionária não quebra", () => {
    expect(PALETA_GRUPOS).toContain(corDoGrupo(-1));
    expect(PALETA_GRUPOS).toContain(corDoGrupo(1.5));
  });
});

describe("niveisParaGeoJson", () => {
  const props = (fc: GeoJSON.FeatureCollection) => fc.features.map((f) => f.properties);
  it("nível lote: linhas dos THs coloridas pelo lote (ordem do código)", () => {
    const fc = niveisParaGeoJson(NIVEIS, { concessao: "p1", lote: null, th: null, pacote: false });
    expect(fc.features).toHaveLength(3);
    const cor = (id: string) => fc.features.find((f) => f.properties?.thId === id)!.properties!.cor;
    expect(cor("t1")).toBe(cor("t2"));
    expect(cor("t1")).toBe(corDoGrupo(0)); // Z01 é o primeiro por código
    expect(cor("t3")).toBe(corDoGrupo(1));
    expect(fc.features[0].geometry.type).toBe("MultiLineString");
  });
  it("nível TH-lista: THs do lote por ordem, os outros lotes esmaecidos", () => {
    const fc = niveisParaGeoJson(NIVEIS, { concessao: "p1", lote: "L1", th: null, pacote: false });
    const p = props(fc);
    expect(p.filter((x) => !x!.esmaecido).map((x) => x!.thId)).toEqual(["t1", "t2"]);
    expect(p.filter((x) => x!.esmaecido).map((x) => x!.thId)).toEqual(["t3"]);
    expect(fc.features.find((f) => f.properties?.thId === "t1")!.properties!.cor)
      .not.toBe(fc.features.find((f) => f.properties?.thId === "t2")!.properties!.cor);
  });
  it("nível obra: só a linha do TH escolhido, como base", () => {
    const fc = niveisParaGeoJson(NIVEIS, { concessao: "p1", lote: "L1", th: "t2", pacote: false });
    expect(props(fc)).toMatchObject([{ thId: "t2", base: true }]);
  });
  it("sem linha ou outra concessão: nada; lote especial: nada", () => {
    expect(niveisParaGeoJson(NIVEIS, { concessao: "p9", lote: null, th: null, pacote: false }).features).toEqual([]);
    expect(niveisParaGeoJson(NIVEIS, { concessao: "p1", lote: LOTE_CONCESSAO, th: null, pacote: false }).features).toEqual([]);
    const sem = { ...NIVEIS, ths: [{ ...NIVEIS.ths[0], linha: null }] };
    expect(niveisParaGeoJson(sem, { concessao: null, lote: null, th: null, pacote: false }).features).toEqual([]);
  });
  it("TH sem lote entra em cinza neutro no nível lote", () => {
    const n = { ...NIVEIS, ths: [{ ...NIVEIS.ths[0], lote_concessao_id: null }] };
    expect(niveisParaGeoJson(n, { concessao: null, lote: null, th: null, pacote: false }).features[0].properties!.cor).toBe(COR_GRUPO_NEUTRA);
  });
});

describe("irmasDoTh", () => {
  it("obras do mesmo TH com os acessos aninhados na principal", () => {
    const r = irmasDoTh(OBRAS, "o2")!;
    expect(r.th_id).toBe("t1");
    expect(r.obras.map((x) => [x.obra.id, ids(x.acessos)])).toEqual([["o1", ["ac1"]], ["o2", []]]);
  });
  it("a obra ativa sendo um acesso: usa o TH da principal", () => {
    expect(irmasDoTh(OBRAS, "ac1")!.th_id).toBe("t1");
  });
  it("sem TH ou id desconhecido: null", () => {
    expect(irmasDoTh(OBRAS, "o5")).toBeNull();
    expect(irmasDoTh(OBRAS, "zzz")).toBeNull();
  });
  it("aceita objetos com só os campos necessários", () => {
    const so = [{ id: "a", th_id: "t", principal_id: null, tipo_chave: "oae" }, { id: "b", th_id: "t", principal_id: null, tipo_chave: "oae" }];
    expect(irmasDoTh(so, "a")!.obras).toHaveLength(2);
  });
});
