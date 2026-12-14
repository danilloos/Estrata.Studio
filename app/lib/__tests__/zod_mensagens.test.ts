import { describe, expect, it } from "vitest";
import { buildFieldSchema, buildZodSchema } from "@/lib/domain/ficha_catalogo/_helpers";
import { z, msgTipo, msgTipoEnum } from "@/lib/zod";

/**
 * Migração zod 3 → 4: as mensagens que o usuário via no zod 3 não podem mudar.
 * Os textos esperados vieram de rodar os mesmos casos com o zod 3.25.76.
 */
const msgs = (s: z.ZodType, v: unknown): string[] | "OK" => {
  const r = s.safeParse(v);
  return r.success ? "OK" : r.error.issues.map((i) => i.message);
};

const objAB = z.discriminatedUnion("k", [z.object({ k: z.literal("a") }), z.object({ k: z.literal("b") })]);

const PADRAO: Array<[string, z.ZodType, unknown, string]> = [
  ["string undefined", z.string(), undefined, "Required"],
  ["string null", z.string(), null, "Expected string, received null"],
  ["string number", z.string(), 5, "Expected string, received number"],
  ["number string", z.number(), "x", "Expected number, received string"],
  ["number nan", z.number(), NaN, "Expected number, received nan"],
  ["number bool", z.number(), true, "Expected number, received boolean"],
  ["boolean str", z.boolean(), "x", "Expected boolean, received string"],
  ["object null", z.object({}), null, "Expected object, received null"],
  ["object array", z.object({}), [], "Expected object, received array"],
  ["record string", z.record(z.string(), z.string()), "x", "Expected object, received string"],
  ["array obj", z.array(z.string()), {}, "Expected array, received object"],
  ["array item", z.array(z.string()), [1], "Expected string, received number"],
  ["field missing", z.object({ a: z.string() }), {}, "Required"],
  ["string min1", z.string().min(1), "", "String must contain at least 1 character(s)"],
  ["string min3", z.string().min(3), "ab", "String must contain at least 3 character(s)"],
  ["string max2", z.string().max(2), "abc", "String must contain at most 2 character(s)"],
  ["string length", z.string().length(3), "ab", "String must contain exactly 3 character(s)"],
  ["string length big", z.string().length(3), "abcd", "String must contain exactly 3 character(s)"],
  ["number min", z.number().min(1), 0, "Number must be greater than or equal to 1"],
  ["number gt", z.number().gt(1), 1, "Number must be greater than 1"],
  ["number max", z.number().max(1), 2, "Number must be less than or equal to 1"],
  ["number lt", z.number().lt(1), 1, "Number must be less than 1"],
  ["number positive", z.number().positive(), 0, "Number must be greater than 0"],
  ["number nonneg", z.number().nonnegative(), -1, "Number must be greater than or equal to 0"],
  ["number nonpos", z.number().nonpositive(), 1, "Number must be less than or equal to 0"],
  ["number negative", z.number().negative(), 0, "Number must be less than 0"],
  ["number int", z.number().int(), 1.5, "Expected integer, received float"],
  ["number multipleOf", z.number().multipleOf(5), 3, "Number must be a multiple of 5"],
  ["array min", z.array(z.string()).min(1), [], "Array must contain at least 1 element(s)"],
  ["array max", z.array(z.string()).max(1), ["a", "b"], "Array must contain at most 1 element(s)"],
  ["array nonempty", z.array(z.string()).nonempty(), [], "Array must contain at least 1 element(s)"],
  ["array length", z.array(z.string()).length(2), [], "Array must contain exactly 2 element(s)"],
  ["email", z.string().email(), "x", "Invalid email"],
  ["uuid (guid)", z.string().guid(), "x", "Invalid uuid"],
  ["url", z.string().url(), "x", "Invalid url"],
  ["datetime", z.string().datetime(), "x", "Invalid datetime"],
  ["regex", z.string().regex(/^a$/), "b", "Invalid"],
  ["startsWith", z.string().startsWith("x"), "b", 'Invalid input: must start with "x"'],
  ["endsWith", z.string().endsWith("x"), "b", 'Invalid input: must end with "x"'],
  ["includes", z.string().includes("x"), "b", 'Invalid input: must include "x"'],
  ["enum bad", z.enum(["a", "b"]), "c", "Invalid enum value. Expected 'a' | 'b', received 'c'"],
  ["enum undef", z.enum(["a", "b"]), undefined, "Required"],
  ["enum number", z.enum(["a", "b"]), 3, "Expected 'a' | 'b', received number"],
  ["enum null", z.enum(["a", "b"]), null, "Expected 'a' | 'b', received null"],
  ["literal", z.literal("a"), "b", 'Invalid literal value, expected "a"'],
  ["literal undef", z.literal("a"), undefined, 'Invalid literal value, expected "a"'],
  ["union", z.union([z.string(), z.number()]), true, "Invalid input"],
  ["discriminated", objAB, { k: "z" }, "Invalid discriminator value. Expected 'a' | 'b'"],
  ["refine default", z.string().refine(() => false), "x", "Invalid input"],
  ["refine msg", z.string().refine(() => false, "meu"), "x", "meu"],
  ["record val", z.record(z.string(), z.number()), { a: "x" }, "Expected number, received string"],
  ["date", z.date(), "x", "Expected date, received string"],
  ["coerce number nan", z.coerce.number(), "abc", "Expected number, received nan"],
  ["coerce number undef", z.coerce.number(), undefined, "Expected number, received nan"],
  ["preprocess number undef", z.preprocess((v) => v, z.number()), undefined, "Required"],
  ["optional bad", z.string().optional(), 3, "Expected string, received number"],
  ["nullable bad", z.string().nullable(), 3, "Expected string, received number"],
  ["default bad", z.string().default("a"), 3, "Expected string, received number"],
  ["transform", z.string().transform((s) => s.length), 3, "Expected string, received number"],
  ["or literal", z.string().optional().or(z.literal("")), 3, "Invalid input"],
];

describe("mensagens padrão iguais às do zod 3", () => {
  it.each(PADRAO)("%s", (_nome, schema, entrada, esperada) => {
    expect(msgs(schema, entrada)).toEqual([esperada]);
  });
});

describe("msgTipo / msgTipoEnum (invalid_type_error e required_error do zod 3)", () => {
  const n = z.number({ error: msgTipo("I", "R") }).int().min(1);
  it("obrigatório só para entrada undefined; tipo errado e NaN usam a mensagem de tipo", () => {
    expect(msgs(n, undefined)).toEqual(["R"]);
    expect(msgs(n, "x")).toEqual(["I"]);
    expect(msgs(n, NaN)).toEqual(["I"]);
    expect(msgs(n, 1.5)).toEqual(["I"]);
  });
  it("outros erros do mesmo schema mantêm a própria mensagem", () => {
    expect(msgs(n, 0)).toEqual(["Number must be greater than or equal to 1"]);
  });
  it("sem a mensagem de obrigatório, undefined cai no padrão", () => {
    expect(msgs(z.number({ error: msgTipo("I") }), undefined)).toEqual(["Required"]);
    expect(msgs(z.string({ error: msgTipo(undefined, "R") }), 3)).toEqual(["Expected string, received number"]);
    expect(msgs(z.string({ error: msgTipo(undefined, "R") }), undefined)).toEqual(["R"]);
  });
  it("preprocess + number: undefined vira obrigatório", () => {
    const s = z.preprocess((v) => v, z.number({ error: msgTipo("I", "R") }));
    expect(msgs(s, undefined)).toEqual(["R"]);
    expect(msgs(s, "x")).toEqual(["I"]);
  });
  it("enum: valor que não é texto é tipo errado; texto fora da lista segue o padrão", () => {
    const e = z.enum(["a", "b"], { error: msgTipoEnum("I", "R") });
    expect(msgs(e, undefined)).toEqual(["R"]);
    expect(msgs(e, 3)).toEqual(["I"]);
    expect(msgs(e, null)).toEqual(["I"]);
    expect(msgs(e, "c")).toEqual(["Invalid enum value. Expected 'a' | 'b', received 'c'"]);
  });
  it("errorMap do zod 3 (mensagem única) vira error: texto", () => {
    const e = z.enum(["a", "b"], { error: "M" });
    expect(msgs(e, undefined)).toEqual(["M"]);
    expect(msgs(e, "c")).toEqual(["M"]);
    expect(msgs(e, 3)).toEqual(["M"]);
  });
});

describe("buildFieldSchema (construtor dinâmico das fichas): `message` do zod 3 só valia para erro de tipo", () => {
  const campo = (extra: object) => ({ name: "x", label: "X", tipo: "number", min: 5, ...extra }) as Parameters<typeof buildFieldSchema>[0];
  // D-03b (2026-12): o limite mínimo/máximo do campo agora tem mensagem própria em português
  // (antes mantinha o padrão em inglês de propósito); o escopo de `msgTipo` segue o mesmo.
  it("número: tipo errado e ausente usam o texto do campo; limite mínimo em português", () => {
    const s = buildFieldSchema(campo({}));
    expect(msgs(s, "abc")).toEqual(["Deve ser um número"]);
    expect(msgs(s, undefined)).toEqual(["Deve ser um número"]);
    expect(msgs(s, 4)).toEqual(["Deve ser maior ou igual a 5"]);
    expect(msgs(s, "7")).toBe("OK");
  });
  it("texto: tipo errado e ausente usam o texto do campo; padrão (pattern) mantém a própria mensagem", () => {
    const s = buildFieldSchema({ name: "x", label: "X", tipo: "text", pattern: "^a+$" } as Parameters<typeof buildFieldSchema>[0]);
    expect(msgs(s, 3)).toEqual(["Deve ser texto"]);
    expect(msgs(s, undefined)).toEqual(["Deve ser texto"]);
    expect(msgs(s, "b")).toEqual(["Formato inválido"]);
  });
});

describe("buildZodSchema: campo de saída calculada (z.unknown) continua opcional como no zod 3", () => {
  it("objeto sem a chave do formula_output é válido sem precisar de .partial()", () => {
    const schema = buildZodSchema({
      resultado_bruto: [
        { name: "entrada", label: "Entrada", tipo: "text" },
        { name: "saida", label: "Saída", tipo: "formula_output" },
      ],
    } as unknown as Parameters<typeof buildZodSchema>[0]);
    expect(schema.safeParse({ entrada: "a" }).success).toBe(true);
    expect(schema.safeParse({ entrada: "a", saida: 3 }).success).toBe(true);
    expect(schema.safeParse({}).success).toBe(false);
  });
});

describe("guid mantém o formato frouxo do uuid do zod 3", () => {
  it("aceita ids de teste fora da RFC 9562", () => {
    expect(z.string().guid().safeParse("00000000-0000-0000-0000-0000000000f1").success).toBe(true);
    expect(z.string().guid().safeParse("11111111-1111-1111-1111-111111111111").success).toBe(true);
    expect(z.string().guid().safeParse("não-é-uuid").success).toBe(false);
  });
});
