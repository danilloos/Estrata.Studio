import { notFound } from "next/navigation";
import { getPrazoContestacao, getPrazoNcAutomatica, getTenantById, requireAdmin } from "@/lib/admin/queries";
import { autorizar, podeAdministrarCliente } from "@/lib/auth";
import { listarCnpjAceitos } from "@/lib/cnpj_aceito/queries";
import { TenantFormPanel } from "../clientes/[id]/TenantFormPanel";
import { CnpjAceitos } from "./CnpjAceitos";

export const metadata = { title: "Minha empresa — Administração" };

/**
 * `/admin/minha-empresa` (DECISÃO-414): o administrador do cliente cuida do cadastro da própria empresa. É o
 * formulário de Concessões sem o que é da plataforma; o cliente sai da sessão, nunca do endereço.
 */
export default async function AdminMinhaEmpresaPage() {
  const ctx = await requireAdmin();
  const tenant = ctx.tenantId ? await getTenantById(ctx.tenantId) : null;
  if (!tenant) notFound();
  const [prazoNc, prazoContestacao, cnpjAceitos] = await Promise.all([
    getPrazoNcAutomatica(tenant.id),
    getPrazoContestacao(tenant.id),
    listarCnpjAceitos(),
  ]);

  return (
    <div>
      <h1 className="font-display text-app-h1 text-forest-ink">Minha empresa</h1>
      <p className="mt-1 max-w-2xl text-app-body text-lichen">
        Cadastro, logos e cor de {tenant.nome}. O que você muda aqui vale para todos os usuários da empresa e sai nos
        próximos relatórios e e-mails.
      </p>
      <div className="mt-6">
        <TenantFormPanel tenant={tenant} isOwnTenant soEmpresa prazoNcAutomaticaDias={prazoNc} prazoContestacaoDias={prazoContestacao} podeEditarPrazoNc={ctx.isTenantAdmin} />
      </div>
      <CnpjAceitos linhas={cnpjAceitos} podeEditar={podeAdministrarCliente(await autorizar())} />
    </div>
  );
}
