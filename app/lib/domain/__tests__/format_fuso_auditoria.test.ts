import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { FUSO_PADRAO, formatTimestamp } from "../format";

describe("formatTimestamp com fuso (auditoria em horário de Brasília)", () => {
  it("23:30 do dia 10 em Brasília (02:30 UTC do dia 11) fica no dia 10", () => {
    const s = formatTimestamp("2026-12-11T02:30:00Z", FUSO_PADRAO)!;
    expect(s).toMatch(/10\/12\/2026.*23:30/);
  });

  it("00:30 do dia 11 em Brasília (03:30 UTC) fica no dia 11", () => {
    const s = formatTimestamp("2026-12-11T03:30:00Z", FUSO_PADRAO)!;
    expect(s).toMatch(/11\/12\/2026.*00:30/);
  });

  it("sem fuso, o comportamento anterior (fuso do ambiente) não muda", () => {
    expect(formatTimestamp(null)).toBeNull();
    expect(formatTimestamp("lixo")).toBe("lixo");
  });
});

describe("tela de auditoria", () => {
  const raiz = path.join(process.cwd());
  it("todas as datas da tela usam o fuso de Brasília", () => {
    const pagina = fs.readFileSync(path.join(raiz, "app/(admin)/admin/auditoria/page.tsx"), "utf8");
    const trilha = fs.readFileSync(path.join(raiz, "components/platform/TrilhaAssuncoes.tsx"), "utf8");
    for (const fonte of [pagina, trilha]) {
      const chamadas = fonte.match(/formatTimestamp\([^)]*\)/g) ?? [];
      expect(chamadas.length).toBeGreaterThan(0);
      for (const c of chamadas) expect(c, c).toContain("FUSO_PADRAO");
    }
  });
});
