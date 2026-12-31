import { describe, expect, it } from "vitest";
import { codigoDoQr, novoTestemunho, type FormTestemunho } from "../testemunho";
import { etiquetaDeTeste, etiquetaDoTestemunho, falhaDaImpressora, lerImpressora } from "../etiqueta";
import { codigoProvisorio } from "../registro";

const ID = "00000000-0000-4000-8000-000000000001";
const novo = (f: Partial<FormTestemunho> = {}): FormTestemunho => ({
  ...novoTestemunho(ID, { id: "00000000-0000-4000-8000-000000000005", rodovias: ["BR-000/BA"] }, new Date("2026-12-30T12:00:00.000Z")),
  km: "12+300",
  pavSentido: "crescente",
  pavFaixa: "faixa_1",
  extraidoEm: "2026-12-31T01:30:00.000Z",
  etiqueta: "mao",
  ...f,
});
const valor = (e: ReturnType<typeof etiquetaDoTestemunho>, rotulo: string) => [...e.campos, ...e.pe].find((c) => c.rotulo === rotulo)?.valor;

describe("etiqueta do testemunho", () => {
  it("sem sinal: código do celular no título e no QR, e linha para o do sistema", () => {
    const e = etiquetaDoTestemunho(novo(), null, "Concessão Teste");
    expect(e.codigo).toBe(codigoProvisorio("testemunho", ID));
    expect(e.qr).toBe(e.codigo);
    expect(e.concessionaria).toBe("Concessão Teste");
    expect(valor(e, "Rodovia")).toBe("BR-000/BA");
    expect(valor(e, "Km")).toBe("12+300");
    expect(valor(e, "Sentido")).toBe("Crescente");
    expect(valor(e, "Faixa")).toBe("Faixa 1");
    // Dia de Brasília, não o de Greenwich.
    expect(valor(e, "Data")).toBe("30/12/2026");
    expect(e.pe.at(-1)).toMatchObject({ rotulo: "Cód. do sistema", valor: null });
  });

  it("segunda via depois do envio: código definitivo, com o do celular embaixo", () => {
    const e = etiquetaDoTestemunho(novo(), "CPA-0007", "Concessão Teste");
    expect([e.codigo, e.qr]).toEqual(["CPA-0007", "CPA-0007"]);
    expect(e.pe.at(-1)).toMatchObject({ rotulo: "Cód. do aparelho", valor: codigoProvisorio("testemunho", ID) });
  });

  it("o que falta preencher sai como linha para escrever à mão", () => {
    const e = etiquetaDoTestemunho(novo({ km: "", pavSentido: "", pavFaixa: "", extraidoEm: "" }), null, "Concessão Teste");
    for (const r of ["Km", "Sentido", "Faixa", "Data"]) expect(valor(e, r), r).toBeNull();
  });

  it("a etiqueta de teste não passa por etiqueta de peça na leitura do QR", () => {
    expect(codigoDoQr(etiquetaDeTeste("Concessão Teste").qr)).toBeNull();
  });
});

describe("impressora", () => {
  it("cada falha conhecida diz o que fazer; a desconhecida tem frase própria", () => {
    expect(falhaDaImpressora({ code: "SEM_PAPEL" })).toContain("bobina");
    expect(falhaDaImpressora({ code: "DESLIGADO" })).toContain("Bluetooth");
    expect(falhaDaImpressora(new Error("x"))).toContain("A impressão falhou");
  });

  it("lê a escolhida e ignora valor estragado", () => {
    expect(lerImpressora('{"nome":"MobilePrinter","endereco":"00:11:22:33:44:55"}')).toEqual({ nome: "MobilePrinter", endereco: "00:11:22:33:44:55" });
    for (const v of [null, "", "{", "null", "[]", '{"nome":"x"}']) expect(lerImpressora(v), String(v)).toBeNull();
  });
});
