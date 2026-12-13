import { redirect } from "next/navigation";
import { PainelGeral } from "@/components/obras/PainelGeral";
import { carregarObrasParaEscolha } from "@/lib/obra/escolha_queries";
import { carregarMarca, podeVerPainel } from "@/lib/obra/marca_queries";
import { carregarContagemFichas } from "@/lib/obra/painel_queries";
import { carregarContagemCamadas } from "@/lib/obra/pontos_queries";

/**
 * /painel — dashboard geral do cliente (T-210, SPECS §Home-Obras §14).
 * Fica em `(obras)`: exige sessão, não obra ativa. Só admin do cliente e
 * Master Admin com cliente assumido; os demais voltam para `/obras`.
 */
export default async function PainelPage() {
  if (!(await podeVerPainel())) redirect("/obras");
  const [obras, marca, contagemCamadas] = await Promise.all([
    carregarObrasParaEscolha(), carregarMarca(), carregarContagemCamadas(),
  ]);
  if (obras === null) redirect("/login?next=/painel");

  const fichas = await carregarContagemFichas([...new Set(obras.map((o) => o.projeto_id))]);
  return (
    <PainelGeral
      marca={marca}
      obras={obras}
      fichas={fichas ?? []}
      fichasIndisponiveis={fichas === null}
      contagemCamadas={contagemCamadas}
    />
  );
}
