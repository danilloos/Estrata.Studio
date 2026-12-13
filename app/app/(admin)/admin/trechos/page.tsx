import Link from "next/link";
import { z } from "@/lib/zod";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { listProjetosOptions } from "@/lib/admin/queries";
import {
  lerConcessaoTrechos,
  listarAcessos,
  listarDuplicacoesSemLado,
  listarObrasQueAtravessam,
  listarTrechosHomogeneos,
} from "@/lib/admin/trecho/queries";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { AcessosPrincipal } from "./AcessosPrincipal";
import { DuplicacoesSemLado } from "./DuplicacoesSemLado";
import { ObrasQueAtravessam } from "./ObrasQueAtravessam";
import { RecalcularTrechos } from "./RecalcularTrechos";
import { TrechosTabela } from "./TrechosTabela";

/**
 * `/admin/trechos` — Trechos homogêneos (T-281, desenho §2.3, §3.2 e §8).
 * Só o administrador do cliente (a mesma `podeAdministrar` da página, dos
 * botões e das actions). A concessão vem de `?concessao=`; com uma só, abre
 * direto.
 */
export default async function TrechosPage({ searchParams }: { searchParams: Promise<{ concessao?: string }> }) {
  const params = await searchParams;
  const ctx = await autorizar();
  const podeEditar = podeAdministrar(ctx);
  if (!podeEditar) {
    return <ErrorState titulo="Sem permissão" descricao="Só o administrador do cliente acessa os trechos homogêneos." />;
  }

  const concessoes = await listProjetosOptions();
  // Só vale concessão que a RLS entrega — id forjado na URL é ignorado.
  const pedida = z.string().guid().safeParse(params.concessao).success
    ? (concessoes.find((c) => c.id === params.concessao) ?? null)
    : null;
  const escolhida = pedida ?? (concessoes.length === 1 ? concessoes[0] : null);
  // Chamada direta (não <Concessao />): o corpo é assíncrono e o JSX já volta resolvido.
  const corpo = escolhida ? await Concessao({ projetoId: escolhida.id, nome: escolhida.nome, podeEditar }) : null;

  return (
    <div>
      <header>
        <div className="pill-category inline-block">Implantação</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Trechos homogêneos</h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Revise como a malha foi dividida em trechos homogêneos, quais obras atravessam mais de um trecho e qual obra
          principal cada acesso recebeu.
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
        Qual concessão você quer revisar?
      </h2>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {concessoes.map((c) => (
          <li key={c.id}>
            <Link
              href={`/admin/trechos?concessao=${c.id}`}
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

async function Concessao({ projetoId, nome, podeEditar }: { projetoId: string; nome: string; podeEditar: boolean }) {
  let dados;
  try {
    const [concessao, ths, obras, acessos, duplicacoes] = await Promise.all([
      lerConcessaoTrechos(projetoId),
      listarTrechosHomogeneos(projetoId),
      listarObrasQueAtravessam(projetoId),
      listarAcessos(projetoId),
      listarDuplicacoesSemLado(projetoId),
    ]);
    dados = { concessao, ths, obras, acessos, duplicacoes };
  } catch {
    return (
      <ErrorState
        titulo="Falha na leitura"
        descricao="Não foi possível ler os trechos desta concessão."
      />
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-app-card text-forest-ink">{nome}</p>
        {podeEditar && <RecalcularTrechos projetoId={projetoId} />}
      </div>
      <TrechosTabela ths={dados.ths} rotuloLote={dados.concessao?.rotulo_lote ?? "Lote"} />
      <ObrasQueAtravessam obras={dados.obras} podeEditar={podeEditar} />
      <AcessosPrincipal acessos={dados.acessos} podeEditar={podeEditar} />
      <DuplicacoesSemLado itens={dados.duplicacoes} />
    </>
  );
}
