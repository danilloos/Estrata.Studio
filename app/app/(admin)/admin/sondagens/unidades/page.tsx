import Link from "next/link";
import { z } from "@/lib/zod";
import { listProjetosOptions } from "@/lib/admin/queries";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { listarUnidadesAdmin } from "@/lib/sondagem/unidades_admin";
import { UnidadesEditor } from "./UnidadesEditor";

/**
 * `/admin/sondagens/unidades` — catálogo de unidades geotécnicas da concessão
 * (T-193 Task 10, SPECS §Sondagens §3.6). A concessão vem de `?concessao=<id>`,
 * como em `/admin/implantacao`: só vale a que a RLS entrega, e com uma única
 * concessão ela é escolhida sozinha.
 */
export default async function UnidadesPage({ searchParams }: { searchParams: Promise<{ concessao?: string }> }) {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) {
    return (
      <div>
        <h1 className="font-display text-app-h1 text-forest-ink">Unidades geotécnicas</h1>
        <p className="mt-3 text-app-body text-lichen">Somente administradores do cliente editam o catálogo.</p>
      </div>
    );
  }

  const params = await searchParams;
  const concessoes = await listProjetosOptions();
  const pedida = z.string().guid().safeParse(params.concessao).success
    ? concessoes.find((c) => c.id === params.concessao)
    : undefined;
  const concessao = pedida ?? (concessoes.length === 1 ? concessoes[0] : null);
  const { unidades, erro } = concessao ? await listarUnidadesAdmin(concessao.id) : { unidades: [], erro: false };

  return (
    <div>
      <header>
        <div className="pill-category inline-block">Sondagens</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Unidades geotécnicas</h1>
        {concessao && <p className="mt-1 text-app-body text-lichen">Concessão: {concessao.nome}</p>}
      </header>

      {!concessao ? (
        <div className="mt-6 rounded-card bg-paper elev-lattice p-5">
          <p className="text-app-body text-lichen">Escolha a concessão cujo catálogo será editado.</p>
          <ul className="mt-2 space-y-1">
            {concessoes.map((c) => (
              <li key={c.id}>
                <Link className="underline text-app-body" href={`/admin/sondagens/unidades?concessao=${c.id}`}>
                  {c.nome}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="mt-6">
          {erro && (
            <p className="mb-3 text-app-label text-status-block-text" role="alert">
              Não foi possível ler tudo do catálogo (contagem de camadas ou lista). Recarregue antes de arquivar.
            </p>
          )}
          <UnidadesEditor projetoId={concessao.id} unidades={unidades} />
        </div>
      )}
    </div>
  );
}
