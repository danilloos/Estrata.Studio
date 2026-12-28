import { notFound, redirect } from "next/navigation";
import { getAdminContext, getPrazoContestacao, getPrazoNcAutomatica, getTenantById } from "@/lib/admin/queries";
import { TenantFormPanel } from "./TenantFormPanel";

export default async function AdminClienteDetalhePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const ctx = await getAdminContext();
  if (!ctx?.isPlatformAdmin) redirect("/admin");

  const tenant = await getTenantById(params.id);
  if (!tenant) notFound();
  const [prazoNc, prazoContestacao] = await Promise.all([getPrazoNcAutomatica(tenant.id), getPrazoContestacao(tenant.id)]);

  return (
    <div>
      <h1 className="font-display text-app-h1 text-forest-ink">
        {tenant.nome}
      </h1>
      <p className="mt-1 font-mono text-app-cell text-mist">{tenant.slug}</p>

      <div className="mt-6">
        <TenantFormPanel
          tenant={tenant}
          isOwnTenant={tenant.id === ctx.tenantId}
          prazoNcAutomaticaDias={prazoNc}
          prazoContestacaoDias={prazoContestacao}
          podeEditarPrazoNc={ctx.isTenantAdmin && tenant.id === ctx.tenantId}
        />
      </div>
    </div>
  );
}
