import { listLotesConcessao, listProjetosOptions } from "@/lib/admin/queries";
import { formatDate } from "@/lib/domain/format";
import { NovoLotePanel } from "./NovoLotePanel";

const TH =
  "text-left px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]";

/**
 * `/admin/lotes` — lotes de concessão do tenant efetivo (T-166). RLS já
 * escopa a leitura. Hierarquia: Concessão › Lote › Obra › Segmento.
 */
export default async function AdminLotesPage() {
  const [lotes, projetos] = await Promise.all([
    listLotesConcessao(),
    listProjetosOptions(),
  ]);

  return (
    <div>
      <header className="flex items-start justify-between gap-4">
        <div>
          <div className="pill-category inline-block">Cadastros</div>
          <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Lotes</h1>
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            Cada lote agrupa as obras de uma concessão, conforme as obrigações
            previstas no PER. As obras ficam abaixo dele na hierarquia.
          </p>
        </div>
        <NovoLotePanel projetos={projetos} />
      </header>

      <div className="mt-6 rounded-card bg-paper elev-lattice overflow-hidden">
        <table className="w-full border-collapse" data-testid="lotes-tabela">
          <thead>
            <tr className="bg-forest-ink text-parchment">
              <th className={TH}>Código</th>
              <th className={TH}>Descrição</th>
              <th className={TH}>Concessão</th>
              <th className={`${TH} text-right`}>Obras</th>
              <th className={TH}>Criado</th>
            </tr>
          </thead>
          <tbody>
            {lotes.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-app-body text-lichen">
                  Nenhum lote cadastrado.
                </td>
              </tr>
            ) : (
              lotes.map((l, i) => (
                <tr
                  key={l.id}
                  className={`data-border border-t-0 ${
                    i % 2 === 1 ? "bg-[rgba(0,31,31,0.02)]" : ""
                  }`}
                >
                  <td className="px-4 py-2.5 text-app-cell font-mono text-forest-ink">{l.codigo}</td>
                  <td className="px-4 py-2.5 text-app-cell text-forest-ink">{l.descricao}</td>
                  <td className="px-4 py-2.5 text-app-cell text-lichen">{l.projeto_nome}</td>
                  <td className="px-4 py-2.5 text-app-cell text-right tnum">{l.obras}</td>
                  <td className="px-4 py-2.5 text-app-cell font-mono text-mist">
                    {formatDate(l.criado_em)}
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
