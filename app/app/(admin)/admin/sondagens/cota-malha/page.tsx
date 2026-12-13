import Link from "next/link";
import { z } from "@/lib/zod";
import { listProjetosOptions } from "@/lib/admin/queries";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { coberturaDaConcessao } from "@/lib/sondagem/cota_malha";
import { ImportarCota } from "./ImportarCota";

/**
 * `/admin/sondagens/cota-malha` — cota do terreno por marco da malha
 * (T-193 Task 10, SPECS §Sondagens §3.9). Concessão por `?concessao=<id>`
 * (só vale a que a RLS entrega; uma única concessão é escolhida sozinha).
 * O MDT ANADEM é amostrado FORA do sistema (db/tools/anadem_amostrar.py) e
 * entra aqui como CSV.
 */
export default async function CotaMalhaPage({ searchParams }: { searchParams: Promise<{ concessao?: string }> }) {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) {
    return (
      <div>
        <h1 className="font-display text-app-h1 text-forest-ink">Cota do terreno na malha</h1>
        <p className="mt-3 text-app-body text-lichen">Somente administradores do cliente importam cotas.</p>
      </div>
    );
  }

  const params = await searchParams;
  const concessoes = await listProjetosOptions();
  const pedida = z.string().guid().safeParse(params.concessao).success
    ? concessoes.find((c) => c.id === params.concessao)
    : undefined;
  const concessao = pedida ?? (concessoes.length === 1 ? concessoes[0] : null);
  const { cobertura, erro } = concessao ? await coberturaDaConcessao(concessao.id) : { cobertura: [], erro: false };

  return (
    <div>
      <header>
        <div className="pill-category inline-block">Sondagens</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Cota do terreno na malha</h1>
        {concessao && <p className="mt-1 text-app-body text-lichen">Concessão: {concessao.nome}</p>}
      </header>

      {!concessao ? (
        <div className="mt-6 rounded-card bg-paper elev-lattice p-5">
          <p className="text-app-body text-lichen">Escolha a concessão.</p>
          <ul className="mt-2 space-y-1">
            {concessoes.map((c) => (
              <li key={c.id}>
                <Link className="underline text-app-body" href={`/admin/sondagens/cota-malha?concessao=${c.id}`}>
                  {c.nome}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          <ImportarCota projetoId={concessao.id} />

          <section className="rounded-card bg-paper elev-lattice p-5" data-testid="cobertura-cota">
            <h2 className="font-display text-app-h2 text-forest-ink">Cobertura por rodovia</h2>
            {erro ? (
              <p className="mt-2 text-app-label text-status-block-text" role="alert">
                Não foi possível ler a malha ou as cotas. Recarregue a página.
              </p>
            ) : cobertura.length === 0 ? (
              <p className="mt-2 text-app-body text-lichen">Esta concessão ainda não tem malha importada.</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="text-left text-app-eyebrow font-mono uppercase text-lichen">
                    <th className="py-1.5 pr-3">Rodovia</th>
                    <th className="py-1.5 pr-3 text-right">Marcos</th>
                    <th className="py-1.5 pr-3 text-right">MDT</th>
                    <th className="py-1.5 pr-3 text-right">Topografia</th>
                    <th className="py-1.5 pr-3 text-right">Sem cota</th>
                    <th className="py-1.5">Trechos sem cota (km)</th>
                  </tr>
                </thead>
                <tbody>
                  {cobertura.map((c) => (
                    <tr key={c.rodovia} className="data-border align-top">
                      <td className="py-1.5 pr-3 text-app-cell font-mono">{c.rodovia}</td>
                      <td className="py-1.5 pr-3 text-right text-app-cell tabular-nums">{c.marcos}</td>
                      <td className="py-1.5 pr-3 text-right text-app-cell tabular-nums">{c.mdt}</td>
                      <td className="py-1.5 pr-3 text-right text-app-cell tabular-nums">{c.topografia}</td>
                      <td className={`py-1.5 pr-3 text-right text-app-cell tabular-nums ${c.semCota ? "text-status-block-text" : ""}`}>{c.semCota}</td>
                      <td className="py-1.5 text-app-cell font-mono">
                        {c.lacunas.length === 0
                          ? "—"
                          : c.lacunas
                              .slice(0, 12)
                              .map((g) => (g.de === g.ate ? g.de.toFixed(3) : `${g.de.toFixed(3)}–${g.ate.toFixed(3)}`))
                              .join(" · ") + (c.lacunas.length > 12 ? ` · +${c.lacunas.length - 12} trechos` : "")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
            <p className="mt-3 text-app-label text-lichen">
              O furo entre marcos recebe a cota interpolada linearmente entre os dois marcos vizinhos; não se extrapola sobre
              buraco maior que 200 m. Um marco com topografia e MDT usa a topografia.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
