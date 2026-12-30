import { notFound } from "next/navigation";
import { getAdminContext, getUsuarioById, listProjetos } from "@/lib/admin/queries";
import { podeAdministrar } from "@/lib/auth";
import { listLaboratorios } from "@/lib/laboratorio/queries";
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
    </div>
  );
}
