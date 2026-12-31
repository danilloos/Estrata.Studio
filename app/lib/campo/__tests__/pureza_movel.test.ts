// @vitest-environment node
/**
 * Guarda de pureza do que o aplicativo de campo (`movel/`) importa de `app/lib`.
 *
 * O aplicativo roda no celular (Hermes), sem Node, sem Next, sem navegador. Só os módulos desta LISTA PERMITIDA
 * podem ser importados por ele (`@/lib/...` em `movel/`). A guarda percorre os imports a partir deles, em
 * profundidade, e falha se algum arquivo alcançado importar código de servidor ou de tela, ou usar
 * `document`/`window`. Módulo novo para o aplicativo: entra na lista abaixo e passa por esta guarda.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const APP = path.resolve(__dirname, "../../..");

/** Raízes que o aplicativo pode importar (caminhos a partir de `app/`). */
export const LISTA_PERMITIDA = [
  "lib/offline/envelope.ts",
  "lib/campo/protocolo.ts",
  "lib/campo/acesso.ts",
  "lib/domain/carga/estampa.ts",
  "lib/domain/format.ts",
  "lib/domain/sondagem/janela_pavimento.ts",
  "lib/domain/ficha_catalogo/_helpers.ts",
  "lib/domain/ficha_catalogo/FE04_compactacao_in_situ.ts",
  "lib/domain/ficha_catalogo/FE21_execucao_pista.ts",
  "lib/domain/ficha_catalogo/FE33_densimetro_nn.ts",
  "lib/domain/ficha_catalogo/FE38_textura.ts",
  "lib/ficha/fe02_ref.ts",
  "lib/ficha/validar_faixas.ts",
  "lib/domain/malha/numeros.ts",
  "lib/domain/testemunho/reserva.ts",
  "lib/segmento/schema.ts",
  "lib/theme/chart-colors.ts",
  "lib/trecho/status.ts",
] as const;

/** Pacotes de fora aceitos no caminho. Qualquer outro pacote alcançado falha. */
const PACOTES_PERMITIDOS = ["zod"];

const PROIBIDOS: Array<{ nome: string; casa: (spec: string) => boolean }> = [
  { nome: "server-only", casa: (s) => s === "server-only" },
  { nome: "next/*", casa: (s) => s === "next" || s.startsWith("next/") },
  { nome: "react-dom", casa: (s) => s === "react-dom" || s.startsWith("react-dom/") },
  { nome: "@/lib/supabase-server", casa: (s) => s === "@/lib/supabase-server" },
  { nome: "@/lib/auth", casa: (s) => s === "@/lib/auth" },
];

/** Tira comentários e o miolo de textos, para não confundir "window" em frase com uso real. */
export function semComentariosETextos(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:\\])\/\/.*$/gm, "$1")
    .replace(/`(?:\\.|[^`\\])*`/g, "``")
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""')
    .replace(/'(?:\\.|[^'\\\n])*'/g, "''");
}

/** Especificadores de import estático, reexport e import() dinâmico. Lê o código com os textos intactos. */
export function especificadores(src: string): string[] {
  const limpo = src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:\\])\/\/.*$/gm, "$1");
  const achados: string[] = [];
  const re = /(?:\bimport|\bexport)\b[^;'"`]*?\bfrom\s*["']([^"']+)["']|\bimport\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)|\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const m of limpo.matchAll(re)) achados.push((m[1] ?? m[2] ?? m[3] ?? m[4])!);
  return achados;
}

function resolver(spec: string, de: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(APP, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(de), spec);
  else return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
    if (existsSync(c) && /\.tsx?$/.test(c)) return c;
  }
  throw new Error(`Import sem arquivo: ${spec} (em ${path.relative(APP, de)})`);
}

/** Percorre os imports a partir das raízes e devolve as violações e os arquivos alcançados. */
export function percorrer(raizes: readonly string[]): { violacoes: string[]; alcancados: string[] } {
  const violacoes: string[] = [];
  const vistos = new Set<string>();
  const fila = raizes.map((r) => path.join(APP, r));
  while (fila.length > 0) {
    const arq = fila.pop()!;
    if (vistos.has(arq)) continue;
    vistos.add(arq);
    const rel = path.relative(APP, arq);
    const src = readFileSync(arq, "utf8");
    if (/\b(document|window)\b/.test(semComentariosETextos(src))) violacoes.push(`${rel}: usa document/window`);
    for (const spec of especificadores(src)) {
      const proibido = PROIBIDOS.find((p) => p.casa(spec));
      if (proibido) {
        violacoes.push(`${rel}: importa ${spec} (proibido: ${proibido.nome})`);
        continue;
      }
      const alvo = resolver(spec, arq);
      if (alvo) fila.push(alvo);
      else if (!PACOTES_PERMITIDOS.includes(spec.split("/")[0]!)) violacoes.push(`${rel}: importa o pacote ${spec} (fora da lista)`);
    }
  }
  return { violacoes, alcancados: [...vistos].map((v) => path.relative(APP, v)).sort() };
}

describe("guarda de pureza do aplicativo de campo", () => {
  it("a lista permitida existe", () => {
    for (const r of LISTA_PERMITIDA) expect(existsSync(path.join(APP, r)), r).toBe(true);
  });

  it("nada alcançado pela lista permitida usa servidor, Next, react-dom, document ou window", () => {
    const { violacoes, alcancados } = percorrer(LISTA_PERMITIDA);
    expect(violacoes).toEqual([]);
    for (const r of LISTA_PERMITIDA) expect(alcancados).toContain(r);
  });

  it("a guarda enxerga import proibido e uso de window (amostras)", () => {
    expect(especificadores('import "server-only";\nimport { a } from "next/headers";\nexport * from "@/lib/auth";')).toEqual([
      "server-only",
      "next/headers",
      "@/lib/auth",
    ]);
    expect(/\b(document|window)\b/.test(semComentariosETextos("// window\nconst t = 'document'; const x = window.innerWidth;"))).toBe(true);
    expect(/\b(document|window)\b/.test(semComentariosETextos("// window\nconst t = 'document';"))).toBe(false);
  });
});
