import { describe, it, expect } from "vitest";
import { z } from "zod";
import { zodResolver } from "../zodResolver";

const schema = z.object({
  nome: z.string().min(1, "Nome obrigatório"),
  idade: z.number().int().min(0, "Idade inválida"),
});

// O resolver do RHF recebe (values, context, options); só `values` importa aqui.
const rodar = (values: unknown) =>
  (zodResolver(schema as never) as unknown as (v: unknown, c: unknown, o: unknown) => Promise<{
    values: unknown;
    errors: Record<string, { message: string; type: string }>;
  }>)(values, undefined, {});

describe("zodResolver", () => {
  it("valores válidos voltam parseados e sem erros", async () => {
    const r = await rodar({ nome: "Ana", idade: 30 });
    expect(r.values).toEqual({ nome: "Ana", idade: 30 });
    expect(r.errors).toEqual({});
  });

  it("valores inválidos voltam com values vazio e erro por campo", async () => {
    const r = await rodar({ nome: "", idade: -1 });
    expect(r.values).toEqual({});
    expect(r.errors.nome.message).toBe("Nome obrigatório");
    expect(r.errors.idade.message).toBe("Idade inválida");
  });

  it("guarda só o primeiro erro de cada campo", async () => {
    const r = await rodar({ nome: 5, idade: 1 });
    expect(Object.keys(r.errors)).toEqual(["nome"]);
    expect(r.errors.nome.type).toBe("invalid_type");
  });
});
