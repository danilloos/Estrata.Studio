import { redirect } from "next/navigation";
import { getAdminContext, listTenants } from "@/lib/admin/queries";
import { TenantsTable } from "./TenantsTable";
import { NovoTenantPanel } from "./NovoTenantPanel";

/**
 * `/admin/clientes` — listagem de concessões. Só platform_admin: a query
 * (`listTenants`) já devolve `[]` para quem não é, mas a rota redireciona em
 * vez de mostrar uma tabela vazia sem explicação.
 */
export default async function AdminClientesPage() {
  const ctx = await getAdminContext();
  if (!ctx?.isPlatformAdmin) redirect("/admin");

  const tenants = await listTenants();

  return (
    <div>
      {/* T-165 f3: pílula de cadastro no canto superior direito, mesmo
          padrão das demais telas; o painel abre flutuante. */}
      <header className="flex items-start justify-between gap-4">
        <div>
        <div className="pill-category inline-block">Concessões</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">
          Clientes da plataforma
        </h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Acento do tenant nunca vira cor de dado, status, nem CTA — o botão
          preenchido é sempre Forest Ink. Editar a cor recalibra a rampa
          automaticamente.
        </p>
        </div>
        <NovoTenantPanel />
      </header>

      <div className="mt-6">
        <TenantsTable rows={tenants} />
      </div>
    </div>
  );
}
