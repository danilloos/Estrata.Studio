import { describe, it, expect } from "vitest";
import { FILTRO_PADRAO } from "@/lib/domain/obra/escolha";
import {
  COR_GRUPO_NEUTRA, agruparConcessoes, agruparNiveis, corDoGrupo, nivelEfetivo, type EstadoNivel,
} from "@/lib/domain/obra/hierarquia";
import {
  MSG_SEM_OBRA_COM_FILTRO, avisoDoNivel, dicaLote, dicaTh, textoKmDoTh, itensConcessao, itensLote, itensTh, montarTrilha, plural,
} from "../niveis_itens";
import { NIVEIS, NIVEIS_P, OBRAS_N, OBRAS_P } from "./_fixtura_niveis";

const grupos = () => agruparNiveis(OBRAS_N, NIVEIS, FILTRO_PADRAO);
const VAZIO: EstadoNivel = { concessao: null, lote: null, th: null, pacote: false };

describe("plural", () => {
  it("singular só no 1; milhar pt-BR", () => {
    expect(plural(1, "obra", "obras")).toBe("1 obra");
    expect(plural(0, "obra", "obras")).toBe("0 obras");
    expect(plural(1200, "obra", "obras")).toBe("1.200 obras");
  });
});

describe("itensLote (copy do desenho §5.5, palavra do cliente)", () => {
  it("lote: '{Rotulo} {codigo}', descrição e contagens; cor segue a ordem do mapa", () => {
    const itens = itensLote(grupos(), "Zona");
    const z1 = itens.find((i) => i.chave === "L1")!;
    expect(z1.titulo).toBe("Zona Z01");
    expect(z1.descricao).toBe("Norte");
    expect(z1.resumo).toBe("2 trechos homogêneos · 3 obras · 1 acesso");
    expect(z1.cor).toBe(corDoGrupo(0));
    expect(itens.find((i) => i.chave === "L2")!.cor).toBe(corDoGrupo(1));
    expect(z1.desabilitado).toBe(false);
  });
  it("'Toda a concessão' é grupo especial, ao lado das zonas, em cinza e só com obras", () => {
    const itens = itensLote(grupos(), "Zona");
    const todo = itens.find((i) => i.chave === "concessao")!;
    expect(todo.titulo).toBe("Toda a concessão");
    expect(todo.resumo).toBe("1 obra");
    expect(todo.cor).toBe(COR_GRUPO_NEUTRA);
    expect(itens.map((i) => i.chave)).toEqual(["L1", "L2", "concessao"]);
  });
  it("sem obra após filtro: desabilitado com 'Nenhuma obra com estes filtros'", () => {
    const g = agruparNiveis(OBRAS_N, NIVEIS, { ...FILTRO_PADRAO, q: "o4" });
    const z1 = itensLote(g, "Zona").find((i) => i.chave === "L1")!;
    expect(z1.desabilitado).toBe(true);
    expect(z1.resumo).toBe(MSG_SEM_OBRA_COM_FILTRO);
    expect(MSG_SEM_OBRA_COM_FILTRO).toBe("Nenhuma obra com estes filtros");
  });
  it("contagens seguem os filtros (acesso ligado vem depois das obras, sem somar a elas)", () => {
    const g = agruparNiveis(OBRAS_N, NIVEIS, { ...FILTRO_PADRAO, situacoes: ["ativo"] });
    expect(itensLote(g, "Zona").find((i) => i.chave === "L1")!.resumo).toBe("2 trechos homogêneos · 2 obras · 1 acesso");
  });
});

describe("itensTh", () => {
  const ths = () => grupos().find((g) => g.chave === "L1")!.ths;
  it("'TH01', rodovia e km em pt-BR, obras e acessos", () => {
    const t1 = itensTh(ths()).find((i) => i.chave === "t1")!;
    expect(t1.titulo).toBe("TH01");
    expect(t1.descricao).toBe("BR-116/BA km 0,0–10,0");
    expect(t1.resumo).toBe("2 obras · 1 acesso");
    expect(itensTh(ths()).find((i) => i.chave === "t2")!.resumo).toBe("1 obra");
  });
  it("cor do TH vem da ordem, como no mapa", () => {
    expect(itensTh(ths()).find((i) => i.chave === "t2")!.cor).toBe(corDoGrupo(2));
  });
});

describe("itensConcessao", () => {
  it("nome e total de obras", () => {
    const i = itensConcessao(agruparConcessoes(OBRAS_N, NIVEIS, FILTRO_PADRAO));
    expect(i[0]).toMatchObject({ chave: "p1", titulo: "Concessão Exemplo", resumo: "5 obras", desabilitado: false });
  });
});

describe("dicas do mapa", () => {
  it("lote: nome, trechos e obras; TH: código e obras", () => {
    const g = grupos();
    expect(dicaLote(g.find((x) => x.chave === "L1")!, "Zona")).toBe("Zona Z01 · 2 trechos · 3 obras");
    expect(dicaLote(g.find((x) => x.chave === "concessao")!, "Zona")).toBe("Toda a concessão · 1 obra");
    expect(dicaTh(g.find((x) => x.chave === "L1")!.ths[0])).toBe("TH01 · 2 obras");
  });
  it("km por rodovia, juntando as faixas", () => {
    expect(textoKmDoTh([])).toBeNull();
    expect(textoKmDoTh([
      { rodovia: "BR-116/BA", km_inicial: 270, km_final: 280 }, { rodovia: "BR-116/BA", km_inicial: 280, km_final: 289.9 },
      { rodovia: "BA-001", km_inicial: 1, km_final: 2 },
    ])).toBe("BR-116/BA km 270,0–289,9 · BA-001 km 1,0–2,0");
  });
});

describe("avisoDoNivel", () => {
  it("diz o nível e a contagem", () => {
    expect(avisoDoNivel("TH01", plural(7, "obra", "obras"))).toBe("TH01: 7 obras");
  });
});

describe("montarTrilha", () => {
  const filtro = FILTRO_PADRAO;
  const alvo = (e: EstadoNivel) => nivelEfetivo(OBRAS_N, NIVEIS, filtro, e).estado;
  const base = { concessoes: [{ id: "p1", nome: "Concessão Exemplo" }], grupos: grupos(), alvoEfetivo: alvo };

  it("nível lote com uma concessão: só o nome dela (atual, sem botão)", () => {
    const nivel = nivelEfetivo(OBRAS_N, NIVEIS, filtro, VAZIO);
    expect(nivel.nivel).toBe("lote");
    const t = montarTrilha({ ...base, nivel, multiplasConcessoes: false });
    expect(t.map((i) => i.rotulo)).toEqual(["Concessão Exemplo"]);
    expect(t[0].ir).toBeNull();
  });
  it("no TH: ancestrais são botões com o alvo certo; o último é o atual", () => {
    const nivel = nivelEfetivo(OBRAS_N, NIVEIS, filtro, { concessao: "p1", lote: "L1", th: "t1", pacote: false });
    const t = montarTrilha({ ...base, nivel, multiplasConcessoes: false });
    expect(t.map((i) => i.rotulo)).toEqual(["Concessão Exemplo", "Zona Z01 · Norte", "TH01"]);
    expect(t[0].ir).toEqual({ concessao: "p1", lote: null, th: null, pacote: false });
    expect(t[1].ir).toEqual({ concessao: "p1", lote: "L1", th: null, pacote: false });
    expect(t[2].ir).toBeNull();
  });
  it("com várias concessões começa em 'Todas as concessões'", () => {
    const nivel = nivelEfetivo(OBRAS_N, NIVEIS, filtro, { concessao: "p1", lote: "L1", th: null, pacote: false });
    const t = montarTrilha({ ...base, nivel, multiplasConcessoes: true });
    expect(t[0]).toMatchObject({ rotulo: "Todas as concessões", ir: VAZIO });
  });
  it("ancestral cujo alvo cai no mesmo nível (nível pulado) vira texto simples", () => {
    // Um só TH visível no lote L2 → th pulado: subir para L2 não muda nada.
    const nivel = nivelEfetivo(OBRAS_N, NIVEIS, filtro, { concessao: "p1", lote: "L2", th: null, pacote: false });
    expect(nivel.nivel).toBe("obra");
    const t = montarTrilha({ ...base, nivel, multiplasConcessoes: false });
    const lote = t.find((i) => i.rotulo.startsWith("Zona Z02"))!;
    expect(lote.ir).toBeNull();
    expect(t.at(-1)!.rotulo).toBe("TH03");
  });
  it("grupo especial usa o nome do grupo", () => {
    const nivel = nivelEfetivo(OBRAS_N, NIVEIS, filtro, { concessao: "p1", lote: "concessao", th: null, pacote: false });
    const t = montarTrilha({ ...base, nivel, multiplasConcessoes: false });
    expect(t.at(-1)!.rotulo).toBe("Toda a concessão");
  });
});

describe("T-282: pacote de acessos nas listas (desenho B)", () => {
  const gruposP = (filtro = FILTRO_PADRAO) => agruparNiveis(OBRAS_P, NIVEIS_P, filtro);
  it("trecho: obras e acessos (ligados + pacote), parte zero omitida", () => {
    const itens = itensTh(gruposP().find((g) => g.chave === "L1")!.ths);
    expect(itens.find((i) => i.chave === "t1")!.resumo).toBe("2 obras · 1 acesso");
    expect(itens.find((i) => i.chave === "t2")!.resumo).toBe("1 obra · 2 acessos");
  });
  it("trecho só de pacote: só acessos, habilitado", () => {
    const itens = itensTh(gruposP().find((g) => g.chave === "L9")!.ths);
    expect(itens.map((i) => [i.chave, i.resumo, i.desabilitado])).toEqual([
      ["t40", "1 acesso", false], ["t41", "1 acesso", false],
    ]);
  });
  it("zona só de pacote: '2 trechos homogêneos · 2 acessos', habilitada (ZN09)", () => {
    const z9 = itensLote(gruposP(), "Zona").find((i) => i.chave === "L9")!;
    expect(z9.resumo).toBe("2 trechos homogêneos · 2 acessos");
    expect(z9.desabilitado).toBe(false);
    expect(itensLote(gruposP(), "Zona").find((i) => i.chave === "L1")!.resumo).toBe("2 trechos homogêneos · 3 obras · 3 acessos");
  });
  it("concessão sem obra mas com pacote fica habilitada e diz os acessos", () => {
    const so = OBRAS_P.filter((o) => o.id.startsWith("z"));
    const i = itensConcessao(agruparConcessoes(so, NIVEIS_P, FILTRO_PADRAO))[0];
    expect(i).toMatchObject({ resumo: "2 acessos", desabilitado: false });
  });
  it("desabilita só quando não há obra nem pacote após o filtro", () => {
    const g = gruposP({ ...FILTRO_PADRAO, q: "zzz" });
    for (const i of [...itensLote(g, "Zona"), ...itensTh(g.flatMap((x) => x.ths))]) expect(i.desabilitado).toBe(true);
    const so_pacote = gruposP({ ...FILTRO_PADRAO, situacoes: ["ativo"] });
    expect(itensLote(so_pacote, "Zona").find((i) => i.chave === "L9")!.desabilitado).toBe(false);
  });
  it("dicas do mapa: trecho sem obra diz os acessos", () => {
    const g = gruposP();
    expect(dicaTh(g.find((x) => x.chave === "L9")!.ths[0])).toBe("TH40 · 1 acesso");
    expect(dicaLote(g.find((x) => x.chave === "L9")!, "Zona")).toBe("Zona Z09 · 2 trechos · 2 acessos");
    expect(dicaTh(g.find((x) => x.chave === "L1")!.ths[1])).toBe("TH02 · 1 obra");
  });
  describe("trilha", () => {
    const base = { concessoes: [{ id: "p1", nome: "Concessão Exemplo" }], grupos: gruposP(), multiplasConcessoes: false,
      alvoEfetivo: (e: EstadoNivel) => nivelEfetivo(OBRAS_P, NIVEIS_P, FILTRO_PADRAO, e).estado };
    it("trecho com obras e pacote: 'Acessos do TH02' é o atual e o trecho vira botão para a lista de obras", () => {
      const nivel = nivelEfetivo(OBRAS_P, NIVEIS_P, FILTRO_PADRAO, { concessao: "p1", lote: "L1", th: "t2", pacote: true });
      expect(nivel.nivel).toBe("pacote");
      const t = montarTrilha({ ...base, nivel });
      expect(t.map((i) => i.rotulo)).toEqual(["Concessão Exemplo", "Zona Z01 · Norte", "TH02", "Acessos do TH02"]);
      expect(t[2].ir).toEqual({ concessao: "p1", lote: "L1", th: "t2", pacote: false });
      expect(t[3].ir).toBeNull();
    });
    it("trecho que só tem pacote vai direto a ele: o item do trecho é texto simples", () => {
      const nivel = nivelEfetivo(OBRAS_P, NIVEIS_P, FILTRO_PADRAO, { concessao: "p1", lote: "L9", th: "t40", pacote: false });
      expect(nivel.nivel).toBe("pacote");
      const t = montarTrilha({ ...base, nivel });
      expect(t.map((i) => i.rotulo).slice(-2)).toEqual(["TH40", "Acessos do TH40"]);
      expect(t.at(-2)!.ir).toBeNull();
    });
    it("no nível de obra o pacote não aparece na trilha", () => {
      const nivel = nivelEfetivo(OBRAS_P, NIVEIS_P, FILTRO_PADRAO, { concessao: "p1", lote: "L1", th: "t2", pacote: false });
      expect(montarTrilha({ ...base, nivel }).map((i) => i.rotulo).at(-1)).toBe("TH02");
    });
  });
});
