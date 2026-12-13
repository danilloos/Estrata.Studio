import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const raiz = join(__dirname, "..", "..", "..");
const compose = readFileSync(join(raiz, "docker-compose.server.yml"), "utf8");
const pacote = readFileSync(join(raiz, "app", "package.json"), "utf8");

describe("docker-compose.server.yml", () => {
  it("publica as portas só em 127.0.0.1", () => {
    const linhas = compose.split(/\r?\n/);
    const portas: string[] = [];
    linhas.forEach((linha, i) => {
      if (!/^\s*ports:\s*$/.test(linha)) return;
      for (let j = i + 1; j < linhas.length; j++) {
        const item = linhas[j].match(/^\s*-\s*(.+?)\s*$/);
        if (!item) break;
        portas.push(item[1]);
      }
    });
    expect(portas.length).toBeGreaterThanOrEqual(2);
    for (const p of portas) expect(p).toMatch(/^"127\.0\.0\.1:\d+:\d+"$/);
  });

  it("não roda como root", () => {
    expect(compose).not.toMatch(/^\s*user:\s*root\s*$/m);
    expect(compose).toMatch(/^\s*user:\s*"1000:1000"\s*$/m);
  });

  it("usa a mesma imagem PostGIS dos scripts db:* do package.json", () => {
    const dosScripts = pacote.match(/(postgis\/postgis:[^\s"\\]+)/)?.[1];
    expect(dosScripts).toBeTruthy();
    expect(compose).toContain(`image: ${dosScripts}`);
  });

  it("guarda os dados do PostGIS fora do contêiner (pasta da árvore ./dados/pg)", () => {
    expect(compose).toMatch(/^\s*-\s*\.\/dados\/pg:\/var\/lib\/postgresql\/data\s*$/m);
  });
});
