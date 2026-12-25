import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CAMPO_OP_SCHEMA } from "@/lib/campo/protocolo";
import { isPermanentErrorCode } from "@/lib/offline/envelope";
import { VERSAO } from "../versao";

const lerJson = (p: string) => JSON.parse(readFileSync(path.resolve(__dirname, p), "utf8"));

describe("contrato com o site", () => {
  it("valida um exemplo de janela_concluir", () => {
    const r = CAMPO_OP_SCHEMA.safeParse({
      kind: "janela_concluir",
      id: "00000000-0000-0000-0000-000000000001",
      sondagemId: "00000000-0000-0000-0000-000000000002",
      clientUpdatedAt: "2026-12-25T10:00:00.000Z",
    });
    expect(r.success).toBe(true);
  });

  it("recusa operação sem id de registro", () => {
    expect(CAMPO_OP_SCHEMA.safeParse({ kind: "janela_concluir", id: "00000000-0000-0000-0000-000000000001" }).success).toBe(false);
  });

  it("usa o envelope de resposta do site", () => {
    expect(isPermanentErrorCode("validation")).toBe(true);
    expect(isPermanentErrorCode("server_error")).toBe(false);
  });
});

describe("versões", () => {
  it("o zod de movel/package.json é o mesmo de app/package.json", () => {
    const movel = lerJson("../../package.json").dependencies.zod;
    const app = lerJson("../../../app/package.json").dependencies.zod;
    expect(movel).toBe(app);
  });

  it("a versão da tela é a do package.json e a do app.json", () => {
    expect(lerJson("../../package.json").version).toBe(VERSAO);
    expect(lerJson("../../app.json").expo.version).toBe(VERSAO);
  });
});
