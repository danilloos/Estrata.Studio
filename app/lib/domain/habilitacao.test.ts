import { describe, it, expect } from "vitest";
import { situacaoHabilitacao, SITUACAO_HABILITACAO_LABEL } from "./habilitacao";

const HOJE = "2026-12-01";
const base = { ativa: true, excluido_em: null, data_inicio: "2026-11-01", data_fim: null as string | null };

describe("situacaoHabilitacao (espelha a vigência de empreiteiras_habilitadas, migration 0133)", () => {
  it("vigente: início já passou e sem fim", () => {
    expect(situacaoHabilitacao(base, HOJE)).toBe("vigente");
  });
  it("sem datas = aberta = vigente", () => {
    expect(situacaoHabilitacao({ ...base, data_inicio: null }, HOJE)).toBe("vigente");
  });
  it("início e fim valem no próprio dia (fim = hoje ainda é vigente)", () => {
    expect(situacaoHabilitacao({ ...base, data_inicio: HOJE }, HOJE)).toBe("vigente");
    expect(situacaoHabilitacao({ ...base, data_fim: HOJE }, HOJE)).toBe("vigente");
  });
  it("futura: início depois de hoje", () => {
    expect(situacaoHabilitacao({ ...base, data_inicio: "2026-12-02" }, HOJE)).toBe("futura");
  });
  it("vencida: fim antes de hoje", () => {
    expect(situacaoHabilitacao({ ...base, data_fim: "2026-11-30" }, HOJE)).toBe("vencida");
  });
  it("inativa (ativa=false) ou excluída não vale, mesmo com datas boas", () => {
    expect(situacaoHabilitacao({ ...base, ativa: false }, HOJE)).toBe("encerrada");
    expect(situacaoHabilitacao({ ...base, excluido_em: "2026-11-02T00:00:00Z" }, HOJE)).toBe("encerrada");
  });
  it("todo valor tem rótulo", () => {
    for (const s of ["vigente", "vencida", "futura", "encerrada"] as const) expect(SITUACAO_HABILITACAO_LABEL[s]).toBeTruthy();
  });
});
