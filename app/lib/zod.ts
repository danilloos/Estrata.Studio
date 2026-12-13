/**
 * Ponto único de importação do zod (migração 3 → 4).
 *
 * O zod 4 trocou o texto das mensagens padrão ("Required" virou "Invalid
 * input: expected string, received undefined", "Invalid uuid" virou
 * "Invalid UUID", etc.). Muitos campos dependem dessa mensagem padrão: ela
 * chega ao usuário no formulário. Para a migração não mudar nenhuma
 * mensagem, `customError` abaixo devolve o texto exato do zod 3 em cada caso
 * que o zod 4 reescreveu. Mensagem explícita no schema (`.min(1, "…")`,
 * `{ error: … }`) continua valendo antes deste mapa.
 *
 * Todo arquivo que usa `z` como valor importa daqui, não de "zod".
 *
 * UUID: o `.uuid()` do zod 3 aceitava qualquer 8-4-4-4-12 hexadecimal; o do
 * zod 4 exige versão e variante da RFC 9562 e recusa, por exemplo,
 * `00000000-0000-0000-0000-0000000000f1` (usado nos dados de teste). Para a
 * validação continuar a mesma, os schemas usam `.guid()` (mesmo padrão do
 * zod 3). Endurecer para `.uuid()` é decisão à parte.
 */
import { z } from "zod";

type Issue = Parameters<NonNullable<NonNullable<Parameters<typeof z.config>[0]>["customError"]>>[0];

function tipoV3(v: unknown): string {
  if (v === undefined) return "undefined";
  if (v === null) return "null";
  if (typeof v === "number") return Number.isNaN(v) ? "nan" : "number";
  if (typeof v === "object") {
    if (Array.isArray(v)) return "array";
    if (v instanceof Date) return "date";
    if (v instanceof Map) return "map";
    if (v instanceof Set) return "set";
    if (typeof (v as { then?: unknown }).then === "function") return "promise";
    return "object";
  }
  return typeof v;
}

const juntar = (vals: readonly unknown[], sep = " | ") =>
  vals.map((v) => (typeof v === "string" ? `'${v}'` : String(v))).join(sep);

/** Mensagens padrão do zod 3, para os casos que o zod 4 reescreveu. */
export function mensagemPadraoZod3(iss: Issue): string | undefined {
  const i = iss as Record<string, unknown>;
  const input = i.input;
  switch (iss.code) {
    case "invalid_type": {
      if (input === undefined) return "Required";
      if (typeof input === "number" && !Number.isNaN(input) && !Number.isFinite(input)) {
        return "Number must be finite";
      }
      const esperado = i.expected === "int" ? "integer" : i.expected === "record" ? "object" : String(i.expected);
      const recebido = i.expected === "int" && typeof input === "number" ? "float" : tipoV3(input);
      return `Expected ${esperado}, received ${recebido}`;
    }
    case "invalid_value": {
      const valores = (i.values ?? []) as readonly unknown[];
      const tipoDef = (i.inst as { _zod?: { def?: { type?: string } } } | undefined)?._zod?.def?.type;
      if (tipoDef === "enum") {
        if (typeof input !== "string") {
          return input === undefined ? "Required" : `Expected ${juntar(valores)}, received ${tipoV3(input)}`;
        }
        return `Invalid enum value. Expected ${juntar(valores)}, received '${input}'`;
      }
      if (tipoDef === "literal") {
        return `Invalid literal value, expected ${JSON.stringify(valores[0])}`;
      }
      return undefined;
    }
    case "too_small":
    case "too_big": {
      const menor = iss.code === "too_small";
      const limite = menor ? i.minimum : i.maximum;
      const exato = i.exact === true;
      const inclusivo = i.inclusive !== false;
      if (i.origin === "string") {
        const rel = exato ? "exactly" : inclusivo ? (menor ? "at least" : "at most") : menor ? "over" : "under";
        return `String must contain ${rel} ${String(limite)} character(s)`;
      }
      if (i.origin === "array") {
        const rel = exato ? "exactly" : inclusivo ? (menor ? "at least" : "at most") : menor ? "more than" : "less than";
        return `Array must contain ${rel} ${String(limite)} element(s)`;
      }
      if (i.origin === "number") {
        const rel = exato
          ? "exactly equal to "
          : inclusivo
            ? menor ? "greater than or equal to " : "less than or equal to "
            : menor ? "greater than " : "less than ";
        return `Number must be ${rel}${String(limite)}`;
      }
      return undefined;
    }
    case "invalid_format": {
      switch (i.format) {
        case "regex":
          return "Invalid";
        case "guid": // `.guid()` substitui `.uuid()` do zod 3 (formato frouxo), ver nota abaixo
          return "Invalid uuid";
        case "starts_with":
          return `Invalid input: must start with "${String(i.prefix)}"`;
        case "ends_with":
          return `Invalid input: must end with "${String(i.suffix)}"`;
        case "includes":
          return `Invalid input: must include "${String(i.includes)}"`;
        default:
          return `Invalid ${String(i.format)}`;
      }
    }
    case "not_multiple_of":
      return `Number must be a multiple of ${String(i.divisor)}`;
    default:
      return undefined;
  }
}

z.config({ customError: mensagemPadraoZod3 });

/**
 * Substitui o `invalid_type_error`/`required_error` do zod 3: `invalido` vale
 * só para o erro de tipo (entrada de tipo errado, ou texto fora da lista em
 * `z.enum`), `obrigatorio` só para entrada `undefined`. Outros erros do mesmo
 * schema (`.min()`, `.int()`…) seguem com a própria mensagem. Se
 * `obrigatorio` faltar, `undefined` cai no padrão ("Required"), como no zod 3.
 */
export function msgTipo(invalido?: string, obrigatorio?: string) {
  return (iss: Issue): string | undefined => {
    if (iss.code !== "invalid_type") return undefined;
    if (iss.input === undefined) return obrigatorio;
    return invalido;
  };
}

/** Igual a `msgTipo`, para `z.enum`: valor que não é texto conta como tipo errado. */
export function msgTipoEnum(invalido?: string, obrigatorio?: string) {
  return (iss: Issue): string | undefined => {
    if (iss.code !== "invalid_value" || typeof iss.input === "string") return undefined;
    if (iss.input === undefined) return obrigatorio;
    return invalido;
  };
}

export { z };
