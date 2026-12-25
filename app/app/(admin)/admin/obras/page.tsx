import Link from "next/link";
import { EditarIcon } from "@/components/icons/acao";
import { listLotesOptions, listObras, listProjetosOptions } from "@/lib/admin/queries";
import { OBRA_STATUS_LABEL } from "@/lib/admin/schema";
import { formatDate } from "@/lib/domain/format";
import { NovaObraPanel } from "./NovaObraPanel";

/**
 * `/admin/obras` — Task usuário 2026-08-22 #2/#5. Não existia NENHUMA tela
 * de CRUD pra `obra` antes desta fatia — só era populada por seed manual.
 */
export default async function AdminObrasPage() {
  const [obras, projetos, lotes] = await Promise.all([
    listObras(),
    listProjetosOptions(),
    listLotesOptions(),
  ]);

  return (
    <div>
      {/* T-165 f3: pílula de cadastro no canto superior direito, mesmo
          padrão das demais telas; o painel abre flutuante. */}
      <header className="flex items-start justify-between gap-4">
        <div>
        <div className="pill-category inline-block">Cadastros</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Obras</h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Obra é a unidade de controle operacional dentro de uma concessão — é o
          escopo que o usuário seleciona ao entrar no sistema.
        </p>
        </div>
        <NovaObraPanel projetos={projetos} lotes={lotes} />
      </header>

      <div className="mt-6 rounded-card bg-paper elev-lattice overflow-hidden">
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-forest-ink text-parchment">
              <th className="text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">Nome</th>
              <th className="text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">Código</th>
              <th className="text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">Concessão</th>
              <th className="text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">Lote</th>
              <th className="text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">Status</th>
              <th className="text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">Criada</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {obras.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-app-body text-lichen">
                  Nenhuma obra cadastrada.
                </td>
              </tr>
            ) : (
              obras.map((o, i) => (
                <tr key={o.id} className={`data-border border-t-0 ${i % 2 === 1 ? "bg-[rgba(0,31,31,0.02)]" : ""}`}>
                  <td className="px-4 py-2.5 text-app-cell text-forest-ink">{o.nome}</td>
                  <td className="px-4 py-2.5 text-app-cell font-mono text-lichen">{o.codigo ?? "—"}</td>
                  <td className="px-4 py-2.5 text-app-cell text-lichen">{o.projeto_nome}</td>
                  <td className="px-4 py-2.5 text-app-cell font-mono text-lichen">{o.lote_codigo ?? "—"}</td>
                  <td className="px-4 py-2.5 text-app-cell">
                    <span
                      className={`inline-block rounded-badge px-2.5 py-1 text-app-label ${
                        o.status === "ativo"
                          ? "bg-status-ok-bg text-status-ok-text"
                          : o.status === "pausado"
                          ? "bg-status-warn-bg text-status-warn-text"
                          : "bg-status-draft-bg text-status-draft-text"
                      }`}
                    >
                      {OBRA_STATUS_LABEL[o.status]}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-app-cell font-mono text-mist">{formatDate(o.criado_em)}</td>
                  <td className="px-4 py-2.5 text-right">
                    <Link href={`/admin/obras/${o.id}`} className="inline-flex items-center gap-1.5 whitespace-nowrap text-app-label text-forest-ink underline hover:no-underline">
                      <EditarIcon width={16} height={16} />
                      Editar
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
