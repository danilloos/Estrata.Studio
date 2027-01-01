import { redirect } from "next/navigation";
import { getAdminContext } from "@/lib/admin/queries";
import { listLigantesCatalogo, listMateriaisPetreos } from "@/lib/insumo/queries";
import { InsumosPanel } from "./InsumosPanel";

/**
 * `/admin/insumos` (T-91) — catálogos canônicos de insumo: ligantes/emulsões
 * (nomenclatura ANP) + materiais pétreos (a densidade fica em `/densidades`). Só
 * platform_admin — mesmo guard de `/admin/clientes`.
 */
export default async function AdminInsumosPage() {
  const ctx = await getAdminContext();
  if (!ctx?.isPlatformAdmin) redirect("/admin");

  const [ligantes, petreos] = await Promise.all([
    listLigantesCatalogo(),
    listMateriaisPetreos(),
  ]);

  return (
    <div>
      <h1 className="font-display text-app-h1 text-forest-ink">
        Insumos padrão
      </h1>
      <p className="mt-1 text-app-body text-lichen max-w-2xl">
        Nome padronizado evita grafia divergente que atrapalha filtro e
        consolidação de dados (ex.: cálculo de estoque). Ligantes/emulsões
        seguem a nomenclatura oficial ANP. A densidade dos materiais pétreos
        fica na tela Densidades de cada obra.
      </p>

      <div className="mt-6">
        <InsumosPanel ligantesIniciais={ligantes} petreosIniciais={petreos} />
      </div>
    </div>
  );
}
