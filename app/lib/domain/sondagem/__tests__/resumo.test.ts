import { describe, it, expect } from "vitest";
import {
  camadaSubleito,
  cbrDoSubleito,
  dataDoFuro,
  resumoNa,
  textoAlternativoPerfil,
  textoCbr,
} from "../resumo";

const cam = (id: string, de: number, funcao: string | null) => ({ id, prof_de_m: de, funcao_pavimento: funcao });
const ens = (id: string, data: string, criado: string, valor: number | string | null, extra: Record<string, unknown> = {}) => ({
  id,
  tipo: "compactacao_isc_cbr",
  data,
  criado_em: criado,
  resultado_valor: valor,
  resultado_unidade: "%",
  ...extra,
});

describe("camadaSubleito", () => {
  it("devolve a mais rasa marcada como subleito", () => {
    const r = camadaSubleito([cam("c3", 3, "subleito"), cam("c1", 0, "base"), cam("c2", 1.5, "subleito")]);
    expect(r?.id).toBe("c2");
  });
  it("sem marcação devolve null, sem adivinhar pela profundidade", () => {
    expect(camadaSubleito([cam("c1", 0, null), cam("c2", 2, "reforco")])).toBeNull();
    expect(camadaSubleito([])).toBeNull();
  });
});

describe("cbrDoSubleito", () => {
  it("pega o mais recente por data e desempata por criado_em", () => {
    const r = cbrDoSubleito([
      ens("a", "2026-10-01", "2026-10-01T10:00:00Z", 8),
      ens("b", "2026-11-03", "2026-11-03T08:00:00Z", 12),
      ens("c", "2026-11-03", "2026-11-03T09:00:00Z", 13),
    ]);
    expect(r?.id).toBe("c");
  });
  it("ignora outros tipos de ensaio", () => {
    expect(cbrDoSubleito([ens("a", "2026-11-03", "2026-11-03T08:00:00Z", 12, { tipo: "rice" })])).toBeNull();
  });
  it("ignora ensaio sem valor lançado", () => {
    const r = cbrDoSubleito([ens("a", "2026-10-01", "2026-10-01T10:00:00Z", 8), ens("b", "2026-11-03", "2026-11-03T08:00:00Z", null)]);
    expect(r?.id).toBe("a");
  });
  it("lista vazia devolve null", () => {
    expect(cbrDoSubleito([])).toBeNull();
  });
});

describe("textoCbr", () => {
  it("valor numérico com uma casa e data pt-BR", () => {
    expect(
      textoCbr({ estado: "ok", valor: 12, unidade: "%", data: "2026-11-03T00:00:00Z", camada: "c2" })
    ).toBe("CBR do subleito: 12,0 % (ensaio de 03/11/2026)");
  });
  it("valor textual aparece como foi escrito", () => {
    expect(textoCbr({ estado: "ok", valor: "> 20", unidade: "%", data: "2026-11-03", camada: "c2" })).toBe(
      "CBR do subleito: > 20 % (ensaio de 03/11/2026)"
    );
  });
  it("os três outros estados", () => {
    expect(textoCbr({ estado: "sem_subleito" })).toBe("CBR do subleito: camada de subleito não marcada");
    expect(textoCbr({ estado: "sem_ensaio" })).toBe("CBR do subleito: sem ensaio");
    expect(textoCbr({ estado: "falhou" })).toBe("CBR do subleito: não foi possível carregar");
  });
});

describe("textoAlternativoPerfil", () => {
  it("plural e singular", () => {
    expect(textoAlternativoPerfil({ codigo: "SP-01", nCamadas: 5, profundidadeM: 8 })).toBe(
      "Perfil do furo SP-01: 5 camadas até 8,00 m"
    );
    expect(textoAlternativoPerfil({ codigo: "SP-02", nCamadas: 1, profundidadeM: 1.5 })).toBe(
      "Perfil do furo SP-02: 1 camada até 1,50 m"
    );
    expect(textoAlternativoPerfil({ codigo: "SP-03", nCamadas: 0, profundidadeM: 2 })).toBe(
      "Perfil do furo SP-03: sem camadas até 2,00 m"
    );
  });
});

describe("dataDoFuro", () => {
  it("data_fim, depois data_inicio, depois data_documento", () => {
    expect(dataDoFuro({ data_fim: "2026-01-02", data_inicio: "2026-01-01", data_documento: "2025-12-01" })).toBe("2026-01-02");
    expect(dataDoFuro({ data_fim: null, data_inicio: "2026-01-01", data_documento: "2025-12-01" })).toBe("2026-01-01");
    expect(dataDoFuro({ data_fim: null, data_inicio: null, data_documento: "2025-12-01" })).toBe("2025-12-01");
    expect(dataDoFuro({ data_fim: null, data_inicio: null, data_documento: null })).toBeNull();
  });
});

describe("resumoNa", () => {
  it("com profundidade do perfil devolve o valor", () => {
    expect(resumoNa(12.3, [{ tipo: "24h", nao_encontrado: false }])).toEqual({ profM: 12.3, naoEncontrado: false });
  });
  it("sem profundidade e com leitura inicial/24h = não encontrado", () => {
    expect(resumoNa(null, [{ tipo: "inicial", nao_encontrado: true }])).toEqual({ profM: null, naoEncontrado: true });
  });
  it("sem leitura (ou só 'outro') = null", () => {
    expect(resumoNa(null, [])).toBeNull();
    expect(resumoNa(null, [{ tipo: "outro", nao_encontrado: false }])).toBeNull();
  });
});
