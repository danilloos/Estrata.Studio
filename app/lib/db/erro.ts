/**
 * Classifica um erro do Postgres/PostgREST por TIPO, não por frase.
 *
 * Cada módulo continua escolhendo a mensagem ao usuário (`translatePgError`
 * local); só a detecção do tipo mora aqui. Usa o `code` SQLSTATE quando há e
 * cai no texto da mensagem quando o chamador só tem a string.
 */
export type ErroBanco =
  | "rls"
  | "duplicado"
  | "referencia"
  | "checagem"
  | "exclusao"
  | "sessao"
  // T-250 6c: 40001 — a função pede "tente de novo" (corrida no índice único, carga ainda não sincronizada).
  | "repetir"
  // T-272 F8: SQLSTATEs customizados da trava de período de medição (migration 0174).
  | "periodo_nao_aberto"
  | "periodo_com_aplicacao_aberta"
  | "periodo_a_escolher"
  // Função do banco que ainda não existe (app novo num banco sem a migration): Postgres e serviço de dados.
  | "funcao_inexistente"
  | "outro";

/** PM001, PM002 e PM003 da migration 0174 (paridade em `lib/__tests__/aplicacao_periodo_paridade_sql.test.ts`). */
export const SQLSTATES_PERIODO = ["PM001", "PM002", "PM003"] as const;

export interface ErroBancoEntrada {
  message?: string | null;
  code?: string | null;
}

const POR_CODIGO: Readonly<Record<string, ErroBanco>> = {
  "42501": "rls",
  "23505": "duplicado",
  "23503": "referencia",
  "23514": "checagem",
  "23P01": "exclusao",
  // 28000: função do banco sem sessão (ex.: `criar_usina` sem tenant/usuário).
  "28000": "sessao",
  "40001": "repetir",
  PM001: "periodo_nao_aberto",
  PM002: "periodo_com_aplicacao_aberta",
  PM003: "periodo_a_escolher",
  "42883": "funcao_inexistente",
  PGRST202: "funcao_inexistente",
};

export function classificarErroBanco(err: ErroBancoEntrada): ErroBanco {
  const porCodigo = err.code ? POR_CODIGO[err.code] : undefined;
  if (porCodigo) return porCodigo;
  const msg = err.message ?? "";
  if (/violates row-level security policy/i.test(msg)) return "rls";
  if (/duplicate key|violates unique constraint/i.test(msg)) return "duplicado";
  if (/violates foreign key constraint/i.test(msg)) return "referencia";
  if (/violates check constraint/i.test(msg)) return "checagem";
  if (/exclusion constraint/i.test(msg)) return "exclusao";
  return "outro";
}

/** Frase por classe de erro; `padrao` vale para "outro" e para classe sem frase. */
export type MensagensErroBanco = Partial<Record<Exclude<ErroBanco, "outro">, string>> & {
  padrao: string;
};

/** O módulo escolhe a frase; a classe vem de `classificarErroBanco` (SQLSTATE). */
export function mensagemErroBanco(
  err: ErroBancoEntrada | null | undefined,
  mensagens: MensagensErroBanco
): string {
  const tipo = classificarErroBanco(err ?? {});
  return (tipo === "outro" ? undefined : mensagens[tipo]) ?? mensagens.padrao;
}
