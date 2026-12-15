import { describe, expect, it } from "vitest";

/**
 * Guarda das mensagens de validação: nenhum esquema exportado do projeto pode
 * devolver texto em inglês do zod para entrada inválida típica (vazia, tipo
 * errado, acima ou abaixo do limite).
 *
 * Cobre: tudo que os arquivos `*schema*.ts` (e alguns módulos com `z`) exportam
 * como esquema zod. Cada campo (descendo em objeto, lista, opcional, união) é
 * sondado sozinho; cada objeto também é sondado com todas as chaves iguais ao
 * mesmo valor ruim, para pegar `refine`/`superRefine` de objeto.
 * Não cobre: esquemas declarados dentro de `actions.ts` ou de componentes
 * (não exportados) — esses herdam o mapa central de `lib/zod.ts`, que a
 * própria suíte `zod_mensagens_pt.test.ts` confere por tipo de erro.
 */
const modulos = import.meta.glob(
  [
    "../**/*schema*.ts",
    "../lgpd/politica.ts",
    "../lgpd/termos.ts",
    "../instalacao/config.ts",
    "../offline/protocol.ts",
    "!../**/*.test.ts",
  ],
  { eager: true },
) as Record<string, Record<string, unknown>>;

const INGLES =
  /\b(required|invalid|expected|must|received|string|number|array|object|too (small|big)|greater|less than|at least|at most|character|element\(s\)|input|undefined|null|nan)\b/i;

const RUINS: unknown[] = [
  undefined,
  null,
  "",
  " ",
  "x",
  "abc",
  NaN,
  0,
  -1,
  -1e9,
  1e9,
  1.5,
  true,
  [],
  {},
  ["x"],
  "2020-13-45",
  "a@",
  new Date(NaN),
  "x".repeat(5000),
];

type Def = { type?: string; shape?: Record<string, unknown>; element?: unknown; innerType?: unknown; in?: unknown; options?: unknown[] };
const def = (s: unknown): Def | undefined => (s as { _zod?: { def?: Def } } | null)?._zod?.def;
const ehEsquema = (s: unknown): s is { safeParse: (v: unknown) => { success: boolean; error?: { issues: { message: string }[] } } } =>
  !!def(s) && typeof (s as { safeParse?: unknown }).safeParse === "function";

/** Todos os esquemas de campo alcançáveis, com um rótulo de caminho. */
function campos(s: unknown, rotulo: string, saida: Array<[string, unknown]>, vistos = new Set<unknown>()) {
  if (!ehEsquema(s) || vistos.has(s)) return;
  vistos.add(s);
  saida.push([rotulo, s]);
  const d = def(s)!;
  if (d.shape) for (const [k, v] of Object.entries(d.shape)) campos(v, `${rotulo}.${k}`, saida, vistos);
  if (d.element) campos(d.element, `${rotulo}[]`, saida, vistos);
  if (d.innerType) campos(d.innerType, rotulo, saida, vistos);
  if (d.in) campos(d.in, rotulo, saida, vistos);
  if (d.options) d.options.forEach((o, i) => campos(o, `${rotulo}|${i}`, saida, vistos));
}

function mensagens(s: unknown, valor: unknown): string[] {
  try {
    const r = (s as { safeParse: (v: unknown) => { success: boolean; error?: { issues: { message: string }[] } } }).safeParse(valor);
    return r.success ? [] : (r.error?.issues ?? []).map((i) => i.message);
  } catch {
    return []; // refine que lança com lixo: erro de programa, não de mensagem
  }
}

function inventario() {
  const esquemas: Array<[string, unknown]> = [];
  for (const [arq, mod] of Object.entries(modulos)) {
    for (const [nome, v] of Object.entries(mod)) if (ehEsquema(v)) esquemas.push([`${arq.replace("../", "lib/")}#${nome}`, v]);
  }
  const ruins = new Map<string, Set<string>>();
  for (const [nome, esq] of esquemas) {
    const lista: Array<[string, unknown]> = [];
    campos(esq, nome, lista);
    for (const [rotulo, campo] of lista) {
      const d = def(campo)!;
      for (const ruim of RUINS) {
        const alvos: unknown[] = [ruim];
        if (d.type === "object" && d.shape) alvos.push(Object.fromEntries(Object.keys(d.shape).map((k) => [k, ruim])));
        for (const alvo of alvos)
          for (const m of mensagens(campo, alvo)) {
            if (INGLES.test(m)) {
              if (!ruins.has(nome)) ruins.set(nome, new Set());
              ruins.get(nome)!.add(`${rotulo.slice(nome.length) || "(raiz)"}: ${m}`);
            }
          }
      }
    }
  }
  return { total: esquemas.length, ruins };
}

describe("esquemas exportados: mensagens em português", () => {
  it("o varredor encontra esquemas (a guarda não pode passar vazia)", () => {
    expect(inventario().total).toBeGreaterThan(80);
  });

  it("nenhum esquema devolve texto em inglês para entrada inválida", () => {
    const { total, ruins } = inventario();
    const relatorio = [...ruins.entries()].map(([n, ms]) => `${n}\n   ${[...ms].slice(0, 3).join("\n   ")}`);
    expect(
      relatorio,
      `${ruins.size} de ${total} esquemas com mensagem em inglês:\n${relatorio.join("\n")}`,
    ).toEqual([]);
  });
});
