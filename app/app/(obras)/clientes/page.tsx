import { redirect } from "next/navigation";
import { getPlatformContexto, listClientesComMarca } from "@/lib/platform/queries";
import { proximoCaminhoSeguro } from "@/lib/domain/obra/escolha";
import { EscolhaCliente } from "./EscolhaCliente";

/**
 * `/clientes` — escolha de cliente do Master Admin depois do login (T-209).
 * Quem não é Master Admin é mandado para a escolha de obra.
 */
export default async function ClientesPage({
  searchParams,
}: {
  searchParams?: Promise<{ next?: string }>;
} = {}) {
  const pc = await getPlatformContexto();
  if (!pc?.isPlatformAdmin) redirect("/obras");

  const clientes = await listClientesComMarca();
  // O `next` do login só segue se for caminho interno; a escolha do cliente continua obrigatória.
  const next = (await searchParams)?.next;
  const proximo = next && proximoCaminhoSeguro(next) === next ? next : undefined;
  return <EscolhaCliente origemId={pc.origem.id} ultimoId={pc.ultimoId} clientes={clientes} proximo={proximo} />;
}
