import { listProjetos, listUsuarios } from "@/lib/admin/queries";
import { emailConfigurado } from "@/lib/notifications/resend";
import { UsuariosTable } from "./UsuariosTable";
import { ConvidarUsuarioPanel } from "./ConvidarUsuarioPanel";

export default async function AdminUsuariosPage() {
  const [usuarios, projetos] = await Promise.all([listUsuarios(), listProjetos()]);

  return (
    <div>
      {/* T-165 f3: pílula de cadastro no canto superior direito, mesmo
          padrão das demais telas; o painel abre flutuante. */}
      <header className="flex items-start justify-between gap-4">
        <div>
        <div className="pill-category inline-block">Usuários</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">
          Usuários do cliente
        </h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Promover a admin ou bloquear acesso passa por{" "}
          <code className="font-mono text-app-label text-saffron">service_role</code>{" "}
          — o grant column-level do T-74 impede fazer isso via update direto,
          mesmo logado como admin.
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
