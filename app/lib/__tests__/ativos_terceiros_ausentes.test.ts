/**
 * T-283: ativos visuais de outra empresa (logo, folhas, fonte corporativa)
 * não podem voltar ao repositório nem ser referenciados pelo código.
 *
 * Os nomes ficam só como resumos SHA-256 (ver `_guarda_termos.ts`), para este teste
 * não publicar o que proíbe. Nome de arquivo: resumo do nome inteiro, em minúsculas.
 * Referência no código: resumo das palavras do nome (sem acento, minúsculas).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, it, expect } from "vitest";
import { acharTermos, palavrasDe, sha256, type Termo } from "./_guarda_termos";

const APP = join(__dirname, "../..");

// Nomes de arquivo proibidos em `public/` (SHA-256 do nome em minúsculas).
const ARQUIVOS_PROIBIDOS = [
  "0fc179f5d4d465b02dac3701b73e412151155e21cab17251e941ba5208a482bb",
  "4ffbac5acedafd05798e296fd4fb5df150b5d5cb5b44b5d0f6042bfdcdeeaf82",
  "226fbb7a388418a2ce34aec84d3aad008e0b8bce6f179c1293ed19c3e8cbba9a",
  "e989abbe827d90ad5fb4ecf79d6c502c8b0ecbaed05010e3da1adf67668588e9",
];

// Nomes que não podem aparecer em src/href/url do código (por palavra).
const NOMES_PROIBIDOS: readonly Termo[] = [
  [1602008589, 2, "772c6298973effa08d1db7f16069c7e8f9a702bc36aed3881c5f3355caae0e80"],
  [2514790597, 2, "95df68b9a4cc184ca6a42bc892e9944f7ccf0dc82a91d9e339aade5c6cee8500"],
  [2514790597, 2, "855f8f792000f49989d71b64803026784b9d5ca46a442a7d442e07a042a5e8a3"],
  [2915338266, 1, "7c174ca0bb3fc5ab77b6c0b9191dc35193fd52fa85886a342d92453410cf00d6"],
];

function listar(dir: string, acc: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    if (nome === "node_modules" || nome === ".next" || nome === "__tests__") continue;
    const p = join(dir, nome);
    if (statSync(p).isDirectory()) listar(p, acc);
    else if (/\.(tsx?|css|mjs)$/.test(nome)) acc.push(p);
  }
  return acc;
}

function nomesDeArquivo(dir: string, acc: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    const p = join(dir, nome);
    if (statSync(p).isDirectory()) nomesDeArquivo(p, acc);
    else acc.push(nome);
  }
  return acc;
}

describe("ativos de terceiros ausentes", () => {
  it("nenhum arquivo de public/ tem nome de ativo de terceiros", () => {
    const achados = nomesDeArquivo(join(APP, "public")).filter((n) => ARQUIVOS_PROIBIDOS.includes(sha256(n.toLowerCase())));
    expect(achados).toEqual([]);
  });

  it("nenhum código-fonte carrega esses arquivos (src/href/url)", () => {
    const achados: string[] = [];
    for (const dir of ["app", "components", "lib"]) {
      for (const arq of listar(join(APP, dir))) {
        const linhas = readFileSync(arq, "utf8").split("\n");
        const p = palavrasDe(linhas.join("\n"));
        for (const a of acharTermos(p, NOMES_PROIBIDOS)) {
          if (/(src|href|url)/i.test(linhas[a.linha - 1] ?? "")) {
            achados.push(`${relative(APP, arq).split(sep).join("/")}:${a.linha} (${a.termo})`);
          }
        }
      }
    }
    expect(achados).toEqual([]);
  });
});
