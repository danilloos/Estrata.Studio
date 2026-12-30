import { describe, expect, it } from "vitest";
import { buildFieldSchema, buildZodSchema } from "@/lib/domain/ficha_catalogo/_helpers";
import { z, msgTipo, msgTipoEnum } from "@/lib/zod";

/**
 * Migração zod 3 → 4: mensagens escritas no schema continuam valendo sobre o padrão.
 * A tabela de mensagens padrão (antes em inglês, igual ao zod 3) foi trocada de propósito
 * pelo mapa em português; os casos vivem em `zod_mensagens_pt.test.ts`.
 */
const msgs = (s: z.ZodType, v: unknown): string[] | "OK" => {
  const r = s.safeParse(v);
  return r.success ? "OK" : r.error.issues.map((i) => i.message);
};

describe("msgTipo / msgTipoEnum (invalid_type_error e required_error do zod 3)", () => {
  const n = z.number({ error: msgTipo("I", "R") }).int().min(1);
  it("obrigatório só para entrada undefined; tipo errado e NaN usam a mensagem de tipo", () => {
    expect(msgs(n, undefined)).toEqual(["R"]);
    expect(msgs(n, "x")).toEqual(["I"]);
    expect(msgs(n, NaN)).toEqual(["I"]);
    expect(msgs(n, 1.5)).toEqual(["I"]);
  });
  it("outros erros do mesmo schema mantêm a própria mensagem", () => {
    expect(msgs(n, 0)).toEqual(["O valor deve ser no mínimo 1."]);
  });
  it("sem a mensagem de obrigatório, undefined cai no padrão", () => {
    expect(msgs(z.number({ error: msgTipo("I") }), undefined)).toEqual(["Preencha este campo."]);
    expect(msgs(z.string({ error: msgTipo(undefined, "R") }), 3)).toEqual(["Informe um texto."]);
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
    expect(msgs(e, "c")).toEqual(["Escolha uma das opções."]);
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
