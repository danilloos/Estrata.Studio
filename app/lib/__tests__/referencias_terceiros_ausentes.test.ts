/**
 * T-283: o código-fonte de `app/` não cita planilhas, pastas nem empresas de terceiros
 * (comentários e textos visíveis). Complementa `ativos_terceiros_ausentes.test.ts`
 * (arquivos de logo/fonte). Testes em `__tests__/` ficam fora da varredura porque
 * guardam asserções de AUSÊNCIA desses nomes.
 *
 * Os nomes proibidos ficam só como resumos (SHA-256 do termo sem acento e em minúsculas;
 * ver `_guarda_termos.ts`), para este teste não publicar o que proíbe. Achado =
 * `arquivo: resumo`. Para acrescentar um nome, calcule os resumos e acrescente a linha;
 * nunca o escreva por extenso aqui.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, it, expect } from "vitest";
import { acharTermos, palavrasDe, type Termo } from "./_guarda_termos";

const APP = join(__dirname, "../..");

// Planilha-fonte, pastas, sistema e empresas de terceiros (comparados por palavra).
const PROIBIDOS: readonly Termo[] = [
  [535654183, 3, "f6d8bdc4fd8513dd9ac21a2ee2942968f888618f7f5db69d2d51def7a2fc9e9f"],
  [852364036, 2, "8d38545c0988a47e2ac30703ece7c5eb90558607de13d6aaea6e384fc1e88ed8"],
  [3347900524, 1, "49effae3f50da6405eca798976c596bb09df562156c54abbff2f66f8f1b7bc67"],
  [2547928647, 1, "66ac69e6b1acfe179ed0068be33e20b4af9a7e8f444cf18b9408842b7eb1ebd0"],
  [1192914684, 2, "e33f407b87707396a82b72ae62376f7675c8229389c0f03e43722c4336efb4d9"],
  [1455778350, 1, "1d716e38cdfe0c80867c5b4d04ad2dc472c5ee4cfce473627999eb09f7468b4e"],
  [1602008589, 1, "c73041a1ec9989a202d5e2daf8b81dd3d53aa400a6d1cd64f3b7315948724b18"],
  [3416867709, 1, "8273481da75075709e81be9681f99f1f2d8f3d2b84f6acf3d0e1f312939612bd"],
  [2569696283, 1, "4097d4bfd4a174d7e3364b30d1401f516e5f4da8ee43044811777e45dee32d3e"],
];

// Exceções justificadas (caminho relativo a app/ → oito primeiros caracteres do resumo permitido).
const PERMITIDOS: Record<string, string[]> = {
  // Asserções de ausência do nome ("a spec não menciona" uma das empresas).
  "lib/domain/ficha_catalogo/FE02_compactacao_isc_cbr.test.ts": ["4097d4bf"],
  // Regex de ausência `/<sigla>.<sigla>/` sobre a versão do algoritmo: a varredura por palavra enxerga
  // as duas siglas (a original, por texto exato com hífen, não enxergava).
  "lib/domain/fator-pagamento/lookup.test.ts": ["e33f407b"],
};

// Padrões de instrução interna de outra empresa e de célula de planilha antiga.
// Sem exceções: nenhum prefixo é permitido (T283F8.FZ limpou os últimos).
const PADROES: Array<[string, RegExp]> = [
  ["código PAV-nn", /PAV-\d/],
  ["xlsx original", /xlsx original/i],
  ["planilha original", /planilha original/i],
  ["endereço de célula", /c[ée]lula [A-Z]+\d+/],
];

const EXTENSOES =/\.(tsx?|css|mjs|json|md)$/;
const IGNORADOS = new Set(["node_modules", ".next", "__tests__", "package-lock.json"]);

function listar(dir: string, acc: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    if (IGNORADOS.has(nome)) continue;
    const p = join(dir, nome);
    if (statSync(p).isDirectory()) listar(p, acc);
    else if (EXTENSOES.test(nome) && nome !== "referencias_terceiros_ausentes.test.ts") acc.push(p);
  }
  return acc;
}

describe("referências a terceiros ausentes do código-fonte", () => {
  it("nenhum arquivo de app/ cita planilha, pasta ou empresa de terceiros", () => {
    const achados: string[] = [];
    for (const arq of listar(APP)) {
      const rel = relative(APP, arq).split(sep).join("/");
      const txt = readFileSync(arq, "utf8");
      const vistos = new Set<string>();
      for (const a of acharTermos(palavrasDe(txt), PROIBIDOS)) {
        if (PERMITIDOS[rel]?.includes(a.termo) || vistos.has(a.termo)) continue;
        vistos.add(a.termo);
        achados.push(`${rel}: ${a.termo}`);
      }
    }
    expect(achados).toEqual([]);
  });

  it("nenhum arquivo cita código PAV-nn, 'xlsx original' ou endereço de célula antiga", () => {
    const achados: string[] = [];
    for (const arq of listar(APP)) {
      const rel = relative(APP, arq).split(sep).join("/");
      const txt = readFileSync(arq, "utf8");
      for (const [nome, re] of PADROES) {
        if (re.test(txt)) achados.push(`${rel}: ${nome}`);
      }
    }
    expect(achados).toEqual([]);
  });
});
