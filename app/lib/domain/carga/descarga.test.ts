import { describe, it, expect } from "vitest";
import { areaDaAplicacao, codigoDaLeitura, dataHoraDaDescarga, horaDescargaNoFuturo, linhasEstampaDescarga, situacaoTemperatura } from "./descarga";

describe("codigoDaLeitura (QR do ticket ou digitado, L6/L11)", () => {
  it("lê o código do link do QR com o km no texto", () => {
    expect(codigoDaLeitura("https://app-exemplo.onrender.com/c/K7M2-Q9T6?destino=BR-116-km-412.300")).toEqual({ ok: true, codigo: "K7M2-Q9T6" });
  });
  it("aceita o código digitado (minúsculas, sem hífen, espaços)", () => {
    expect(codigoDaLeitura(" k7m2 q9t6 ")).toEqual({ ok: true, codigo: "K7M2-Q9T6" });
  });
  it("link com código percent-encoded ou com barra final", () => {
    expect(codigoDaLeitura("https://x/c/K7M2%2DQ9T6/")).toEqual({ ok: true, codigo: "K7M2-Q9T6" });
  });
  it("conferência Luhn antes de consultar: troca de um sinal é pega", () => {
    expect(codigoDaLeitura("K7M2-Q9T7")).toEqual({ ok: false, motivo: "conferencia" });
  });
  it("QR de outra coisa não vira código", () => {
    expect(codigoDaLeitura("https://example.com/qualquer")).toMatchObject({ ok: false });
    expect(codigoDaLeitura("")).toMatchObject({ ok: false, motivo: "tamanho" });
  });
});

describe("linhasEstampaDescarga (foto da descarga com estampa, DECISÃO-90)", () => {
  it("data/hora de Brasília, placa, código, usina e traço, peso, local da descarga, temperatura e GPS", () => {
    const l = linhasEstampaDescarga({
      capturadaEm: new Date("2026-12-01T15:04:00Z"),
      placa: "ABC1D23",
      codigo: "K7M2-Q9T6",
      usina: "Usina X",
      traco: "DOS-1",
      pesoT: 18.5,
      descarga: { rodovia: "BR-116", km: 410.05, faixa: "Faixa A" },
      temperaturaC: 152,
      localizacao: { lat: -12.00045, lng: -38 },
    });
    expect(l[0]).toBe("01/12/2026 12:04 (Brasília)");
    expect(l[1]).toMatch(/^Placa ABC.?1D23$/);
    expect(l).toContain("Carga K7M2-Q9T6");
    expect(l).toContain("Usina X · Traço DOS-1");
    expect(l.some((x) => x.startsWith("Descarga BR-116 km 410"))).toBe(true);
    expect(l).toContain("Chegada 152,0 °C");
    expect(l[l.length - 1]).toBe("Local -12.000450, -38.000000");
  });
  it("sem GPS e sem temperatura", () => {
    const l = linhasEstampaDescarga({
      capturadaEm: new Date("2026-12-01T15:04:00Z"),
      placa: "ABC1D23", codigo: "K7M2-Q9T6", usina: "U", traco: "T", pesoT: null,
      descarga: { rodovia: "BR-116", km: null, faixa: "Faixa A" }, temperaturaC: null, localizacao: null,
    });
    expect(l).toContain("Chegada —");
    expect(l[l.length - 1]).toBe("Sem localização");
  });
});

describe("areaDaAplicacao (6b: área ou comprimento × largura)", () => {
  it("área direta vale; senão comprimento × largura (3 casas)", () => {
    expect(areaDaAplicacao({ area: 120, comprimento: null, largura: null })).toBe(120);
    expect(areaDaAplicacao({ area: null, comprimento: 100, largura: 3.5 })).toBe(350);
    expect(areaDaAplicacao({ area: null, comprimento: 10.1234, largura: 3 })).toBe(30.37);
  });
  it("sem dado ou com zero = nulo", () => {
    expect(areaDaAplicacao({ area: null, comprimento: 100, largura: null })).toBeNull();
    expect(areaDaAplicacao({ area: 0, comprimento: null, largura: null })).toBeNull();
  });
});

describe("dataHoraDaDescarga (6c: data e hora do mesmo instante)", () => {
  // 00:02 de 02/12 em Brasília.
  const AGORA = new Date("2026-12-02T03:02:00Z");
  it("hora não editada = o próprio instante de gravar", () => {
    expect(dataHoraDaDescarga(null, AGORA)).toBe("2026-12-02T03:02:00.000Z");
  });
  it("hora editada no mesmo dia", () => {
    expect(dataHoraDaDescarga("00:01", AGORA)).toBe("2026-12-02T00:01:00-03:00");
  });
  it("23:58 digitado logo depois da meia-noite é de ONTEM (não vira hora no futuro)", () => {
    expect(dataHoraDaDescarga("23:58", AGORA)).toBe("2026-12-01T23:58:00-03:00");
  });
  it("hora inválida = nulo", () => {
    expect(dataHoraDaDescarga("25:99", AGORA)).toBeNull();
  });
});

describe("horaDescargaNoFuturo (pede confirmação; tolerância de 5 min no relógio)", () => {
  // 13:00 de 02/12 em Brasília.
  const AGORA = new Date("2026-12-02T16:00:00Z");
  it("hora digitada à frente do relógio devolve o instante digitado (hoje)", () => {
    expect(horaDescargaNoFuturo("14:30", AGORA)).toBe("2026-12-02T14:30:00-03:00");
  });
  it("até 5 min à frente não pede confirmação; passou disso, pede", () => {
    expect(horaDescargaNoFuturo("13:05", AGORA)).toBeNull();
    expect(horaDescargaNoFuturo("13:06", AGORA)).toBe("2026-12-02T13:06:00-03:00");
  });
  it("hora passada, hora não editada e hora inválida não pedem confirmação", () => {
    expect(horaDescargaNoFuturo("12:00", AGORA)).toBeNull();
    expect(horaDescargaNoFuturo(null, AGORA)).toBeNull();
    expect(horaDescargaNoFuturo("25:99", AGORA)).toBeNull();
  });
  it("23:58 digitado às 00:02 é de ontem (virada da meia-noite): não pede confirmação", () => {
    expect(horaDescargaNoFuturo("23:58", new Date("2026-12-02T03:02:00Z"))).toBeNull();
  });
});

describe("situacaoTemperatura (faixa da chegada: mínima de compactação até o teto da saída)", () => {
  const faixa = { min: 145, max: 165 };
  it("dentro, abaixo e acima; limites inclusive", () => {
    expect(situacaoTemperatura(145, faixa)).toBe("dentro");
    expect(situacaoTemperatura(165, faixa)).toBe("dentro");
    expect(situacaoTemperatura(144.9, faixa)).toBe("abaixo");
    expect(situacaoTemperatura(166, faixa)).toBe("acima");
  });
  it("sem faixa conhecida (offline) ou sem leitura", () => {
    expect(situacaoTemperatura(150, null)).toBe("desconhecida");
    expect(situacaoTemperatura(null, faixa)).toBe("desconhecida");
  });
});
