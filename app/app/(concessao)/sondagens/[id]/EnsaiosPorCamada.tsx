import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatDate, formatDecimal } from "@/lib/domain/format";
import { formatResultado, toBadgeStatus, type EnsaioListRow } from "@/lib/ensaio/schema";
import { hrefRegistrarEnsaioCamada, rotuloCamada } from "@/lib/sondagem/ensaios";

/**
 * Ensaios por camada (SPECS §Sondagens §3.7, T-193): CBR, LL/LP/IP e granulometria
 * do boletim são ensaios comuns ligados à camada (`ref_tipo='sondagem_camada'`).
 * "Registrar ensaio" abre o fluxo existente de /ensaios com a camada travada.
 */

export interface CamadaParaEnsaio {
  id: string;
  prof_de_m: number;
  prof_ate_m: number;
  descricao: string | null;
}

export interface EnsaiosPorCamadaProps {
  codigo: string;
  camadas: CamadaParaEnsaio[];
  /** Ensaios por id de camada (`listEnsaiosPorCamadas`). */
  ensaios: Record<string, EnsaioListRow[]>;
  /** A leitura dos ensaios falhou: a lista vazia não significa "sem ensaios". */
  falhou?: boolean;
  /**
   * Não há obra ativa da concessão deste furo (T-281 J2): o ensaio precisa de obra, então o link
   * passa pela escolha de obra e volta ao `/ensaios` já com a camada travada.
   */
  semObra?: boolean;
  /** Pode escrever na concessão do furo (`podeEscreverConcessao`, calculado pela página). Sem isso, sem link de registro. */
  podeEscrever: boolean;
}

export function EnsaiosPorCamada({ codigo, camadas, ensaios, falhou = false, semObra = false, podeEscrever }: EnsaiosPorCamadaProps) {
  return (
    <section aria-labelledby="ensaios-camada-titulo" className="space-y-3" data-testid="sondagem-ensaios-camada">
      <h2 id="ensaios-camada-titulo" className="font-display text-app-h2 text-forest-ink">
        Ensaios por camada
      </h2>
      {falhou && (
        <p role="alert" className="text-app-body text-status-block-text">
          Não foi possível carregar os ensaios ligados. Recarregue a página.
        </p>
      )}
      {camadas.length === 0 ? (
        <p className="text-app-body text-lichen">Lance as camadas do furo para ligar ensaios a elas.</p>
      ) : (
        <ul className="space-y-3 list-none p-0 m-0">
          {camadas.map((c) => {
            const rotulo = rotuloCamada({ codigo, ...c });
            const lista = ensaios[c.id] ?? [];
            const hrefEnsaio = hrefRegistrarEnsaioCamada(c.id, rotulo);
            return (
              <li key={c.id} className="border border-data rounded-lg p-3 space-y-2" data-testid={`camada-ensaios-${c.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-app-card font-medium text-forest-ink">
                    <span className="font-mono tnum">
                      {formatDecimal(c.prof_de_m, 2)}–{formatDecimal(c.prof_ate_m, 2)} m
                    </span>
                    {c.descricao ? <span className="text-lichen font-normal"> · {c.descricao}</span> : null}
                  </h3>
                  {podeEscrever && (
                    <Link
                      href={semObra ? `/obras?next=${encodeURIComponent(hrefEnsaio)}` : hrefEnsaio}
                      className="text-app-label text-saffron underline"
                      data-testid={`camada-registrar-ensaio-${c.id}`}
                    >
                      {semObra ? "Registrar ensaio (escolha a obra)" : "Registrar ensaio"}
                    </Link>
                  )}
                </div>
                {lista.length === 0 ? (
                  <p className="text-app-label text-lichen">Nenhum ensaio ligado.</p>
                ) : (
                  <table className="w-full border-collapse text-app-body">
                    <thead>
                      <tr>
                        {["Tipo", "Data", "Resultado", "Status"].map((h) => (
                          <th key={h} scope="col" className="text-left text-app-label font-medium text-lichen px-2 py-1">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {lista.map((e) => (
                        <tr key={e.id}>
                          <td className="px-2 py-1">
                            <Link href={`/ensaios/${e.id}`} className="text-forest-ink underline">
                              {e.tipo}
                            </Link>
                          </td>
                          <td className="px-2 py-1 font-mono tnum">{formatDate(e.data)}</td>
                          <td className="px-2 py-1 font-mono tnum">{formatResultado(e.resultado_valor, e.resultado_unidade)}</td>
                          <td className="px-2 py-1">
                            <StatusBadge status={toBadgeStatus(e.parecer)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
