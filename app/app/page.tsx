import { redirect } from "next/navigation";
import { getActiveObraId, listAccessibleObras } from "@/lib/auth";
import { telaDeEntrada } from "@/lib/nav";

/**
 * Página raiz: nunca mostra nada, só leva à tela de entrada do papel na obra ativa.
 * O middleware já mandou quem não entrou para /login e quem não tem obra ativa para /obras.
 * Leitura que falha cai em /home, que trata sessão e obra por conta própria.
 *
 * A antiga swatch page vive em `/dev/swatch`, para validação visual de devs.
 */
export default async function RootPage() {
  const [obras, ativa] = await Promise.all([listAccessibleObras(), getActiveObraId()]).catch(() => [null, null] as const);
  redirect(telaDeEntrada(obras?.find((o) => o.id === ativa)?.role));
}
