import { redirect } from "next/navigation";
import { getPlatformContexto, listClientesComMarca } from "@/lib/platform/queries";
import { EscolhaCliente } from "./EscolhaCliente";

/**
 * `/clientes` — escolha de cliente do Master Admin depois do login (T-209).
 * Quem não é Master Admin é mandado para a escolha de obra.
 */
export default async function ClientesPage() {
  const pc = await getPlatformContexto();
  if (!pc?.isPlatformAdmin) redirect("/obras");

  const clientes = await listClientesComMarca();
  return <EscolhaCliente origemId={pc.origem.id} ultimoId={pc.ultimoId} clientes={clientes} />;
}
