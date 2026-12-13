import type { Resolver, FieldValues } from "react-hook-form";
import type { ZodType } from "zod";

/**
 * Resolver RHF↔zod genérico (T-11.1).
 *
 * Evita depender de `@hookform/resolvers` (não instalado). Wrapper simples
 * que adapta `safeParse` ao contrato `Resolver<T>` do RHF 7.52.
 *
 * Em RHF 7.52 `ResolverResult` é uma união discriminada — quando há errors,
 * `values` deve ser `{}` (não `TFieldValues`). O cast final evita brigar
 * com a união sem perder type-safety no caller.
 *
 * Assinatura: usa `ZodType<T, any, any>` (em vez de `ZodSchema<T>`) para
 * desacoplar Input de Output. Esquemas com `.refine(predicate)` que afina o
 * tipo via type guard (ex.: ENSAIO_FORM_SCHEMA em familia/etapa/ref_tipo)
 * têm Input ≠ Output; com `ZodSchema<T>` o TypeScript conflita Input com
 * Output em T, escolhendo o mais permissivo (string) e quebrando o match
 * com `useForm<EnsaioFormValues>`. Com `ZodType<T, any, any>`, T reflete o
 * Output, que é o que chega em `parsed.data`.
 *
 * Uso:
 *   const resolver = zodResolver(MySchema);
 *   useForm<MyType>({ resolver, defaultValues: {...} });
 *
 * Extraído de `NfeFormPanel.tsx` para reaproveitamento em T-15/T-23/T-24/
 * T-27/T-34 (formulários de lote, ensaio, etc.).
 */
export function zodResolver<T extends FieldValues>(
  schema: ZodType<T, any, any>
): Resolver<T> {
  return async (values) => {
    const parsed = schema.safeParse(values);
    if (parsed.success) {
      return { values: parsed.data, errors: {} } as ReturnType<
        Resolver<T>
      > extends infer R
        ? R
        : never;
    }
    const errors: Record<string, { message: string; type: string }> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string" && !errors[key]) {
        errors[key] = { message: issue.message, type: issue.code };
      }
    }
    return { values: {}, errors } as ReturnType<
      Resolver<T>
    > extends infer R
      ? R
      : never;
  };
}
