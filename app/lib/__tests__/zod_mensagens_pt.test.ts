import { describe, expect, it } from "vitest";
import { z, msgTipo } from "@/lib/zod";

/** Mapa central de mensagens padrão (lib/zod.ts): português, curto, com singular e plural. */
const msg = (s: z.ZodType, v: unknown): string[] => {
  const r = s.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

const CASOS: Array<[string, z.ZodType, unknown, string]> = [
  ["texto ausente", z.string(), undefined, "Preencha este campo."],
  ["texto nulo", z.string(), null, "Preencha este campo."],
  ["campo ausente no objeto", z.object({ a: z.string() }), {}, "Preencha este campo."],
  ["texto recebe número", z.string(), 5, "Informe um texto."],
  ["número recebe texto", z.number(), "x", "Informe um número."],
  ["número NaN", z.number(), NaN, "Informe um número."],
  ["coerce vazio", z.coerce.number(), "abc", "Informe um número."],
  ["inteiro com casa decimal", z.number().int(), 1.5, "Informe um número inteiro."],
  ["booleano", z.boolean(), "x", "Escolha sim ou não."],
  ["lista", z.array(z.string()), {}, "Informe uma lista."],
  ["objeto", z.object({}), "x", "Dados inválidos."],
  ["data", z.date(), "x", "Informe uma data válida."],
  ["texto vazio com min(1)", z.string().min(1), "", "Preencha este campo."],
  ["texto curto (plural)", z.string().min(3), "ab", "Use pelo menos 3 caracteres."],
  ["texto curto (singular)", z.string().min(2).pipe(z.string()), "a", "Use pelo menos 2 caracteres."],
  ["texto longo (plural)", z.string().max(2), "abc", "Use no máximo 2 caracteres."],
  ["texto longo (singular)", z.string().max(1), "ab", "Use no máximo 1 caractere."],
  ["tamanho exato", z.string().length(3), "ab", "Use exatamente 3 caracteres."],
  ["tamanho exato singular", z.string().length(1), "ab", "Use exatamente 1 caractere."],
  ["número mínimo", z.number().min(1), 0, "O valor deve ser no mínimo 1."],
  ["número máximo", z.number().max(100), 101, "O valor deve ser no máximo 100."],
  ["número máximo decimal", z.number().max(2.5), 3, "O valor deve ser no máximo 2,5."],
  ["número máximo grande", z.number().max(1500), 2000, "O valor deve ser no máximo 1.500."],
  ["maior que", z.number().gt(1), 1, "O valor deve ser maior que 1."],
  ["menor que", z.number().lt(1), 1, "O valor deve ser menor que 1."],
  ["positivo", z.number().positive(), 0, "O valor deve ser maior que 0."],
  ["não negativo", z.number().nonnegative(), -1, "O valor deve ser no mínimo 0."],
  ["múltiplo", z.number().multipleOf(5), 3, "O valor deve ser múltiplo de 5."],
  ["lista mínima singular", z.array(z.string()).min(1), [], "Inclua pelo menos 1 item."],
  ["lista mínima plural", z.array(z.string()).min(2), [], "Inclua pelo menos 2 itens."],
  ["lista máxima", z.array(z.string()).max(1), ["a", "b"], "Use no máximo 1 item."],
  ["e-mail", z.string().email(), "x", "Informe um e-mail válido."],
  ["uuid", z.string().guid(), "x", "Identificador inválido."],
  ["endereço", z.string().url(), "x", "Informe um endereço válido, começando com http."],
  ["data e hora", z.string().datetime(), "x", "Informe data e hora válidas."],
  ["expressão regular", z.string().regex(/^a$/), "b", "Formato inválido."],
  ["começa com", z.string().startsWith("x"), "b", 'O texto deve começar com "x".'],
  ["opção fora da lista", z.enum(["a", "b"]), "c", "Escolha uma das opções."],
  ["opção ausente", z.enum(["a", "b"]), undefined, "Escolha uma das opções."],
  ["literal", z.literal("a"), "b", "Valor inválido."],
  ["união", z.union([z.string(), z.number()]), true, "Valor inválido."],
  ["refine sem texto", z.string().refine(() => false), "x", "Valor inválido."],
];

describe("mensagens padrão do zod em português", () => {
  it.each(CASOS)("%s", (_nome, schema, entrada, esperada) => {
    expect(msg(schema, entrada)).toEqual([esperada]);
  });

  it("mensagem escrita no esquema continua valendo sobre o padrão", () => {
    expect(msg(z.string().min(1, "Nome é obrigatório"), "")).toEqual(["Nome é obrigatório"]);
    expect(msg(z.number({ error: msgTipo("Número ruim", "Falta número") }), undefined)).toEqual(["Falta número"]);
    expect(msg(z.number({ error: msgTipo("Número ruim") }), undefined)).toEqual(["Preencha este campo."]);
  });
});
