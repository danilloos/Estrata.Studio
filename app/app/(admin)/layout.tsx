import { AdminHomeIcon } from "@/components/icons/nav";
import { BackLink } from "@/components/ui/BackLink";
import { AdminShell } from "@/components/shell/AdminShell";
import { requireAdmin } from "@/lib/admin/queries";
import { NOME_PRODUTO } from "@/lib/brand";
import { exigirAceiteVigente } from "@/lib/lgpd/aceite";
import { listVersoesPolitica } from "@/lib/lgpd/politica_queries";
import Link from "next/link";
import { InactivityWatchdog } from "@/components/shell/InactivityWatchdog";
import { ContextoRascunhoAdmin } from "@/components/rascunho/ContextoRascunhoAdmin";
import { AcentoDoCliente } from "@/components/shell/AcentoDoCliente";
import { ClienteSwitcher } from "@/components/shell/ClienteSwitcher";
import { getPlatformContexto, listClientesAtivos, tocarAssuncaoAtual } from "@/lib/platform/queries";

export const dynamic = "force-dynamic";

/**
 * Layout `(admin)` — T-88 (T-76), consome T-75 (platform_admin +
 * impersonação) e T-77 (auditoria estendida).
 *
 * Mesmo Forest Ink do shell operacional, mas com CONTEXTO PERSISTENTE
 * DISTINTO (DS §Admin): faixa buttercream — cor sozinha não avisa o
 * suficiente numa área que edita estrutura de dados, não só visualiza.
 *
 * T-275 M3: o menu é o MESMO da operação (`AdminShell` → `Sidebar` →
 * `menuDoPapel`): os grupos da administração vivem em `lib/nav.ts`. O grupo
 * Plataforma (Concessões, Master Admins, Insumos padrão) só aparece para
 * platform_admin — a lista é cross-tenant, um admin de tenant não tem negócio
 * nela mesmo que a RLS já a bloqueasse na origem.
 *
 * Esta área NÃO exige obra ativa, então a Sidebar recebe padrões seguros: sem
 * contador de tarefas (0) e sem contexto de escrita. Logo e cor são do cliente efetivo. `requireAdmin` garante que
 * quem chega administra; por isso o papel do menu é "admin".
 */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await requireAdmin();
  // T-259: sem aceite da versão vigente dos Termos, a tela /aceite vem antes.
  await exigirAceiteVigente(ctx.userId, ctx.isPlatformAdmin);
  // T-209: seletor de cliente (e aviso de cliente assumido) só para Master Admin.
  const pc = ctx.isPlatformAdmin ? await getPlatformContexto() : null;
  const clientes = pc ? await listClientesAtivos() : [];
  // T-269: cliente sem política cadastrada usa o modelo padrão; o admin vê o aviso até cadastrar ou confirmar.
  const semPolitica = (await listVersoesPolitica()).length === 0;
  // T-262: marca "ainda aqui" na trilha enquanto o Master assume um cliente.
  if (pc?.assumindo) await tocarAssuncaoAtual();

  return (
    <div className="min-h-screen bg-parchment">
      <AcentoDoCliente cor={ctx.tenantCor} />
      {/* Timeout de inatividade (1h) — o shell operacional monta o mesmo
          watchdog; aqui não passa pelo `Shell`, então é montado direto. */}
      <InactivityWatchdog />
      {/* Rascunho dos formulários de admin: usuário + cliente efetivo (sem obra). */}
      <ContextoRascunhoAdmin userId={ctx.userId} clienteId={ctx.tenantId} />
      {/* Faixa de contexto — Buttercream, nunca confundir com o operacional. */}
      <div className="flex items-center gap-2.5 bg-support-buttercream text-forest-ink px-5 py-2.5">
        <AdminHomeIcon width={20} height={20} />
        <span className="text-app-label font-medium">
          Administração de {ctx.tenantNome ?? "—"}
        </span>
        {pc && (
          <ClienteSwitcher
            origem={pc.origem}
            ativo={pc.ativo}
            assumindo={pc.assumindo}
            clientes={clientes}
          />
        )}
        <BackLink
          href="/home"
          label="Voltar à operação"
          className="ml-auto shrink-0 whitespace-nowrap text-app-label text-saffron"
        />
      </div>

      {semPolitica && (
        <div role="status" data-aviso-politica className="bg-status-warn-bg text-status-warn-text px-5 py-2 text-app-label">
          Cadastre ou confirme a política de privacidade do seu cliente.{" "}
          <Link href="/admin/privacidade" className="underline font-medium">Abrir Privacidade</Link>
        </div>
      )}

      <AdminShell
        sidebar={{
          tarefasCount: 0,
          cliente: { nome: ctx.tenantNome ?? NOME_PRODUTO, logoUrl: ctx.tenantLogoUrl, logoBrancaUrl: ctx.tenantLogoBrancaUrl },
          papel: "admin",
          administra: true,
          plataforma: ctx.isPlatformAdmin,
        }}
      >
        {children}
      </AdminShell>
    </div>
  );
}
