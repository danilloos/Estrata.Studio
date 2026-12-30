/**
 * Código aberto, onda 2: nenhum arquivo de texto do repositório inteiro (aplicativo,
 * testes, scripts, banco, documentos, arquivos da raiz) identifica um cliente da
 * plataforma nem a operação privada do titular: nome do cliente, CNPJ, códigos de
 * documento interno, nomes de projeto/endpoint do provedor de banco, id real de
 * cliente, sistema fechado do titular.
 *
 * A lista de termos é de resumos (ver `_guarda_termos.ts`) para este arquivo não
 * publicar o que proíbe. Achado = `arquivo:linha (resumo)`. Ao achar, troque o
 * texto por um nome fictício ("Concessionária Exemplo", "Concessão Exemplo", "CEX",
 * `concessionaria-exemplo`, "IN-ENG-01"); não acrescente exceção.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, it, expect } from "vitest";
import { acharTermos, palavrasDe, type Termo } from "./_guarda_termos";

const RAIZ = join(__dirname, "../../..");

// Termos comparados sem acento e sem caixa.
const TERMOS: readonly Termo[] = [
  [3281805904, 1, "fc6cccd94896e7e002950b6bd3462fbb5197ae1effcd442d9b95e41602a1c845"],
  [595320194, 1, "6aae23955c2ce051168956e4a26c5ac018c7222efa6b7c884462131c74eb5acb"],
  [2254604298, 1, "894c817d04bc23d8bda42b21e7acf9a0d10ce6e4f171e056348c1cec646810a2"],
  [3122679232, 1, "6ed562c4e0bd9d9d36762693f8c816ed9b78810c3d7ed6572a40bfb91f1cf1c8"],
  [2622625022, 1, "a358479c28a1214e17718f25f3fb4c0f7480969723d9a7104748c616df2aeaba"],
  [233362851, 3, "af39b7acd0e584450ec087fed24a55b1005c53ab102bde0434324ac91a8ffefb"],
  [3292318252, 2, "5136ad4c4968b1d32ded94522dced5a3b85874c31079ed616227d0d1b2290eaf"],
  [1295210884, 2, "0d2f6fab1def372aac80012904c775cebecd2867485b3942e546843c4ea64e1f"],
  [2687128692, 2, "1924dbc12aebb567d2c3cd09b9543eb0421e2a384499cf3c58d2eefa716d95e9"],
  [2877862100, 1, "af723cb8f107b4e3cb92695a8db5d48f0fea39853d00ffe35822cf13dab0f001"],
  [1777566638, 2, "8df74aa3b981e6da7a1011b0162fe8c14846d961e6e890de98b45a5a3e8a3dea"],
  [1422205432, 1, "bb3885a26cd21ce95f029bdf2ff5491f5d154a906272a88310a4e9c62fa3b76b"],
  [3936134794, 2, "a90acc3b34fa2b6876b4ec6324f22f5c000c36ffc164e9f0737ca65ee2d59973"],
  [3554603390, 1, "fbd48cd0e77da17f685af76968f31ffe90c02ae41182f7b318e28bfc4f7e5539"],
  [495177802, 2, "104e8cd3e699c94c8ab30b26314507ee47ac39ddbf5ea66db6e3ae0dd3857710"],
  [4236794365, 1, "c1cfc0a83b23e5c77789ebe0a148c1d1c2574274d03bd6c7e61896cc0ee7e839"],
  [18738364, 2, "6f8f9c025c2dc90329621c5797586fa8e8e643fba46b44124f200adcdc3c68f0"],
  [3394304427, 1, "994dfd537368e0d53870fb1e318d2952d2f4510c850a5c0eec3e0135dae961a6"],
  [135291125, 2, "10996b746963ee2ebbf8620c2ab5985776e131935a9ec6eb12d7ea9129214aa3"],
  [4242745140, 2, "8a2b6a1432dead9ab4780bc075913f067ef628bf8c200369979ad4444ede5ad9"],
  [3880908217, 1, "a9f18c9de172e67b632c33fa41e413ae5dd33d57a7fd7d814b706ea6578a2da1"],
  [1579258317, 1, "17169b1c47adb846b1d80473341936f8318d4de5cac3df9850bcde85c79c1a5a"],
];

// Sigla que só vale em maiúsculas (comparada na caixa original).
const TERMOS_CAIXA: readonly Termo[] = [
  [1981766601, 1, "5a449b208c5e93893dd2bf2b1e57b43fa21426b2b047358d0792c3f15509f9ba"],
];

// Código de item de política interna de cliente (prefixo + dois dígitos).
const CODIGO_ITEM = /\b(?:ASF|SOL|CON)-\d{2}\b/;

const EXTENSOES = /\.(tsx?|mjs|cjs|js|json|md|sql|ya?ml|css|html|kml|webmanifest|sh|txt|example|gitignore|dockerignore|gitattributes|prod)$/i;
const SEM_EXTENSAO = new Set(["Dockerfile", "LICENSE", "NOTICE"]);
const IGNORADOS = new Set(["node_modules", ".next", ".git", ".faundr", "dados", "coverage", "test-results", "playwright-report"]);

function listar(dir: string, acc: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    if (IGNORADOS.has(nome)) continue;
    // Arquivos de ambiente local nunca são lidos; só o modelo versionado.
    if (nome.startsWith(".env") && nome !== ".env.example") continue;
    if (nome === "package-lock.json") continue;
    const p = join(dir, nome);
    const st = statSync(p);
    if (st.isDirectory()) listar(p, acc);
    else if (st.size < 3_000_000 && (EXTENSOES.test(nome) || SEM_EXTENSAO.has(nome) || /^Dockerfile/.test(nome))) acc.push(p);
  }
  return acc;
}

describe("referências a cliente e à operação privada ausentes do repositório", () => {
  it("nenhum arquivo de texto do repositório identifica cliente ou sistema fechado do titular", () => {
    const achados: string[] = [];
    const arquivos = listar(RAIZ);
    expect(arquivos.length).toBeGreaterThan(1000); // a varredura enxerga a árvore toda
    for (const arq of arquivos) {
      const rel = relative(RAIZ, arq).split(sep).join("/");
      const txt = readFileSync(arq, "utf8");
      const p = palavrasDe(txt);
      for (const a of [...acharTermos(p, TERMOS), ...acharTermos(p, TERMOS_CAIXA, true)]) {
        achados.push(`${rel}:${a.linha} (${a.termo})`);
      }
      txt.split("\n").forEach((l, i) => {
        if (CODIGO_ITEM.test(l)) achados.push(`${rel}:${i + 1} (código de item de política de cliente)`);
      });
    }
    expect(achados).toEqual([]);
    // Varre a árvore inteira (mais de mil arquivos) e resume cada palavra: sozinha leva ~1 s, mas com a suíte
    // completa em paralelo passa dos 5 s padrão. O limite maior não afrouxa nada: a asserção é a mesma.
  }, 60_000);
});
