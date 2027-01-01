/**
 * Tela — Detalhe de Fresagem (Fase 2, plano dos 5 módulos).
 */

import { notFound } from "next/navigation";
import { requireUser, requireActiveObra } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import { quemCancela, resolveUserContext } from "@/lib/auth";
import { getFresagemById } from "@/lib/fresagem/queries";
import { listVersoesRestauraveis } from "@/lib/auditoria/queries";
import { FresagemDetalhe } from "./FresagemDetalhe";

export default async function FresagemDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const obraId = await requireActiveObra();
  const { id } = await params;

  const fresagem = await getFresagemById(id, obraId);
  if (!fresagem) notFound();

  const supabase = await createServerClient();
  const [userCtx, versoes, podeCancelar] = await Promise.all([
    resolveUserContext(supabase, user.id, obraId),
    listVersoesRestauraveis("fresagem_registro", id),
    quemCancela(obraId),
  ]);

  return (
    <FresagemDetalhe
      fresagem={fresagem}
      versoes={versoes}
      podeRestaurar={!fresagem.cancelado_em && (userCtx.is_tenant_admin || userCtx.is_gestor_obra)}
      podeCancelar={!fresagem.cancelado_em && podeCancelar(fresagem.criado_por)}
    />
  );
}
