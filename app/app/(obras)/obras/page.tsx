import { redirect } from "next/navigation";
import { EscolhaObraPainel } from "@/components/obras/EscolhaObraPainel";
import { autorizar, ehSoLaboratorio, podeAdministrar, getActiveObraId } from "@/lib/auth";
import { proximoCaminhoSeguro } from "@/lib/domain/obra/escolha";
import { carregarNiveisParaEscolha, carregarObrasParaEscolha } from "@/lib/obra/escolha_queries";
import { carregarPontosMateriais } from "@/lib/obra/pontos_queries";
import { carregarMarca, podeVerPainel } from "@/lib/obra/marca_queries";
import { createServerClient } from "@/lib/supabase-server";

/**
 * /obras — escolha de obra em dashboard com mapa (T-207, SPECS §Home-Obras).
 * Substitui o seletor de obras do login.
 */
export default async function ObrasPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; vista?: string }>;
}) {
  const { next, vista } = await searchParams;
  // 0227: o laboratório não escolhe obra (não é membro da concessão): a entrada dele é a lista de fichas.
  if (await ehSoLaboratorio()) redirect("/fichas");
  const obras = await carregarObrasParaEscolha();
  if (obras === null) redirect("/login?next=/obras");

  // Sem obra nenhuma o papel por obra não existe: vale o admin do tenant.
  const podeConfigurar =
    obras.length === 0 ? podeAdministrar(await autorizar()) : obras.some((o) => o.role === "admin");

  // Link compartilhado com a vista de materiais pinta sem uma 2ª ida ao servidor (T-212).
  const [{ data: { user } }, obraAtivaId, marca, verPainel, pontosIniciais, niveis] = await Promise.all([
    (await createServerClient()).auth.getUser(),
    getActiveObraId(),
    carregarMarca(),
    podeVerPainel(),
    vista === "materiais" ? carregarPontosMateriais() : Promise.resolve(undefined),
    // Um objeto por requisição: `agruparNiveis` guarda cache por identidade.
    carregarNiveisParaEscolha([...new Set(obras.map((o) => o.projeto_id))]),
  ]);
  const ativa = obras.find((o) => o.id === obraAtivaId);

  return (
    <EscolhaObraPainel
      obras={obras}
      niveis={niveis}
      nextPath={proximoCaminhoSeguro(next)}
      podeConfigurar={podeConfigurar}
      userEmail={user?.email ?? null}
      userId={user?.id ?? null}
      obraAtiva={ativa ? { id: ativa.id, projeto_id: ativa.projeto_id } : null}
      pontosIniciais={pontosIniciais}
      marca={marca}
      podeVerPainel={verPainel}
    />
  );
}
