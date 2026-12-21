import Link from "next/link";
import { listProjetosOptions } from "@/lib/admin/queries";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { escolherConcessao } from "@/lib/cadastro/concessao";
import { listarEixos, viradaVigenteEm } from "@/lib/cadastro/eixo/queries";
import { CENARIO_ROTULO, TIPO_EIXO_ROTULO } from "@/lib/cadastro/status";
import { formatDate } from "@/lib/domain/format";
import { CadastroAbas } from "@/components/cadastro/CadastroAbas";
import { GerarEixosBotao } from "@/components/cadastro/GerarEixosBotao";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";

/**
 * `/cadastro` — eixos do cadastro rodoviário da concessão. Concessão por `?concessao=<id>`
 * (só vale a que a RLS entrega; uma única concessão é escolhida sozinha).
 * Quem administra o cliente gera os eixos principais a partir dos marcos da malha.
 */
export default async function CadastroPagina({ searchParams }: { searchParams: Promise<{ concessao?: string }> }) {
  const params = await searchParams;
  const ctx = await autorizar();
  const administra = podeAdministrar(ctx);
  const concessoes = await listProjetosOptions();
  const concessao = escolherConcessao(concessoes, params.concessao);
  const lista = concessao ? await listarEixos(concessao.id) : null;
  const virada = concessao ? await viradaVigenteEm(concessao.id) : null;

  return (
    <div>
      <header>
        <div className="pill-category inline-block">Acervo</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Cadastro rodoviário</h1>
        {concessao && <p className="mt-1 text-app-body text-lichen">Concessão: {concessao.nome}</p>}
      </header>
      {virada && (
        <p role="status" className="mt-4 text-app-label text-status-warn-text">
          O eixo desta concessão foi atualizado em {formatDate(virada)}. Os km mostrados já são os novos.
        </p>
      )}
      <CadastroAbas ativa="eixos" concessaoId={concessao?.id} />

      {concessoes.length === 0 ? (
        <div className="mt-6 rounded-card bg-paper elev-lattice">
          <EmptyState titulo="Nenhuma concessão disponível" descricao="Seu acesso ainda não inclui nenhuma concessão." />
        </div>
      ) : !concessao ? (
        <div className="mt-6 rounded-card bg-paper elev-lattice p-5">
          <p className="text-app-body text-lichen">Escolha a concessão.</p>
          <ul className="mt-2 space-y-1">
            {concessoes.map((c) => (
              <li key={c.id}>
                <Link className="underline text-app-body" href={`/cadastro?concessao=${c.id}`}>
                  {c.nome}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <section className="mt-6 rounded-card bg-paper elev-lattice p-5" data-testid="lista-eixos">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-app-h2 text-forest-ink">Eixos</h2>
            {administra && lista?.ok && lista.eixos.length > 0 && <GerarEixosBotao projetoId={concessao.id} />}
          </div>

          {!lista || !lista.ok ? (
            <ErrorState descricao="Não foi possível ler os eixos. Recarregue a página." />
          ) : lista.eixos.length === 0 ? (
            <EmptyState
              titulo="Nenhum eixo cadastrado"
              descricao={
                administra
                  ? "Gere os eixos principais a partir dos marcos da malha desta concessão."
                  : "Peça ao administrador do cliente para gerar os eixos principais a partir da malha."
              }
              acao={administra ? <GerarEixosBotao projetoId={concessao.id} /> : undefined}
            />
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="text-left text-app-eyebrow font-mono uppercase text-lichen">
                    <th scope="col" className="py-1.5 pr-3">Código</th>
                    <th scope="col" className="py-1.5 pr-3">Rodovia</th>
                    <th scope="col" className="py-1.5 pr-3">UF</th>
                    <th scope="col" className="py-1.5 pr-3">Tipo</th>
                    <th scope="col" className="py-1.5 pr-3">Cenário</th>
                    <th scope="col" className="py-1.5 pr-3 text-right">Trechos SNV</th>
                    <th scope="col" className="py-1.5">Vigência desde</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.eixos.map((e) => (
                    <tr key={e.id} className={`data-border align-top${e.vig_fim ? " text-lichen" : ""}`}>
                      <td className="py-1.5 pr-3 text-app-cell font-mono">{e.codigo}</td>
                      <td className="py-1.5 pr-3 text-app-cell font-mono">{e.rodovia}</td>
                      <td className="py-1.5 pr-3 text-app-cell">{e.uf}</td>
                      <td className="py-1.5 pr-3 text-app-cell">{TIPO_EIXO_ROTULO[e.tipo] ?? e.tipo}</td>
                      <td className="py-1.5 pr-3 text-app-cell">{CENARIO_ROTULO[e.cenario] ?? e.cenario}</td>
                      <td className="py-1.5 pr-3 text-right text-app-cell tabular-nums">{e.partes}</td>
                      <td className="py-1.5 text-app-cell">
                        {formatDate(e.vig_ini)}
                        {e.vig_fim && <span> · encerrado em {formatDate(e.vig_fim)}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
