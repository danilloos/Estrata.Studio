import Link from "next/link";
import { getAdminContext, listProjetos, listUsuarios } from "@/lib/admin/queries";
import { getBuildNumber } from "@/lib/build-info";
import { getGuardaCarga } from "@/lib/lgpd/guarda_carga_queries";
import { pendenciasDeImplantacao } from "@/lib/malha/queries";
import { PendenciasImplantacao } from "./PendenciasImplantacao";

/**
 * `/admin` — visão geral (T-88 / T-76). Substitui o placeholder desde T-08.
 */
export default async function AdminIndexPage() {
  const [ctx, projetos, usuarios, pendencias, guarda] = await Promise.all([
    getAdminContext(),
    listProjetos(),
    listUsuarios(),
    pendenciasDeImplantacao(),
    getGuardaCarga(),
  ]);

  const admins = usuarios.filter((u) => u.is_tenant_admin).length;
  const bloqueados = usuarios.filter((u) => u.bloqueado).length;

  return (
    <div>
      <h1 className="font-display text-app-h1 text-forest-ink">
        {ctx?.tenantNome ?? "Visão geral"}
      </h1>
      <p className="mt-1 text-app-body text-lichen max-w-2xl">
        Clientes, usuários, projetos e auditoria — escopo de{" "}
        {ctx?.isPlatformAdmin ? "plataforma" : "administrador do cliente"}.
      </p>

      <PendenciasImplantacao concessoes={pendencias} />

      {guarda?.anos === null && (
        <section data-testid="aviso-guarda-carga" className="mt-6 rounded-card bg-paper p-5 elev-lattice">
          <h2 className="font-display text-app-h2 text-forest-ink">Prazo de guarda das cargas</h2>
          <p className="mt-2 max-w-2xl text-app-body text-status-warn-text">
            Este cliente não tem prazo definido. Nada é anonimizado: a localização das cargas e o contato dos motoristas ficam
            guardados sem data para sair.
          </p>
          <Link href="/admin/privacidade" className="inline-flex min-h-11 items-center lg:min-h-0 text-app-label text-forest-ink underline hover:text-lichen">
            Definir prazo
          </Link>
        </section>
      )}

      <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi label="Projetos" value={projetos.length} href="/admin/projetos" />
        <Kpi label="Usuários" value={usuarios.length} href="/admin/usuarios" />
        <Kpi label="Administradores" value={admins} href="/admin/usuarios" />
        <Kpi
          label="Acessos bloqueados"
          value={bloqueados}
          href="/admin/usuarios"
          destaque={bloqueados > 0}
        />
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <Atalho
          href="/admin/usuarios"
          titulo="Papéis e acesso"
          desc="Membership por projeto, bloqueio de acesso, promoção a admin."
        />
        <Atalho
          href="/admin/auditoria"
          titulo="Trilha com diff antes/depois"
          desc="Toda escrita em app_user, tenant, projeto e platform_admin."
        />
        <Atalho
          href="/admin/permissoes"
          titulo="Matriz por papel"
          desc="O que cada papel do RBAC pode fazer — leitura, não editor."
        />
      </div>

      <p
        data-build-number
        className="mt-8 font-mono text-app-eyebrow text-mist"
      >
        Build {getBuildNumber()}
      </p>
    </div>
  );
}

function Kpi({
  label,
  value,
  href,
  destaque = false,
}: {
  label: string;
  value: number;
  href: string;
  destaque?: boolean;
}) {
  return (
    <Link
      href={href}
      className="rounded-card bg-paper p-4 elev-lattice block hover:bg-hover-row transition-colors"
    >
      <p className="font-mono text-app-eyebrow text-stone">{label}</p>
      <p
        className={`mt-1.5 font-display text-app-h2 tnum ${
          destaque ? "text-status-warn-text" : "text-forest-ink"
        }`}
      >
        {value}
      </p>
    </Link>
  );
}

function Atalho({
  href,
  titulo,
  desc,
  visivel = true,
}: {
  href: string;
  titulo: string;
  desc: string;
  visivel?: boolean;
}) {
  if (!visivel) return null;
  return (
    <Link
      href={href}
      className="rounded-card bg-paper p-5 elev-lattice block hover:bg-hover-row transition-colors"
    >
      <p className="font-display text-app-card text-forest-ink">{titulo}</p>
      <p className="mt-1 text-app-body text-lichen">{desc}</p>
    </Link>
  );
}
