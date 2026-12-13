import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { ANGULOS_FOTO, ANGULO_LABEL, FOTO_MAX_BYTES, angulosFaltando, resumoFotos } from "../status";
import { baseSql, literaisDaRestricao } from "@/lib/__tests__/base_sql";

const SQL = baseSql();

describe("ângulos TypeScript × banco (CHECK de caminhao_foto.angulo)", () => {
  it("ANGULOS_FOTO = lista do CHECK caminhao_foto_angulo", () => {
    expect([...ANGULOS_FOTO]).toEqual(literaisDaRestricao("caminhao_foto_angulo"));
  });
  it("caminhao_completo no banco conta os mesmos 3 ângulos", () => {
    const m = /f\.angulo in \(([^)]*)\)/.exec(SQL);
    const noBanco = [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
    expect([...ANGULOS_FOTO]).toEqual(noBanco);
  });
  it("todo ângulo tem rótulo", () => {
    for (const a of ANGULOS_FOTO) expect(ANGULO_LABEL[a]).toBeTruthy();
  });
});

describe("limite da foto × corpo da Server Action", () => {
  it("FOTO_MAX_BYTES fica abaixo de serverActions.bodySizeLimit com folga de pelo menos 1 MB", () => {
    const cfg = readFileSync(join(__dirname, "../../../next.config.mjs"), "utf8");
    const m = /bodySizeLimit:\s*"(\d+)mb"/i.exec(cfg);
    expect(m).not.toBeNull();
    const corpo = Number(m![1]) * 1024 * 1024;
    expect(corpo - FOTO_MAX_BYTES).toBeGreaterThanOrEqual(1024 * 1024);
  });
});

describe("limites", () => {
  it("foto com o mesmo limite das fotos de campo (8 MB)", () => {
    expect(FOTO_MAX_BYTES).toBe(8 * 1024 * 1024);
  });
});

describe("angulosFaltando / resumoFotos", () => {
  it("sem fotos faltam os 3", () => {
    expect(angulosFaltando([])).toEqual(["frontal", "traseira", "lateral"]);
    expect(resumoFotos([])).toEqual({ completo: false, faltam: 3, texto: "faltam 3 fotos" });
  });
  it("com 2 fotos falta 1 (singular)", () => {
    expect(angulosFaltando(["frontal", "lateral"])).toEqual(["traseira"]);
    expect(resumoFotos(["frontal", "lateral"]).texto).toBe("falta 1 foto");
  });
  it("com as 3 está completo; repetido e desconhecido não contam", () => {
    expect(resumoFotos(["lateral", "frontal", "traseira"])).toEqual({ completo: true, faltam: 0, texto: "completo" });
    expect(resumoFotos(["frontal", "frontal", "topo"]).faltam).toBe(2);
  });
});
