import Link from "next/link";
import { z } from "@/lib/zod";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { listProjetosOptions } from "@/lib/admin/queries";
import { lerPainelSuperficies } from "@/lib/admin/superficie/queries";
import { autorizar, podeAdministrar, podeAdministrarCliente } from "@/lib/auth";
import { MedirArquivo } from "./MedirArquivo";
import { ResumoSuperficies } from "./ResumoSuperficies";
import { SuperficiesTabela } from "./SuperficiesTabela";

/**
 * `/admin/superficies` — Superfícies topográficas: leitura e descarte de arquivo com carga parada.
 * Só quem a `podeAdministrar` deixa entrar (a mesma regra das outras telas de administração). O botão
 * "Descartar" segue a `podeAdministrarCliente`, a mesma função que a action confere: o banco só aceita o
 * administrador do próprio cliente, então o administrador da plataforma vê a tela sem o botão.
 * A concessão vem de `?concessao=`; com uma só, abre direto.
 */
export default async function SuperficiesPage({ searchParams }: { searchParams: Promise<{ concessao?: string }> }) {
  const params = await searchParams;
  const ctx = await autorizar();
  if (!podeAdministrar(ctx)) {
    return <ErrorState titulo="Sem permissão" descricao="Só o administrador do cliente acessa as superfícies topográficas." />;
  }

  const concessoes = await listProjetosOptions();
  // Só vale concessão que a RLS entrega — id forjado na URL é ignorado.
  const pedida = z.string().guid().safeParse(params.concessao).success
    ? (concessoes.find((c) => c.id === params.concessao) ?? null)
    : null;
  const escolhida = pedida ?? (concessoes.length === 1 ? concessoes[0] : null);
  const corpo = escolhida
    ? await Concessao({ projetoId: escolhida.id, nome: escolhida.nome, tenantId: ctx?.tenantId ?? null, podeDescartar: podeAdministrarCliente(ctx) })
    : null;

  return (
    <div className="min-w-0">
      <header>
        <div className="pill-category inline-block">Implantação</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Superfícies topográficas</h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Veja as superfícies do terreno carregadas na concessão, os arquivos de cada uma, quantos pontos já estão gravados e quanto do
          teto de pontos do cliente está em uso, com as superfícies anuladas marcadas. Aqui também se descarta o arquivo com a carga
          parada. A tela não mostra o terreno.
        </p>
      </header>

      <div className="mt-6 space-y-6">
        {concessoes.length === 0 ? (
          <EmptyState titulo="Nenhuma concessão cadastrada." descricao="Cadastre a concessão em Implantação." />
        ) : !escolhida ? (
          <ListaConcessoes concessoes={concessoes} />
        ) : (
          corpo
        )}
      </div>
    </div>
  );
}

function ListaConcessoes({ concessoes }: { concessoes: { id: string; nome: string }[] }) {
  return (
    <section aria-labelledby="escolher-concessao">
      <h2 id="escolher-concessao" className="font-display text-app-h2 text-forest-ink">
        De qual concessão você quer ver as superfícies?
      </h2>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {concessoes.map((c) => (
          <li key={c.id}>
            <Link
              href={`/admin/superficies?concessao=${c.id}`}
              className="block rounded-card bg-paper elev-lattice px-4 py-3 text-app-card text-forest-ink hover:bg-[rgba(0,31,31,0.04)]"
            >
              {c.nome}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Concessao({ projetoId, nome, tenantId, podeDescartar }: { projetoId: string; nome: string; tenantId: string | null; podeDescartar: boolean }) {
  let painel;
  try {
    painel = await lerPainelSuperficies(projetoId, tenantId);
  } catch {
    return <ErrorState titulo="Falha na leitura" descricao="Não foi possível ler as superfícies desta concessão." />;
  }
  const bytes = painel.superficies.reduce((t, s) => t + s.bytesBlocos, 0);
  return (
    <>
      <p className="text-app-card text-forest-ink">{nome}</p>
      {podeDescartar && <MedirArquivo tetoArquivo={painel.cliente.tetoArquivo} restanteCliente={Math.max(0, painel.cliente.tetoCliente - painel.cliente.pontosEsperados)} />}
      <ResumoSuperficies nSuperficies={painel.superficies.length} cliente={painel.cliente} bytesBlocos={bytes} />
      <SuperficiesTabela superficies={painel.superficies} podeDescartar={podeDescartar} />
    </>
  );
}
