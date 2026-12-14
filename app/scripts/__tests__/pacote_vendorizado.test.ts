import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Toda peça que o aplicativo instala vem do registro do npm ou de um arquivo
 * guardado neste repositório. O `xlsx` (SheetJS) fica em `app/vendor/`: assim a
 * instalação não depende do site do fabricante estar no ar.
 */
const RAIZ = join(__dirname, "..", "..");

const pacote = JSON.parse(readFileSync(join(RAIZ, "package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
const lock = JSON.parse(readFileSync(join(RAIZ, "package-lock.json"), "utf8")) as {
  packages: Record<string, { resolved?: string; integrity?: string }>;
};

describe("pacote guardado no repositório (xlsx)", () => {
  const alvo = pacote.dependencies?.xlsx ?? "";
  const arquivo = join(RAIZ, alvo.replace(/^file:/, ""));

  it("a dependência xlsx aponta para um .tgz em vendor/", () => {
    expect(alvo).toMatch(/^file:vendor\/.+\.tgz$/);
  });

  it("o arquivo existe", () => {
    expect(existsSync(arquivo)).toBe(true);
  });

  it("o sha512 do arquivo é igual ao integrity do lock", () => {
    const entrada = lock.packages["node_modules/xlsx"];
    expect(entrada?.resolved).toBe(alvo);
    const soma = "sha512-" + createHash("sha512").update(readFileSync(arquivo)).digest("base64");
    expect(soma).toBe(entrada?.integrity);
  });

  it("nenhuma dependência aponta para http(s) ou git", () => {
    const todas = { ...pacote.dependencies, ...pacote.devDependencies };
    const fora = Object.entries(todas).filter(([, v]) => /^(https?:|git(\+|:)|github:|ssh:)/.test(v));
    expect(fora).toEqual([]);
  });
});
