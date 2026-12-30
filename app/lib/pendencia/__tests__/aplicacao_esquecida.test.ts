import { describe, expect, it } from "vitest";
import type { AplicacaoAberta } from "@/lib/descarga/schema";
import { computeAplicacoesEsquecidas } from "../aplicacao_esquecida";

// DECISÃO-223 fatia 4: o gestor vê, no dia seguinte, as aplicações abertas há mais de 12 horas. Só aviso: nada fecha sozinho.
const AP: AplicacaoAberta = {
  id: "ap-1", trechoId: "t-1", trecho: "BR-000 km 10+000", motivo: "manutencao_corretiva", espessuraMm: 50, quantidadeT: 28.5,
  data: "2026-12-15", abertaEm: "2026-12-15T06:00:00-03:00", criadoPor: "u1",
};

describe("computeAplicacoesEsquecidas", () => {
  it("aplicação aberta ontem às 06:00 e ainda aberta às 00:30 de hoje vira pendência do gestor", () => {
    const r = computeAplicacoesEsquecidas([AP], new Date("2026-12-16T00:30:00-03:00"));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      id: "ap-1",
      origem_tipo: "aplicacao",
      titulo: "BR-000 km 10+000",
      status_origem: "aberta",
      badge_status: "atencao",
      criado_em: "2026-12-15T06:00:00-03:00",
      href: "/descarga",
    });
    expect(r[0].motivo).toContain("Aberta há 18 horas");
    expect(r[0].motivo).toContain("28,500 t");
    expect(r[0].motivo).toMatch(/área/);
  });

  it("no mesmo dia da abertura o gestor ainda não vê (mesmo com mais de 12 h)", () => {
    expect(computeAplicacoesEsquecidas([AP], new Date("2026-12-15T19:00:00-03:00"))).toEqual([]);
  });

  it("virou o dia mas ainda não passaram 12 h: não vê; passou das 12 h: vê", () => {
    const tarde = { ...AP, abertaEm: "2026-12-15T23:00:00-03:00" };
    expect(computeAplicacoesEsquecidas([tarde], new Date("2026-12-16T05:00:00-03:00"))).toEqual([]);
    expect(computeAplicacoesEsquecidas([tarde], new Date("2026-12-16T11:00:01-03:00"))).toHaveLength(1);
  });

  it("sem o momento da abertura não há como avisar (nunca inventa)", () => {
    expect(computeAplicacoesEsquecidas([{ ...AP, abertaEm: undefined }], new Date("2026-12-20T10:00:00-03:00"))).toEqual([]);
  });

  it("mantém a ordem em que as aplicações chegam", () => {
    const b = { ...AP, id: "ap-2", abertaEm: "2026-12-14T06:00:00-03:00", data: "2026-12-14" };
    const r = computeAplicacoesEsquecidas([AP, b], new Date("2026-12-16T10:00:00-03:00"));
    expect(r.map((x) => x.id)).toEqual(["ap-1", "ap-2"]);
  });
});
