/**
 * Nome do cookie de obra ativa, isolado num módulo sem dependências.
 *
 * `lib/auth.ts` puxa `next/headers`, `next/navigation` e o logger (pino) —
 * nada disso pode entrar no bundle do middleware (edge runtime). O middleware
 * precisa só da string, então ela mora aqui e `lib/auth.ts` a reexporta para
 * não quebrar os imports existentes.
 */
export const ACTIVE_OBRA_COOKIE = "pavicycle_obra_id";

/**
 * Cliente assumido do Master Admin, por navegador (T-209b, SPECS §Master-Admin
 * §12). O app o repassa ao Data API como `X-Cliente-Assumido`.
 */
export const CLIENTE_ASSUMIDO_COOKIE = "pavicycle_cliente_assumido";
