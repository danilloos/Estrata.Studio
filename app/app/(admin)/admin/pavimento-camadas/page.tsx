import { listCamadaTiposAdmin } from "@/lib/pavimento/queries";
import { PavimentoCamadaTipoPanel } from "./PavimentoCamadaTipoPanel";

export default async function AdminPavimentoCamadasPage() {
  const rows = await listCamadaTiposAdmin();

  return (
    <div>
      <div className="pill-category inline-block">Dimensionamento</div>
      <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">
        Catálogo de camadas de pavimento
      </h1>
      <p className="mt-1 text-app-body text-lichen max-w-2xl">
        Tipos de camada disponíveis no form de Dimensionamento (T-68). Catálogo fechado por
        grupo — desative em vez de excluir tipos já usados em registros existentes.
      </p>

      <div className="mt-6">
        <PavimentoCamadaTipoPanel rows={rows} />
      </div>
    </div>
  );
}
