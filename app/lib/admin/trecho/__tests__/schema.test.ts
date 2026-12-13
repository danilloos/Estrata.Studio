import { describe, it, expect } from "vitest";
import { linhaDaRestricao, literaisDaRestricao } from "@/lib/__tests__/base_sql";
import {
  LADOS_PISTA_NOVA,
  ROTULO_LOTE_MAX,
  ROTULO_LOTE_MIN,
  descreverBloqueio,
  ladoPistaNovaSchema,
  rotuloLoteSchema,
  situacaoDaPrevia,
  textoCriterio,
  textoLocalizacao,
  confirmarLocalizacaoSchema,
  ESTUDO_REF_MIN,
  ESTUDO_REF_MAX,
  type LinhaPrevia,
} from "../schema";
import { hojeLocal } from "@/lib/domain/format";

describe("paridade TS x SQL (trecho homogêneo)", () => {
  it("lado da pista nova: mesmos dois valores do CHECK", () => {
    expect([...LADOS_PISTA_NOVA].sort()).toEqual(literaisDaRestricao("obra_lado_pista_nova_check").sort());
  });

  it("palavra do lote: mesmo intervalo de tamanho do CHECK", () => {
    const m = />= (\d+)\) AND \(length\(btrim\(rotulo_lote\)\) <= (\d+)/.exec(linhaDaRestricao("projeto_rotulo_lote_check"));
    expect(m).not.toBeNull();
    expect([ROTULO_LOTE_MIN, ROTULO_LOTE_MAX]).toEqual([Number(m![1]), Number(m![2])]);
  });
});

describe("ladoPistaNovaSchema", () => {
  it("aceita direito e esquerdo; vazio e nulo viram nulo", () => {
    expect(ladoPistaNovaSchema.parse("direito")).toBe("direito");
    expect(ladoPistaNovaSchema.parse("esquerdo")).toBe("esquerdo");
    expect(ladoPistaNovaSchema.parse("")).toBeNull();
    expect(ladoPistaNovaSchema.parse(null)).toBeNull();
  });
  it("recusa outro valor", () => {
    expect(ladoPistaNovaSchema.safeParse("norte").success).toBe(false);
  });
});

describe("rotuloLoteSchema", () => {
  it("apara espaços e aceita de 2 a 30 caracteres", () => {
    expect(rotuloLoteSchema.parse("  Zona ")).toBe("Zona");
    expect(rotuloLoteSchema.safeParse("Z").success).toBe(false);
    expect(rotuloLoteSchema.safeParse("x".repeat(31)).success).toBe(false);
    expect(rotuloLoteSchema.safeParse("x".repeat(30)).success).toBe(true);
  });
  it("só espaços não vale", () => {
    expect(rotuloLoteSchema.safeParse("    ").success).toBe(false);
  });
});

describe("textoCriterio", () => {
  it("escreve como o administrador lê (T-282: sem 'mais próxima'; pacote do trecho)", () => {
    expect(textoCriterio("ampliacao", false, true)).toBe("Automática: ampliação a até 2 km");
    expect(textoCriterio("ampliacao", true, true)).toBe("Correção manual");
    expect(textoCriterio(null, true, false)).toBe("Correção manual");
    expect(textoCriterio(null, false, true)).toBe("Pacote de acessos do trecho");
    expect(textoCriterio(null, false, false)).toBe("Sem trecho homogêneo");
  });
});

describe("textoLocalizacao (T-282)", () => {
  it("provisória é uma palavra", () => {
    expect(textoLocalizacao(null)).toBe("Provisória");
    expect(textoLocalizacao({ estado: "provisoria", estudo_data: null, estudo_ref: null, confirmada_por_nome: null, confirmada_em: null })).toBe("Provisória");
  });
  it("confirmada diz o estudo, a referência, quem e quando (dia de São Paulo)", () => {
    expect(
      textoLocalizacao({
        estado: "confirmada",
        estudo_data: "2027-03-12",
        estudo_ref: "RT-045",
        confirmada_por_nome: "Ana Souza",
        confirmada_em: "2027-03-14T15:00:00Z",
      })
    ).toBe("Confirmada · estudo de 12/03/2027 · RT-045 · por Ana Souza em 14/03/2027");
    // 01:00 UTC ainda é o dia anterior em São Paulo
    expect(
      textoLocalizacao({ estado: "confirmada", estudo_data: "2027-03-12", estudo_ref: "RT-045", confirmada_por_nome: null, confirmada_em: "2027-03-15T01:00:00Z" })
    ).toBe("Confirmada · estudo de 12/03/2027 · RT-045 · em 14/03/2027");
  });
});

describe("confirmarLocalizacaoSchema (T-282)", () => {
  const hoje = hojeLocal();
  it("aceita data até hoje e referência aparada", () => {
    const r = confirmarLocalizacaoSchema.safeParse({ estudo_data: hoje, estudo_ref: "  RT-045  " });
    expect(r.success && r.data).toEqual({ estudo_data: hoje, estudo_ref: "RT-045" });
  });
  it("recusa data futura, vazia ou mal formada", () => {
    const amanha = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    expect(confirmarLocalizacaoSchema.safeParse({ estudo_data: amanha, estudo_ref: "RT-045" }).success).toBe(false);
    expect(confirmarLocalizacaoSchema.safeParse({ estudo_data: "", estudo_ref: "RT-045" }).success).toBe(false);
    expect(confirmarLocalizacaoSchema.safeParse({ estudo_data: "12/03/2027", estudo_ref: "RT-045" }).success).toBe(false);
  });
  it("referência de 2 a 200 caracteres", () => {
    expect(confirmarLocalizacaoSchema.safeParse({ estudo_data: hoje, estudo_ref: " x " }).success).toBe(false);
    expect(confirmarLocalizacaoSchema.safeParse({ estudo_data: hoje, estudo_ref: "x".repeat(201) }).success).toBe(false);
    expect(confirmarLocalizacaoSchema.safeParse({ estudo_data: hoje, estudo_ref: "x".repeat(200) }).success).toBe(true);
    expect(ESTUDO_REF_MIN).toBe(2);
    expect(ESTUDO_REF_MAX).toBe(200);
  });
});

describe("descreverBloqueio", () => {
  it("lançamentos: diz o tipo e a quantidade em palavras", () => {
    expect(descreverBloqueio("bloqueada:lancamentos:etapa_obra=1,ensaio=3")).toEqual([
      "Tem dados lançados: 1 etapa da obra, 3 ensaios.",
    ]);
  });
  it("trecho cadastrado que atravessa o limite", () => {
    expect(descreverBloqueio("bloqueada:trecho_atravessa_limite:2")).toEqual([
      "2 trechos cadastrados na obra atravessam o limite entre dois trechos homogêneos.",
    ]);
    expect(descreverBloqueio("bloqueada:trecho_atravessa_limite:1")).toEqual([
      "1 trecho cadastrado na obra atravessa o limite entre dois trechos homogêneos.",
    ]);
  });
  it("os dois motivos juntos", () => {
    expect(descreverBloqueio("bloqueada:lancamentos:etapa_obra=1;trecho_atravessa_limite:2")).toHaveLength(2);
  });
  it("tabela desconhecida usa o nome sem sublinhado; motivo desconhecido não quebra", () => {
    expect(descreverBloqueio("bloqueada:lancamentos:foo_bar=2")[0]).toContain("2 registros de foo bar");
    expect(descreverBloqueio("bloqueada:coisa_nova")).toEqual(["Motivo não reconhecido: coisa_nova."]);
  });
});

const linha = (over: Partial<LinhaPrevia>): LinhaPrevia => ({
  obra_id: "o1",
  th_codigo: null,
  trecho_homogeneo_id: null,
  faixas: null,
  bloqueio: null,
  ...over,
});

describe("situacaoDaPrevia", () => {
  it("sem bloqueio: lista os pedaços por trecho homogêneo", () => {
    const s = situacaoDaPrevia([
      linha({ th_codigo: "TH20", faixas: [{ rodovia: "BR-116/BA", sentido: "Norte", km_inicial: 10, km_final: 15 }] }),
      linha({ th_codigo: "TH21", faixas: [{ rodovia: "BR-116/BA", sentido: "Norte", km_inicial: 15, km_final: 20 }] }),
    ]);
    expect(s.tipo).toBe("dividir");
    if (s.tipo === "dividir") {
      expect(s.pedacos.map((p) => p.th_codigo)).toEqual(["TH20", "TH21"]);
      expect(s.pedacos[0].faixas[0].km_final).toBe(15);
    }
  });

  it("bloqueada: guarda os motivos em palavras", () => {
    const s = situacaoDaPrevia([
      linha({ th_codigo: "TH20", bloqueio: "bloqueada:lancamentos:etapa_obra=1" }),
      linha({ th_codigo: "TH21", bloqueio: "bloqueada:lancamentos:etapa_obra=1" }),
    ]);
    expect(s).toEqual({ tipo: "bloqueada", motivos: ["Tem dados lançados: 1 etapa da obra."] });
  });

  it("excluída da regra e não atravessa", () => {
    expect(situacaoDaPrevia([linha({ bloqueio: "excluida_da_regra" })]).tipo).toBe("inteira_por_regra");
    expect(situacaoDaPrevia([linha({ bloqueio: "nao_atravessa" })]).tipo).toBe("nao_atravessa");
  });
});
