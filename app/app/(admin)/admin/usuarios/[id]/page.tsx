import { notFound } from "next/navigation";
import { getAdminContext, getUsuarioById, listProjetos } from "@/lib/admin/queries";
import { podeAdministrar, podeAdministrarCliente } from "@/lib/auth";
import { listarEmpresas, obterVinculoEmpresa } from "@/lib/contratos/queries";
import type { Empresa } from "@/lib/contratos/schema";
import { listLaboratorios } from "@/lib/laboratorio/queries";
import { EmpresaDoUsuario } from "./EmpresaDoUsuario";
import { UsuarioFormPanel } from "./UsuarioFormPanel";

export default async function AdminUsuarioDetalhePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const [ctx, usuario, projetos, laboratorios] = await Promise.all([
    getAdminContext(),
    getUsuarioById(params.id),
    listProjetos(),
    listLaboratorios(),
  ]);
  if (!usuario) notFound();

  // Empresa da pessoa (0270). Falha de leitura mostra o aviso no lugar do cartão; o resto da tela segue.
  let empresa: { empresas: Empresa[]; atual: Awaited<ReturnType<typeof obterVinculoEmpresa>> } | null = null;
  try {
    const [empresas, atual] = await Promise.all([listarEmpresas(), obterVinculoEmpresa(usuario.id)]);
    empresa = { empresas, atual };
  } catch {
    empresa = null;
  }

  return (
    <div>
      <h1 className="wrap-anywhere font-display text-app-h1 text-forest-ink">
        {usuario.nome ?? usuario.email ?? "Usuário"}
      </h1>

      <div className="mt-6">
        <UsuarioFormPanel
          usuario={usuario}
          projetos={projetos.map((p) => ({ id: p.id, nome: p.nome }))}
          laboratorios={laboratorios.map((l) => ({ id: l.id, nome: l.nome, ativo: l.ativo }))}
          ehVoceMesmo={usuario.id === ctx?.userId}
          podeAdministrar={podeAdministrar(ctx)}
        />
      </div>

      <div className="mt-6">
        {empresa ? (
          <EmpresaDoUsuario userId={usuario.id} empresas={empresa.empresas} atual={empresa.atual} podeAdministrar={podeAdministrarCliente(ctx)} />
        ) : (
          <p role="alert" className="text-app-body text-status-block-text">
            Não foi possível ler a empresa da pessoa. Recarregue a página; se continuar, avise o suporte.
          </p>
        )}
      </div>
    </div>
  );
}
