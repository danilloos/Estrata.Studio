import { redirect } from "next/navigation";
import { PAPEL_LABORATORIO } from "@/lib/admin/schema";
import { requireUser, getActiveObraId, ehSoLaboratorio } from "@/lib/auth";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import { montarContextoShell } from "@/lib/shell/contexto";
import { Shell } from "@/components/shell/Shell";
import { AcentoDoCliente } from "@/components/shell/AcentoDoCliente";
import { ConnectivityPortal } from "@/components/ui/ConnectivityPortal";

/** Mesma razão do layout `(operacao)` (T-56): nada aqui é estático. */
export const dynamic = "force-dynamic";

/**
 * Layout (concessao) — T-281 J2 (DECISÃO-128). Telas que valem pela CONCESSÃO do registro e abrem
 * sem obra ativa (hoje, a página do furo de sondagem). Faz o mesmo que `(operacao)` (login, aceite
 * dos Termos, contexto do Master Admin, o mesmo Shell), só que a obra ativa é opcional: sem cookie,
 * ou com cookie de obra que o usuário não alcança mais, o Shell abre sem obra.
 * Cada página decide a escrita pela própria concessão (`podeEscreverConcessao`).
 * Quem é só laboratório (0245: conferir um envio) vê o menu e a barra do papel dele, sempre sem obra.
 */
export default async function ConcessaoLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [soLaboratorio, cookie] = await Promise.all([ehSoLaboratorio(), getActiveObraId()]);
  const cookieObraId = soLaboratorio ? null : cookie;

  const ctx = await (soLaboratorio ? montarContextoShell(user, null, PAPEL_LABORATORIO) : montarContextoShell(user, cookieObraId));
  if (ctx.precisaAceitar) redirect("/aceite");

  const obraId = ctx.obraAcessivel ? cookieObraId : null;

  return (
    <Shell sidebar={ctx.sidebar} topbar={ctx.topbar}>
      <AcentoDoCliente cor={ctx.corAcento} />
      <PodeEscreverProvider podeEscrever={obraId !== null && ctx.escreve}>{children}</PodeEscreverProvider>
      <ConnectivityPortal origem={obraId ? { obraId, userId: user.id } : undefined} clienteId={ctx.clienteId} />
    </Shell>
  );
}
