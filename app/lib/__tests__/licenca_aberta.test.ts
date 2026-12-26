import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Código aberto (Apache-2.0): a licença, os créditos e a nota de marca ficam na RAIZ do repositório
 * (o guarda `marca_fabricante.test.ts` proíbe a razão social dentro de `app/`).
 * Cada família de fonte distribuída leva o texto da OFL ao lado do arquivo.
 */
const APP = join(__dirname, "..", "..");
const RAIZ = join(APP, "..");
const ler = (p: string) => readFileSync(p, "utf8");

describe("licença de código aberto", () => {
  it("LICENSE é o texto da Apache-2.0, sem a reserva de direitos antiga", () => {
    const t = ler(join(RAIZ, "LICENSE"));
    expect(t).toContain("Apache License");
    expect(t).toContain("Version 2.0");
    expect(t).not.toContain("Todos os direitos reservados");
  });

  it("NOTICE existe e nomeia a titular e o produto", () => {
    const arq = join(RAIZ, "NOTICE");
    expect(existsSync(arq)).toBe(true);
    const t = ler(arq);
    expect(t).toContain("Estrata.Studio");
    expect(t).toContain("VDC Engenharia e Planejamento Ltda");
  });

  it("MARCA.md existe", () => {
    expect(existsSync(join(RAIZ, "MARCA.md"))).toBe(true);
  });

  it("app/package.json declara licença e autor e continua privado", () => {
    const pkg = JSON.parse(ler(join(APP, "package.json")));
    expect(pkg.license).toBe("Apache-2.0");
    expect(typeof pkg.author).toBe("string");
    expect(pkg.author.length).toBeGreaterThan(0);
    expect(pkg.private).toBe(true);
  });

  it.each([
    ["public/fonts", "Overpass"],
    ["scripts/assets", "SpaceGrotesk"],
  ])("%s tem o texto da OFL para %s", (pasta, familia) => {
    const dir = join(APP, pasta);
    expect(readdirSync(dir).some((n) => n.startsWith(familia) && /\.(woff2|ttf)$/.test(n))).toBe(true);
    const arq = join(dir, `OFL-${familia}.txt`);
    expect(existsSync(arq)).toBe(true);
    expect(ler(arq)).toContain("SIL OPEN FONT LICENSE Version 1.1");
  });

  it("os ícones são desenho próprio: sem biblioteca de terceiros nem licença dela", () => {
    expect(existsSync(join(APP, "components/icons/nav/LICENSE-lucide.md"))).toBe(false);
    expect(ler(join(APP, "..", "NOTICE"))).not.toMatch(/lucide/i);
  });
});
