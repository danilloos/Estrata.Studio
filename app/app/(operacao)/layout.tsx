import { redirect } from "next/navigation";
import { requireUser, requireActiveObra } from "@/lib/auth";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import { montarContextoShell } from "@/lib/shell/contexto";
import { Shell } from "@/components/shell/Shell";
import { ConnectivityPortal } from "@/components/ui/ConnectivityPortal";

/**
 * T-56 (2026-08-13): força todas as rotas filhas de `(operacao)` a serem
 * dinâmicas (render-on-request). Sem isso, Next.js tenta SSG e falha em
 * build porque env vars do dashboard Render só existem em runtime.
 */
export const dynamic = "force-dynamic";

/**
 * Layout (operacao) — Shell operacional (T-08 / T-O0 + rework shell
 * 2026-08-23). Exige obra ativa. T-281 J2: o contexto do Shell saiu para
 * `lib/shell/contexto.ts`, que o layout `(concessao)` (obra opcional) também usa.
 */
export default async function OperacaoLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // `requireUser` e `requireActiveObra` ficam em série: redirecionam (login, escolha de obra)
  // e o resto só faz sentido com os dois resolvidos.
  const user = await requireUser();
  const activeObraId = await requireActiveObra();

  const ctx = await montarContextoShell(user, activeObraId);
  if (ctx.precisaAceitar) redirect("/aceite");

  return (
    <Shell accentVars={ctx.accentVars} sidebar={ctx.sidebar} topbar={ctx.topbar}>
      <PodeEscreverProvider podeEscrever={ctx.escreve}>{children}</PodeEscreverProvider>
      {/* T-60: overlay de conectividade + fila offline (SW, pendências, conflitos) */}
      <ConnectivityPortal origem={{ obraId: activeObraId, userId: user.id }} clienteId={ctx.clienteId} />
    </Shell>
  );
}
