import { listTiposObraCliente } from "@/lib/malha/queries";
import { GestaoTiposObra } from "../implantacao/GestaoTiposObra";

/**
 * `/admin/tipos-obra` — gestão dos tipos de obra do cliente (T-169 f6,
 * §3.3): criar também existe dentro do wizard ("+ novo tipo" no painel da
 * obra); esta listagem é o lugar de renomear e arquivar sem abrir a
 * implantação. Leitura pela RLS do tenant (o que não é do tenant nem aparece).
 */
export default async function TiposObraPage() {
  const tipos = await listTiposObraCliente();

  return (
    <div>
      <header>
        <div className="pill-category inline-block">Administração</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Tipos de obra do cliente</h1>
      </header>
      <div className="mt-6">
        <GestaoTiposObra tipos={tipos} />
      </div>
    </div>
  );
}
