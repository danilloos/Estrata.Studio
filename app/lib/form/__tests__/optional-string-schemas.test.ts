import { describe, expect, it } from "vitest";
import type { ZodTypeAny } from "zod";
import { EMPREITEIRA_FORM_SCHEMA } from "@/lib/empreiteira/schema";
import { EQUIPAMENTO_FORM_SCHEMA } from "@/lib/equipamento/schema";
import { ESTUDO_CONCRETO_FORM_SCHEMA } from "@/lib/estudo_concreto/schema";
import { ESTUDO_SOLO_FORM_SCHEMA } from "@/lib/estudo_solo/schema";
import { FORNECEDOR_FORM_SCHEMA } from "@/lib/fornecedor/schema";
import { LABORATORIO_FORM_SCHEMA } from "@/lib/laboratorio/schema";
import { USINA_FORM_SCHEMA } from "@/lib/usina/schema";

// Regressão: estes campos usavam `.optional().or(z.literal("").transform(() => null))`,
// que nunca disparava — o `parseRaw` das actions manda "" e o banco recebia "".
const CASOS: Array<[string, Record<string, ZodTypeAny>, string[]]> = [
  ["empreiteira", EMPREITEIRA_FORM_SCHEMA.shape, [
    "razao_social", "nome_fantasia", "situacao_cadastral", "cnae_descricao",
    "municipio", "uf", "cep", "contato_nome", "contato_tel",
  ]],
  ["equipamento", EQUIPAMENTO_FORM_SCHEMA.shape, ["marca", "numero_certificado", "observacao"]],
  ["estudo_concreto", ESTUDO_CONCRETO_FORM_SCHEMA.shape, ["tipo_concreto", "observacao"]],
  ["estudo_solo", ESTUDO_SOLO_FORM_SCHEMA.shape, ["material_tipo", "observacao"]],
  ["fornecedor", FORNECEDOR_FORM_SCHEMA.shape, [
    "razao_social", "nome_fantasia", "situacao_cadastral", "cnae_descricao",
    "municipio", "uf", "cep",
  ]],
  ["laboratorio", LABORATORIO_FORM_SCHEMA.innerType().shape, [
    "endereco", "municipio", "uf", "contato_nome", "contato_tel",
  ]],
  ["usina", USINA_FORM_SCHEMA.shape, [
    "razao_social", "nome_fantasia", "situacao_cadastral", "cnae_descricao",
    "municipio", "uf", "cep",
  ]],
];

describe.each(CASOS)("%s — texto opcional vazio não vira ''", (_modulo, shape, campos) => {
  it.each(campos)("%s: '' → undefined, valor preenchido preservado", (campo) => {
    expect(shape[campo].parse("")).toBeUndefined();
    expect(shape[campo].parse(" SP ")).toBe("SP");
  });
});
