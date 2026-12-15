/**
 * Ponto único de importação do zod.
 *
 * Aqui mora o mapa central de mensagens padrão, em português do Brasil: o
 * texto que o zod escreveria em inglês ("Required", "Number must be…") chega
 * ao usuário no formulário e na resposta da action. `mensagemPadraoPt` devolve
 * uma frase curta que diz o que fazer. Mensagem explícita no schema
 * (`.min(1, "…")`, `{ error: … }`) continua valendo antes deste mapa.
 *
 * Todo arquivo que usa `z` como valor importa daqui, não de "zod" (guarda em
 * `__tests__/zod_import_guard.test.ts`): `z.config` roda uma vez, na primeira
 * carga deste módulo, e vale igual no servidor (actions) e no navegador
 * (`zodResolver` só chama `safeParse` do schema, que já nasceu com o mapa).
 *
 * UUID: o `.uuid()` do zod 3 aceitava qualquer 8-4-4-4-12 hexadecimal; o do
 * zod 4 exige versão e variante da RFC 9562 e recusa, por exemplo,
 * `00000000-0000-0000-0000-0000000000f1` (usado nos dados de teste). Para a
 * validação continuar a mesma, os schemas usam `.guid()` (mesmo padrão do
 * zod 3). Endurecer para `.uuid()` é decisão à parte.
 */
import { z } from "zod";
import { formatDecimalAte } from "./domain/format";

type Issue = Parameters<NonNullable<NonNullable<Parameters<typeof z.config>[0]>["customError"]>>[0];

/** "1 caractere", "2 caracteres". */
const qtd = (n: unknown, singular: string, plural: string) => `${String(n)} ${Number(n) === 1 ? singular : plural}`;

/** Número com vírgula decimal e ponto de milhar: 2.5 → "2,5", 1500 → "1.500". */
const num = (n: unknown) => formatDecimalAte(Number(n), 6);

/** Mensagens padrão em português para todos os tipos de erro do zod 4. */
export function mensagemPadraoPt(iss: Issue): string | undefined {
  const i = iss as Record<string, unknown>;
  const input = i.input;
  switch (iss.code) {
    case "invalid_type": {
      if (input === undefined || input === null) return "Preencha este campo.";
      switch (i.expected) {
        case "string":
          return "Informe um texto.";
        case "number":
        case "bigint":
          return "Informe um número.";
        case "int":
          return typeof input === "number" && Number.isFinite(input) ? "Informe um número inteiro." : "Informe um número.";
        case "boolean":
          return "Escolha sim ou não.";
        case "array":
        case "set":
          return "Informe uma lista.";
        case "date":
          return "Informe uma data válida.";
        default:
          return "Dados inválidos.";
      }
    }
    case "invalid_value":
      return (i.values as readonly unknown[] | undefined)?.length === 1 ? "Valor inválido." : "Escolha uma das opções.";
    case "too_small":
    case "too_big": {
      const menor = iss.code === "too_small";
      const limite = menor ? i.minimum : i.maximum;
      const exato = i.exact === true;
      const inclusivo = i.inclusive !== false;
      if (i.origin === "string") {
        if (exato) return `Use exatamente ${qtd(limite, "caractere", "caracteres")}.`;
        if (menor && Number(limite) === 1 && inclusivo) return "Preencha este campo.";
        return `Use ${menor ? "pelo menos" : "no máximo"} ${qtd(limite, "caractere", "caracteres")}.`;
      }
      if (i.origin === "array" || i.origin === "set") {
        if (exato) return `Informe exatamente ${qtd(limite, "item", "itens")}.`;
        return menor ? `Inclua pelo menos ${qtd(limite, "item", "itens")}.` : `Use no máximo ${qtd(limite, "item", "itens")}.`;
      }
      if (i.origin === "number" || i.origin === "int" || i.origin === "bigint") {
        if (exato) return `O valor deve ser ${num(limite)}.`;
        if (inclusivo) return `O valor deve ser ${menor ? "no mínimo" : "no máximo"} ${num(limite)}.`;
        return `O valor deve ser ${menor ? "maior" : "menor"} que ${num(limite)}.`;
      }
      return "Valor fora do limite permitido.";
    }
    case "invalid_format": {
      switch (i.format) {
        case "email":
          return "Informe um e-mail válido.";
        case "url":
          return "Informe um endereço válido, começando com http.";
        case "guid":
        case "uuid":
          return "Identificador inválido.";
        case "datetime":
          return "Informe data e hora válidas.";
        case "date":
          return "Informe uma data válida.";
        case "time":
          return "Informe um horário válido.";
        case "starts_with":
          return `O texto deve começar com "${String(i.prefix)}".`;
        case "ends_with":
          return `O texto deve terminar com "${String(i.suffix)}".`;
        case "includes":
          return `O texto deve conter "${String(i.includes)}".`;
        default:
          return "Formato inválido.";
      }
    }
    case "not_multiple_of":
      return `O valor deve ser múltiplo de ${num(i.divisor)}.`;
    default:
      return "Valor inválido.";
  }
}

z.config({ customError: mensagemPadraoPt });

/**
 * `msgTipo` vale só para o erro de tipo (entrada de tipo errado, ou texto fora
 * da lista em `z.enum`), `obrigatorio` só para entrada `undefined`. Outros
 * erros do mesmo schema (`.min()`, `.int()`…) seguem com a própria mensagem.
 * Se `obrigatorio` faltar, `undefined` cai no padrão ("Preencha este campo.").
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
