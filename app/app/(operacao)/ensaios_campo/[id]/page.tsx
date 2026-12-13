import { getLimiteEfetivo } from "@/lib/limite_aceite/queries";
import { notFound } from "next/navigation";
import { requireActiveObra } from "@/lib/auth";
import { getEnsaioCampoById } from "@/lib/ensaio_campo/queries";
import { EnsaioCampoDetalhe } from "./EnsaioCampoDetalhe";

/**
 * Tela — Detalhe do Ensaio de Campo (T-30).
 *
 * Server Component que busca ensaio_campo por id (RLS filtra por tenant+obra
 * automaticamente via policy `ensaio_campo_select` — migration 0021). Se o
 * ensaio não existe ou não é acessível pelo usuário, `notFound()` devolve
 * **404 real** — espelhando T-12 (NF-e Detalhe), T-16 (Lote Detalhe).
 */
export default async function EnsaioCampoDetalhePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const obraId = await requireActiveObra();
  const { id } = params;

  const ensaio = await getEnsaioCampoById(id, obraId);

  // 404 real — RLS já filtrou; null significa "não existe OU não acessível".
  if (!ensaio) {
    notFound();
  }

  const limiteGc = await getLimiteEfetivo(obraId, "meta_gc");
  return <EnsaioCampoDetalhe ensaio={ensaio} metaGc={limiteGc.min_percent} />;
}
