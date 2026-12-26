import { describe, it, expect } from "vitest";
import {
  DIAS_SEM_USO,
  MAX_RESERVA_POR_VEZ,
  MOTIVO_ANULACAO_MAX,
  agruparLotes,
  inicioSemUso,
  situacaoDaReserva,
  valorQr,
  type ReservaLinha,
} from "../reserva";

const linha = (n: number, extra: Partial<ReservaLinha> = {}): ReservaLinha => ({
  id: `r${n}`,
  numero: n,
  codigo: `CP-${String(n).padStart(4, "0")}`,
  lote_id: "L1",
  reservado_em: "2026-12-01T12:00:00.000Z",
  sondagem_id: null,
  anulado_em: null,
  ...extra,
});

describe("limites da reserva (decisão do dono)", () => {
  it("50 por vez, 30 dias sem uso, motivo até 500 caracteres", () => {
    expect(MAX_RESERVA_POR_VEZ).toBe(50);
    expect(DIAS_SEM_USO).toBe(30);
    expect(MOTIVO_ANULACAO_MAX).toBe(500);
  });
});

describe("valorQr", () => {
  it("codifica só o código, nunca dado pessoal ou da obra", () => {
    expect(valorQr("CPA-0001")).toBe("CPA-0001");
    expect(valorQr("  CPA-0001 ")).toBe("CPA-0001");
    expect(valorQr("CP-0001")).toBe("CP-0001");
  });
});

describe("inicioSemUso", () => {
  it("é o instante de 30 dias antes de agora, em ISO", () => {
    expect(inicioSemUso(new Date("2026-12-31T12:00:00.000Z"))).toBe("2026-12-01T12:00:00.000Z");
  });
  it("aceita outro prazo", () => {
    expect(inicioSemUso(new Date("2026-12-31T12:00:00.000Z"), 10)).toBe("2026-12-21T12:00:00.000Z");
  });
});

describe("situacaoDaReserva", () => {
  it("livre, usada e anulada", () => {
    expect(situacaoDaReserva(linha(1))).toBe("livre");
    expect(situacaoDaReserva(linha(2, { sondagem_id: "s1" }))).toBe("usada");
    expect(situacaoDaReserva(linha(3, { anulado_em: "2026-12-02T00:00:00Z" }))).toBe("anulada");
  });
});

describe("agruparLotes", () => {
  it("junta por lote, do mais novo para o mais antigo, com faixa de códigos e contagens", () => {
    const lotes = agruparLotes([
      linha(1),
      linha(2, { sondagem_id: "s1" }),
      linha(3, { anulado_em: "2026-12-05T00:00:00Z" }),
      linha(4, { lote_id: "L2", reservado_em: "2026-12-10T12:00:00.000Z" }),
      linha(5, { lote_id: "L2", reservado_em: "2026-12-10T12:00:00.000Z" }),
    ]);
    expect(lotes.map((l) => l.loteId)).toEqual(["L2", "L1"]);
    expect(lotes[0]).toMatchObject({ de: "CP-0004", ate: "CP-0005", total: 2, livres: 2, usados: 0, anulados: 0 });
    expect(lotes[1]).toMatchObject({ de: "CP-0001", ate: "CP-0003", total: 3, livres: 1, usados: 1, anulados: 1 });
  });
  it("mistura de reserva antiga (CP-) e nova (CPA-): a ordem segue o instante e o número, não o texto do código", () => {
    const mesmoInstante = "2026-12-10T12:00:00.000Z";
    const lotes = agruparLotes([
      linha(8, { lote_id: "LA", reservado_em: "2026-12-01T12:00:00.000Z" }),
      linha(9, { lote_id: "LA", reservado_em: "2026-12-01T12:00:00.000Z" }),
      linha(10, { lote_id: "LB", reservado_em: mesmoInstante, codigo: "CPA-0010" }),
      linha(11, { lote_id: "LB", reservado_em: mesmoInstante, codigo: "CPA-0011" }),
      linha(12, { lote_id: "LC", reservado_em: mesmoInstante, codigo: "CPA-0012" }),
    ]);
    expect(lotes.map((l) => l.loteId)).toEqual(["LC", "LB", "LA"]);
    expect(lotes[1]).toMatchObject({ de: "CPA-0010", ate: "CPA-0011", total: 2 });
    expect(lotes[2]).toMatchObject({ de: "CP-0008", ate: "CP-0009", total: 2 });
  });
  it("lista vazia dá lista vazia", () => {
    expect(agruparLotes([])).toEqual([]);
  });
});
