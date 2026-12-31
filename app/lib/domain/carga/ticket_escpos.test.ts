import { describe, it, expect } from "vitest";
import { montarTicketEscpos, linhasTicketImpresso, COLUNAS_58MM, type TicketImpressao } from "./ticket_escpos";

const BASE: TicketImpressao = {
  codigo: "FFNB-AA39",
  dataHora: "2026-12-02T13:05:00Z",
  placa: "ABC1D23",
  pesoT: 12.5,
  temperaturaC: 158,
  ticketBalanca: "TK-0042",
  lote: "GPS-T25-20261202-01",
  usina: "Usina Feira de Santana",
  traco: "DOS-2026-007",
  cliente: "Concessão Exemplo",
  obra: "Z07 · TH25 · Duplicação km 370",
  rodovia: "BR-116",
  km: 370.25,
  sentido: "Norte",
  faixa: "Faixa A",
  url: "https://app.exemplo.com.br/c/FFNB-AA39?destino=BR-116-km-370.250",
};

const ascii = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join("");
const indice = (b: Uint8Array, s: string) => ascii(b).indexOf(s);

describe("ticket impresso ESC/POS 58 mm (T-250 fatia 8, SPECS L5/L40)", () => {
  it("começa inicializando a impressora e termina avançando o papel", () => {
    const b = montarTicketEscpos(BASE);
    expect(Array.from(b.slice(0, 2))).toEqual([0x1b, 0x40]);
    expect(Array.from(b.slice(-3))).toEqual([0x1b, 0x64, 0x05]);
  });

  it("código grande no topo, placa acima do QR e km de destino logo abaixo", () => {
    const b = montarTicketEscpos(BASE);
    const codigo = indice(b, "FFNB-AA39");
    const placa = indice(b, "ABC1D23");
    const qr = indice(b, "\x1d(k");
    const km = indice(b, "KM 370+250");
    expect(codigo).toBeGreaterThan(-1);
    expect(codigo).toBeLessThan(placa);
    expect(placa).toBeLessThan(qr);
    expect(qr).toBeLessThan(km);
  });

  it("cabeçalho com o nome do cliente, não do PaviCycle (DECISÃO-96)", () => {
    const b = ascii(montarTicketEscpos(BASE));
    expect(b).toContain("CONCESSAO EXEMPLO");
    expect(b).toContain("TICKET DE CARGA");
    expect(b).not.toContain("PAVICYCLE");
    expect(indice(montarTicketEscpos(BASE), "CONCESSAO EXEMPLO")).toBeLessThan(indice(montarTicketEscpos(BASE), "FFNB-AA39"));
  });

  it("não imprime o nome do motorista, só a linha de assinatura (DECISÃO-96)", () => {
    const linhas = linhasTicketImpresso(BASE);
    expect(linhas.some((l) => /^Motorista\b/.test(l))).toBe(true);
    expect(linhas.some((l) => /motorista:/i.test(l))).toBe(false);
  });

  it("o QR carrega exatamente o link do ticket digital (L6)", () => {
    const b = ascii(montarTicketEscpos(BASE));
    expect(b).toContain(`1P0${BASE.url}`);
  });

  it("1 via com linhas de assinatura do fiscal, do motorista e do apontador (L40)", () => {
    const linhas = linhasTicketImpresso(BASE).join("\n");
    expect(linhas).toMatch(/Fiscal da usina/);
    expect(linhas).toMatch(/Motorista/);
    expect(linhas).toMatch(/Apontador/);
    expect(linhas.match(/_{10,}/g)?.length).toBe(3);
  });

  it("só ASCII (sem acento) e nenhuma linha passa de 32 colunas", () => {
    const b = montarTicketEscpos(BASE);
    expect(Array.from(b).every((c) => c < 0x80)).toBe(true);
    for (const l of linhasTicketImpresso(BASE)) expect(l.length).toBeLessThanOrEqual(COLUNAS_58MM);
    expect(ascii(b)).toContain("Duplicacao");
  });

  it("data e hora em Brasília; peso, temperatura e balança", () => {
    const linhas = linhasTicketImpresso(BASE).join("\n");
    expect(linhas).toContain("02/12/2026 10:05");
    expect(linhas).toContain("12,500 t");
    expect(linhas).toContain("158 C");
    expect(linhas).toContain("TK-0042");
  });

  it("texto longo quebra em várias linhas sem cortar palavras ao meio", () => {
    const linhas = linhasTicketImpresso({ ...BASE, obra: "Z07 · TH25 · Duplicação da BR-116 entre Feira e Serrinha km 370 a 380" });
    expect(linhas.every((l) => l.length <= COLUNAS_58MM)).toBe(true);
    expect(linhas.join(" ")).toContain("Serrinha");
    const obra = linhas.findIndex((l) => l.startsWith("Obra "));
    expect(linhas[obra + 1]).toMatch(/^ {2}\S/);
  });
});
