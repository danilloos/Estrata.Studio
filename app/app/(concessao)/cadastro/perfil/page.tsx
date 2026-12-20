import Link from "next/link";
import { listProjetosOptions } from "@/lib/admin/queries";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { escolherConcessao } from "@/lib/cadastro/concessao";
import { listarEixos, viradaVigenteEm } from "@/lib/cadastro/eixo/queries";
import { formatDate } from "@/lib/domain/format";
import { carregarDadosTrecho, listarTrechosDoEixo } from "@/lib/cadastro/greide/queries";
import { TIPO_EIXO_ROTULO, TIPOS_EIXO_PRINCIPAL } from "@/lib/cadastro/status";
import { CadastroAbas } from "@/components/cadastro/CadastroAbas";
import { PerfilRodovia } from "@/components/cadastro/PerfilRodovia";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";

/**
 * `/cadastro/perfil` — "Perfil da rodovia": o terreno levantado e o greide de projeto (existente, planejado e executado)
 * de um trecho SNV por vez. É a tela da aba do Cadastro Rodoviário e do item do menu lateral (a mesma). Todos os usuários da
 * concessão veem; só quem administra o cliente edita (`podeAdministrar`, a mesma função da action).
 *
 * Lê aqui só o primeiro trecho do eixo; a tela busca o anterior e o seguinte em segundo plano. Nunca a rodovia inteira.
 */
export default async function PerfilPagina({
  searchParams,
}: {
  searchParams: Promise<{ concessao?: string; eixo?: string }>;
}) {
  const params = await searchParams;
  const ctx = await autorizar();
  const concessoes = await listProjetosOptions();
  const concessao = escolherConcessao(concessoes, params.concessao);
  const lista = concessao ? await listarEixos(concessao.id) : null;
  const virada = concessao ? await viradaVigenteEm(concessao.id) : null;
  const principais = lista?.ok ? lista.eixos.filter((e) => TIPOS_EIXO_PRINCIPAL.includes(e.tipo) && e.vig_fim === null) : [];
  const eixo = principais.length === 1 ? principais[0] : (principais.find((e) => e.id === params.eixo) ?? null);

  const trechos = eixo ? await listarTrechosDoEixo(eixo.id) : null;
  const primeiro = trechos?.ok ? trechos.trechos[0] : undefined;
  const aberto = eixo && primeiro ? await carregarDadosTrecho(eixo.id, primeiro.trecho_snv) : null;

  const href = (eixoId: string) => `/cadastro/perfil?concessao=${concessao?.id}&eixo=${eixoId}`;

  return (
    <div>
      <header>
        <div className="pill-category inline-block">Acervo</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Perfil da rodovia</h1>
        {concessao && <p className="mt-1 text-app-body text-lichen">Concessão: {concessao.nome}</p>}
      </header>
      {virada && (
        <p role="status" className="mt-4 text-app-label text-status-warn-text">
          O eixo desta concessão foi atualizado em {formatDate(virada)}. Os km mostrados já são os novos.
        </p>
      )}
      <CadastroAbas ativa="perfil" concessaoId={concessao?.id} />

      <div className="mt-6">
        {concessoes.length === 0 ? (
          <div className="rounded-card bg-paper elev-lattice">
            <EmptyState titulo="Nenhuma concessão disponível" descricao="Seu acesso ainda não inclui nenhuma concessão." />
          </div>
        ) : !concessao ? (
          <div className="rounded-card bg-paper elev-lattice p-5">
            <p className="text-app-body text-lichen">Escolha a concessão.</p>
            <ul className="mt-2 space-y-1">
              {concessoes.map((c) => (
                <li key={c.id}>
                  <Link className="underline text-app-body" href={`/cadastro/perfil?concessao=${c.id}`}>
                    {c.nome}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : !lista || !lista.ok ? (
          <div className="rounded-card bg-paper elev-lattice">
            <ErrorState descricao="Não foi possível ler os eixos. Recarregue a página." />
          </div>
        ) : principais.length === 0 ? (
          <div className="rounded-card bg-paper elev-lattice">
            <EmptyState
              titulo="Nenhum eixo principal cadastrado"
              descricao="O perfil vale para o eixo principal da rodovia. Gere os eixos na aba Eixos do Cadastro Rodoviário."
            />
          </div>
        ) : !eixo ? (
          <div className="rounded-card bg-paper elev-lattice p-5" data-testid="escolha-eixo">
            <p className="text-app-body text-lichen">Escolha o eixo principal da rodovia.</p>
            <ul className="mt-2 space-y-1">
              {principais.map((e) => (
                <li key={e.id}>
                  <Link className="underline text-app-body" href={href(e.id)}>
                    <span className="font-mono">{e.codigo}</span> · {e.rodovia}/{e.uf} · {TIPO_EIXO_ROTULO[e.tipo] ?? e.tipo}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : !trechos || !trechos.ok ? (
          <div className="rounded-card bg-paper elev-lattice">
            <ErrorState descricao="Não foi possível ler os trechos do eixo. Recarregue a página." />
          </div>
        ) : trechos.trechos.length === 0 ? (
          <div className="rounded-card bg-paper elev-lattice">
            <EmptyState titulo="Eixo sem trecho SNV" descricao="Gere os eixos de novo na aba Eixos para criar os trechos." />
          </div>
        ) : (
          <>
            {principais.length > 1 && (
              <nav aria-label="Eixo principal" className="mb-3 flex flex-wrap items-center gap-2 text-app-body">
                <span className="text-lichen">Eixo:</span>
                {principais.map((e) => (
                  <Link
                    key={e.id}
                    href={href(e.id)}
                    aria-current={e.id === eixo.id ? "page" : undefined}
                    className={e.id === eixo.id ? "font-mono font-semibold text-forest-ink underline" : "font-mono text-lichen underline"}
                  >
                    {e.codigo}
                  </Link>
                ))}
              </nav>
            )}
            <PerfilRodovia
              key={eixo.id}
              eixoId={eixo.id}
              eixoCodigo={eixo.codigo}
              trechos={trechos.trechos}
              indiceInicial={0}
              inicial={aberto?.ok ? aberto.dados : null}
              podeEditar={podeAdministrar(ctx)}
            />
          </>
        )}
      </div>
    </div>
  );
}
