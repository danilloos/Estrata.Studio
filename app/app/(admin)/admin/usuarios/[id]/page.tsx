import { notFound } from "next/navigation";
import { getAdminContext, getUsuarioById, listProjetos } from "@/lib/admin/queries";
import { podeAdministrar } from "@/lib/auth";
import { UsuarioFormPanel } from "./UsuarioFormPanel";

export default async function AdminUsuarioDetalhePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const [ctx, usuario, projetos] = await Promise.all([
    getAdminContext(),
    getUsuarioById(params.id),
    listProjetos(),
  ]);
  if (!usuario) notFound();

  return (
    <div>
      <div className="pill-category inline-block">Usuários</div>
      <h1 className="mt-2.5 wrap-anywhere font-display text-app-h1 text-forest-ink">
        {usuario.nome ?? usuario.email ?? "Usuário"}
      </h1>

      <div className="mt-6">
        <UsuarioFormPanel
          usuario={usuario}
          projetos={projetos.map((p) => ({ id: p.id, nome: p.nome }))}
          ehVoceMesmo={usuario.id === ctx?.userId}
          podeAdministrar={podeAdministrar(ctx)}
        />
      </div>
    </div>
  );
}
