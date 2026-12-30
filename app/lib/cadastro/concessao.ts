import { z } from "@/lib/zod";

/**
 * Concessão da página do cadastro: a pedida em `?concessao=<id>` (só vale a que a RLS entregou); sem pedido, a única
 * que existe; senão nenhuma (a página pede para escolher). Usada pelas duas abas do Cadastro Rodoviário.
 */
export function escolherConcessao<T extends { id: string }>(concessoes: readonly T[], pedida: string | undefined): T | null {
  const pedido = z.string().guid().safeParse(pedida).success ? concessoes.find((c) => c.id === pedida) : undefined;
  return pedido ?? (concessoes.length === 1 ? concessoes[0] : null);
}
