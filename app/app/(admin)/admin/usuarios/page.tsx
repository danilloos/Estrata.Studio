import { listProjetos, listUsuarios } from "@/lib/admin/queries";
import { emailConfigurado } from "@/lib/notifications/enviar";
import { UsuariosTable } from "./UsuariosTable";
import { ConvidarUsuarioPanel } from "./ConvidarUsuarioPanel";

export default async function AdminUsuariosPage() {
  const [usuarios, projetos] = await Promise.all([listUsuarios(), listProjetos()]);

  return (
    <div>
      {/* T-165 f3: pílula de cadastro no canto superior direito, mesmo
          padrão das demais telas; o painel abre flutuante. */}
      <header className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between sm:gap-4">
        <div>
        <div className="pill-category inline-block">Usuários</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">
          Usuários do cliente
        </h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Só o administrador do cliente promove ou bloqueia acesso.
        </p>
        </div>
        <ConvidarUsuarioPanel projetos={projetos.map((p) => ({ id: p.id, nome: p.nome }))} />
      </header>

      {/* D-D (2026-09-28): sem RESEND_API_KEY o convite é criado mas o
          e-mail nunca sai — deixar visível para quem convida. */}
      {!emailConfigurado() && (
        <p
          className="mt-4 text-app-body text-status-warn-text p-3 bg-status-warn-bg rounded border border-status-warn-dot"
          role="status"
        >
          E-mail desativado neste ambiente: convites e avisos não serão enviados.
          Configure <code className="font-mono">RESEND_API_KEY</code> no servidor.
        </p>
      )}

      <div className="mt-6">
        <UsuariosTable rows={usuarios} />
      </div>
    </div>
  );
}
