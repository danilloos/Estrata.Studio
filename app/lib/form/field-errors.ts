/**
 * Erros de campo a partir de issues do zod — T-116 (2026-09-04).
 *
 * Extraído de 15 cópias espalhadas por `actions.ts`. A medição achou **três
 * primitivas genuinamente distintas** (não uma só copiada 15×):
 *
 * 1. `fieldErrorsFrom(issues)` — chave = `path.join(".")`, cobre campo
 *    aninhado (`itens.0.massa`). 4 callers.
 * 2. `fieldErrorsOf({ issues })` — chave = `path[0]`, só o campo raiz.
 *    5 callers.
 * 3. `erroDeCampo(e)` — recebe `unknown` (o throw do zod), devolve o
 *    `ActionState` de erro pronto. 6 callers, que diferiam **apenas no tipo
 *    de retorno anotado** — resolvido com generic.
 *
 * (1) e (2) NÃO foram unificadas: `join(".")` e `path[0]` divergem em campo
 * aninhado, e trocar um pelo outro mudaria silenciosamente qual mensagem
 * aparece em qual input.
 */

/** Issue do zod, na forma mínima que estes helpers consomem. */
interface ZodIssueLike {
  path: ReadonlyArray<string | number>;
  message: string;
}

/**
 * Chave = caminho completo (`"itens.0.massa"`). Primeiro erro por campo vence.
 */
export function fieldErrorsFrom(
  issues: ReadonlyArray<ZodIssueLike>
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.join(".");
    if (key && !fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}

/**
 * Chave = campo raiz (`path[0]`). Último erro por campo vence.
 */
export function fieldErrorsOf(error: {
  issues: Array<ZodIssueLike>;
}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    if (issue.path[0]) out[issue.path[0] as string] = issue.message;
  }
  return out;
}

/**
 * Chave = campo raiz (`path[0]`). **Primeiro** erro por campo vence (T-217:
 * era o laço `if (key && !fieldErrors[key])` copiado em 10 `actions.ts`).
 */
export function fieldErrorsFirstOf(
  issues: ReadonlyArray<ZodIssueLike>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path[0]?.toString();
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

/**
 * Converte o throw do zod no `ActionState` de erro do módulo.
 *
 * O generic `T` preserva o tipo de retorno que cada caller anotava à mão
 * (`PerfilActionState`, `JazidaActionState`, …) — o shape retornado é o
 * mesmo em todos: `{ ok: false, error, fieldErrors? }`.
 *
 * `e` que não for erro do zod (sem `.issues`) cai no genérico "Dados
 * inválidos." sem `fieldErrors` — mesmo comportamento das cópias originais.
 */
export function erroDeCampo<
  T extends { ok: boolean; error?: string; fieldErrors?: Record<string, string> },
>(e: unknown): T {
  const zod = e as { issues?: ZodIssueLike[] };
  if (!zod?.issues) return { ok: false, error: "Dados inválidos." } as T;
  const fieldErrors: Record<string, string> = {};
  for (const issue of zod.issues) {
    fieldErrors[String(issue.path[0] ?? "_")] = issue.message;
  }
  return { ok: false, error: "Verifique os campos.", fieldErrors } as T;
}

/**
 * Mensagem de um campo de formulário RHF: o erro do cliente (zodResolver)
 * vence; senão, o `fieldErrors` devolvido pela Server Action. T-217: era o
 * `function fieldError(name)` copiado em 14 form panels.
 */
export function mensagemDeCampo(
  clientErrors: object,
  state: { ok: boolean; fieldErrors?: Record<string, string> } | null | undefined,
  name: string
): string | undefined {
  const client = (clientErrors as Record<string, { message?: unknown } | undefined>)[name]?.message;
  if (typeof client === "string" && client) return client;
  if (state && !state.ok && state.fieldErrors) return state.fieldErrors[name];
  return undefined;
}
