import type { FichaVersaoRow } from "./schema";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Quem alterou a versão, para a tela (T-248 c). `alterado_por` é o id do usuário: nunca vai para a tela.
 * Sem nome resolvido, vale o texto que não é id (e-mail de conta externa) ou o traço.
 */
export function autorDaVersao(v: Pick<FichaVersaoRow, "alterado_por" | "alterado_por_nome">): string {
  if (v.alterado_por_nome) return v.alterado_por_nome;
  if (v.alterado_por && !UUID.test(v.alterado_por)) return v.alterado_por;
  return "—";
}
