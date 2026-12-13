import { redirect } from "next/navigation";
import { getAdminContext } from "@/lib/admin/queries";
import {
  getPlatformContexto,
  listAssuncoes,
  listElegiveisMaster,
  listMasterAdmins,
} from "@/lib/platform/queries";
import { TrilhaAssuncoes } from "@/components/platform/TrilhaAssuncoes";
import { MasterAdminsPainel } from "./MasterAdminsPainel";

/**
 * `/admin/master-admins` — quem tem o perfil Master Admin (T-209, D4). Só
 * Master Admin; as RPCs também checam no SQL, a rota só evita uma tela vazia.
 */
export default async function MasterAdminsPage() {
  const ctx = await getAdminContext();
  if (!ctx?.isPlatformAdmin) redirect("/admin");

  const [linhas, elegiveis, pc, assuncoes] = await Promise.all([
    listMasterAdmins(),
    listElegiveisMaster(),
    getPlatformContexto(),
    listAssuncoes({ limite: 200 }),
  ]);

  return (
    <>
      <MasterAdminsPainel
        linhas={linhas}
        elegiveis={elegiveis}
        euId={ctx.userId}
        origemNome={pc?.origem.nome ?? "—"}
      />
      <TrilhaAssuncoes
        titulo="Trilha de acessos aos clientes"
        descricao="Todas as vezes que um Master Admin assumiu um cliente: quem, quando, motivo e fim."
        linhas={assuncoes}
        agoraMs={Date.now()}
        mostrarCliente
      />
    </>
  );
}
