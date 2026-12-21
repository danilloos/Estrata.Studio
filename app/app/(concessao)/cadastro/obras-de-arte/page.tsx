import Link from "next/link";
import { listProjetosOptions } from "@/lib/admin/queries";
import { autorizar } from "@/lib/auth";
import { escolherConcessao } from "@/lib/cadastro/concessao";
import { viradaVigenteEm } from "@/lib/cadastro/eixo/queries";
import { listarObrasDeArte } from "@/lib/cadastro/obras/queries";
import { formatDate } from "@/lib/domain/format";
import { CadastroAbas } from "@/components/cadastro/CadastroAbas";
import { ObrasDeArteTabela } from "@/components/cadastro/ObrasDeArteTabela";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";

/**
 * `/cadastro/obras-de-arte` — pontes, viadutos e passarelas da concessão, só leitura, para todo usuário com vínculo
 * (a RLS decide o que cada um vê). Concessão por `?concessao=<id>`. Compara a extensão do inventário com o comprimento
 * entre os km e avisa a divergência.
 */
export default async function ObrasDeArtePagina({ searchParams }: { searchParams: Promise<{ concessao?: string }> }) {
  const params = await searchParams;
  await autorizar();
  const concessoes = await listProjetosOptions();
  const concessao = escolherConcessao(concessoes, params.concessao);
  const lista = concessao ? await listarObrasDeArte(concessao.id) : null;
  const virada = concessao ? await viradaVigenteEm(concessao.id) : null;

  return (
    <div>
      <header>
        <div className="pill-category inline-block">Acervo</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Obras de arte</h1>
        {concessao && <p className="mt-1 text-app-body text-lichen">Concessão: {concessao.nome}</p>}
      </header>
      {virada && (
        <p role="status" className="mt-4 text-app-label text-status-warn-text">
          O eixo desta concessão foi atualizado em {formatDate(virada)}. Os km mostrados já são os novos.
        </p>
      )}
      <CadastroAbas ativa="obras" concessaoId={concessao?.id} />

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
                  <Link className="underline text-app-body" href={`/cadastro/obras-de-arte?concessao=${c.id}`}>
                    {c.nome}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : !lista || !lista.ok ? (
          <div className="rounded-card bg-paper elev-lattice">
            <ErrorState descricao="Não foi possível ler as obras de arte. Recarregue a página." />
          </div>
        ) : lista.obras.length === 0 ? (
          <div className="rounded-card bg-paper elev-lattice">
            <EmptyState
              titulo="Nenhuma obra de arte cadastrada"
              descricao="Esta concessão ainda não recebeu a carga do inventário de obras de arte. Peça ao administrador do cliente para fazer a carga; depois as obras aparecem aqui e no perfil da rodovia."
            />
          </div>
        ) : (
          <ObrasDeArteTabela obras={lista.obras} />
        )}
      </div>
    </div>
  );
}
