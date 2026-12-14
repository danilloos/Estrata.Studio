import { listProjetos } from "@/lib/admin/queries";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { formatDate } from "@/lib/domain/format";
import { NovoProjetoPanel } from "./NovoProjetoPanel";
import { RenomearProjetoPanel } from "./RenomearProjetoPanel";
import { LogoUploadPanel } from "../clientes/[id]/LogoUploadPanel";

const STATUS_LABEL: Record<string, string> = { ativo: "Ativo", encerrado: "Encerrado" };

/**
 * `/admin/projetos` — projetos (concessões) do tenant efetivo. RLS já
 * escopa; sem seletor de tenant aqui (isso é `/admin/clientes`).
 */
export default async function AdminProjetosPage() {
  const [projetos, ctx] = await Promise.all([listProjetos(), autorizar()]);
  const pode = podeAdministrar(ctx);

  return (
    <div>
      {/* T-165 f3: pílula de cadastro no canto superior direito, mesmo
          padrão das demais telas; o painel abre flutuante. */}
      <header className="flex items-start justify-between gap-4">
        <div>
        <div className="pill-category inline-block">Cadastros</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Projetos</h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Cada projeto é uma concessão rodoviária dentro do cliente — obras e
          membros ficam abaixo dele na hierarquia.
        </p>
        </div>
        <NovoProjetoPanel />
      </header>

      <div className="mt-6 rounded-card bg-paper elev-lattice overflow-hidden">
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-forest-ink text-parchment">
              <th className="text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">
                Nome
              </th>
              <th className="text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">
                Código
              </th>
              <th className="text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">
                Rodovias
              </th>
              <th className="text-right px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">
                Membros
              </th>
              <th className="text-right px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">
                Obras
              </th>
              <th className="text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">
                Status
              </th>
              <th className="text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">
                Criado
              </th>
              <th className="px-4 py-2.5 w-px">
                <span className="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {projetos.length === 0 ? (
              <tr>
                <td colSpan={8}className="px-4 py-8 text-center text-app-body text-lichen">
                  Nenhum projeto cadastrado.
                </td>
              </tr>
            ) : (
              projetos.map((p, i) => (
                <tr
                  key={p.id}
                  className={`data-border border-t-0 ${
                    i % 2 === 1 ? "bg-[rgba(0,31,31,0.02)]" : ""
                  }`}
                >
                  <td className="px-4 py-2.5 text-app-cell text-forest-ink">{p.nome}</td>
                  <td className="px-4 py-2.5 text-app-cell font-mono text-lichen">
                    {p.codigo ?? "—"}
                  </td>
                  <td className="px-4 py-2.5 text-app-cell text-lichen">
                    {p.rodovias.join(", ") || "—"}
                  </td>
                  <td className="px-4 py-2.5 text-app-cell text-right tnum">{p.membros}</td>
                  <td className="px-4 py-2.5 text-app-cell text-right tnum">{p.obras}</td>
                  <td className="px-4 py-2.5 text-app-cell">
                    <span
                      className={`inline-block rounded-badge px-2.5 py-1 text-app-label ${
                        p.status === "ativo"
                          ? "bg-status-ok-bg text-status-ok-text"
                          : "bg-status-draft-bg text-status-draft-text"
                      }`}
                    >
                      {STATUS_LABEL[p.status]}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-app-cell font-mono text-mist">
                    {formatDate(p.criado_em)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <RenomearProjetoPanel projetoId={p.id} nomeAtual={p.nome} pode={pode} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* T-210: logo de cada concessão — aparece no topo de /obras e /painel. */}
      {projetos.length > 0 && (
        <section className="mt-8">
          <h2 className="font-display text-app-card text-forest-ink">Logos das concessões</h2>
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            Aparecem ao lado do logo do cliente na escolha de obra. Sem logo, a tela mostra o nome.
          </p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {projetos.map((p) => (
              <LogoUploadPanel key={p.id} projetoId={p.id} titulo={p.nome} logoUrl={p.logo_url} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
