import { requireUser } from "@/lib/auth";
import { InactivityWatchdog } from "@/components/shell/InactivityWatchdog";
import { AcentoDoCliente } from "@/components/shell/AcentoDoCliente";
import { ClienteSwitcher } from "@/components/shell/ClienteSwitcher";
import { IconeUi } from "@/components/obras/IconeUi";
import { getPlatformContexto, listClientesAtivos } from "@/lib/platform/queries";
import { exigirAceiteVigente } from "@/lib/lgpd/aceite";
import { carregarCorDoCliente } from "@/lib/obra/marca_queries";

export const dynamic = "force-dynamic";

/**
 * Layout (obras) — escolha de obra (T-207).
 *
 * Fica FORA de `(operacao)` de propósito: aquele layout chama
 * `requireActiveObra()`, que redireciona para `/obras` quando não há obra
 * ativa — a escolha de obra dentro dele entraria em loop. Aqui basta sessão;
 * sem Shell/topbar (o painel traz o próprio cabeçalho).
 *
 * T-209b: Master Admin ganha uma faixa fina com o seletor de cliente — é aqui
 * que ele cai ao trocar de cliente, e o painel não tem Shell/topbar.
 */
export default async function ObrasLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [pc, cor] = await Promise.all([getPlatformContexto(), carregarCorDoCliente()]);
  // T-259: sem aceite da versão vigente dos Termos, a tela /aceite vem antes.
  await exigirAceiteVigente(user.id, pc?.isPlatformAdmin);
  const clientes = pc?.isPlatformAdmin ? await listClientesAtivos() : [];
  return (
    // O layout é o dono da altura da tela: a faixa do Master e o conteúdo
    // dividem os mesmos 100dvh. Os painéis usam `h-full`/`min-h-full`, nunca
    // `100dvh` — senão a faixa soma à altura e a página passa da tela.
    <div className="flex flex-col h-dvh">
      <AcentoDoCliente cor={cor} />
      <InactivityWatchdog />
      {pc?.isPlatformAdmin && (
        <div className="flex shrink-0 items-center gap-2.5 bg-support-buttercream text-forest-ink px-5 py-2.5">
          <IconeUi nome="cliente" size={18} className="shrink-0" />
          <ClienteSwitcher
            origem={pc.origem}
            ativo={pc.ativo}
            assumindo={pc.assumindo}
            clientes={clientes}
          />
        </div>
      )}
      <div data-testid="obras-conteudo" className="flex-1 min-h-0 overflow-y-auto">
        {children}
      </div>
    </div>
  );
}
