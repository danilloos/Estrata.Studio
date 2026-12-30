import { describe, expect, it } from "vitest";
import { CAMPO_PROIBIDO, soCamposPermitidos } from "../campos";
import { CAMPOS_DESCARGA, CAMPOS_DOSAGEM, CAMPOS_NC } from "../formularios";

describe("soCamposPermitidos", () => {
  it("mantém só os campos da lista", () => {
    expect(soCamposPermitidos({ titulo: "a", extra: "b" }, ["titulo"])).toEqual({ titulo: "a" });
  });

  it("nunca deixa passar foto, arquivo, senha ou localização, mesmo se estiverem na lista", () => {
    const sujo = {
      titulo: "a",
      foto_termometro: "x",
      arquivo: "x",
      senha: "123",
      password: "123",
      gps: { lat: 1, lng: 2 },
      latitude: 1,
      lng: 2,
      localizacao: "x",
    };
    expect(soCamposPermitidos(sujo, Object.keys(sujo))).toEqual({ titulo: "a" });
  });

  it("descarta File e Blob em qualquer nível", () => {
    const arq = new File(["x"], "a.jpg", { type: "image/jpeg" });
    const r = soCamposPermitidos({ a: arq, b: new Blob(["x"]), c: { d: arq, e: "ok" }, f: [arq, "ok"] }, ["a", "b", "c", "f"]);
    expect(JSON.stringify(r)).not.toContain("a.jpg");
    expect(r.a).toBeUndefined();
    expect(r.b).toBeUndefined();
    expect(r.c).toEqual({ e: "ok" });
    expect(r.f).toEqual(["ok"]);
  });

  it("filtra chaves proibidas dentro de objetos e listas", () => {
    expect(soCamposPermitidos({ linhas: [{ foto: "x", valor: 1 }] }, ["linhas"])).toEqual({ linhas: [{ valor: 1 }] });
  });
});

describe("listas de campos dos três formulários", () => {
  it.each([
    ["dosagem", CAMPOS_DOSAGEM],
    ["nc", CAMPOS_NC],
    ["descarga", CAMPOS_DESCARGA],
  ])("%s: nenhum campo da lista é foto, arquivo, senha ou localização", (_n, campos) => {
    expect(campos.length).toBeGreaterThan(0);
    for (const c of campos) expect(CAMPO_PROIBIDO.test(c), c).toBe(false);
  });
});
