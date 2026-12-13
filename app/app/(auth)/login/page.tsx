import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase-server";
import { getActiveObraId } from "@/lib/auth";
import { proximoCaminhoSeguro } from "@/lib/domain/obra/escolha";
import { MOTIVO_INATIVIDADE } from "@/lib/session-timeout";
import { LoginScene } from "./LoginScene";

/**
 * (auth)/login — T-07 / T-O0 / T-207.
 *
 * Server Component que só renderiza o formulário para quem NÃO tem sessão.
 * Usuário logado nunca vê o login:
 *   - com obra ativa e sem ?stage=picker → redirect `next` ou /home
 *   - sem obra ativa OU ?stage=picker → redirect /obras (escolha de obra),
 *     levando `next` quando houver (middleware também cobre)
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; next?: string; motivo?: string; conta?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    const activeObra = await getActiveObraId();
    if (activeObra && params.stage !== "picker") {
      redirect(proximoCaminhoSeguro(params.next));
    }
    redirect(`/obras${params.next ? `?next=${encodeURIComponent(params.next)}` : ""}`);
  }

  return (
    <LoginScene
      nextPath={params.next ?? "/home"}
      expiradoPorInatividade={params.motivo === MOTIVO_INATIVIDADE}
      contaCancelada={params.conta === "cancelada"}
    />
  );
}
