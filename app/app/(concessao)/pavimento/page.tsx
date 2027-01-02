import Link from "next/link";
import { getActiveObraContext, podeEscreverConcessao, requireUser } from "@/lib/auth";
import { formatDecimal } from "@/lib/domain/format";
import { getResumo, listCampanhas } from "@/lib/pavimento/monitoracao/queries";
import { PARAMETROS } from "@/lib/pavimento/monitoracao/schema";
import type { CampanhaPavimento, ResumoPavimento } from "@/lib/pavimento/monitoracao/queries";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { BaixarModelos } from "./BaixarModelos";
import { CampanhasTabela, type LinhaCampanha } from "./CampanhasTabela";
import { NovaCampanha } from "./NovaCampanha";
import { rotuloPeriodo } from "./rotulos";

/**
 * `/pavimento` — campanhas de monitoração do pavimento da concessão da obra ativa, com executora, período e os
 * km que não atendem ao limite em cada parâmetro. Todos consultam; quem escreve na concessão cria campanha.
 */

/** Soma dos km que não atendem por parâmetro (faixas somadas). Sem resumo: ainda não há leitura. */
function kmQueNaoAtendem(resumo: ResumoPavimento[]): string {
  if (resumo.length === 0) return "Sem leituras ainda";
  const partes = PARAMETROS.map((p) => ({ p, km: resumo.filter((r) => r.parametro === p).reduce((s, r) => s + Number(r.km_nao_atende), 0) }))
    .filter((x) => x.km > 0)
    .map((x) => `${x.p}: ${formatDecimal(x.km, 2)} km`);
  return partes.length > 0 ? partes.join(" · ") : "Nenhum km fora do limite";
}

async function carregar(projetoId: string): Promise<{ campanhas: CampanhaPavimento[]; resumos: ResumoPavimento[][] } | null> {
  try {
    const campanhas = await listCampanhas(projetoId);
    const resumos = await Promise.all(campanhas.map((c) => getResumo(c.id)));
    return { campanhas, resumos };
  } catch {
    return null;
  }
}

export default async function CampanhasPagina() {
  await requireUser();
  const { projetoId } = await getActiveObraContext();
  const pode = projetoId ? await podeEscreverConcessao(projetoId) : false;
  const dados = projetoId ? await carregar(projetoId) : null;

  const linhas: LinhaCampanha[] =
    dados?.campanhas.map((c, i) => ({
      id: c.id,
      nome: c.nome,
      executora: c.executora ?? "Não informada",
      periodo: rotuloPeriodo(c.data_ini, c.data_fim),
      naoAtende: kmQueNaoAtendem(dados.resumos[i]),
    })) ?? [];

  return (
    <div className="mx-auto max-w-[1200px] space-y-5 p-4 lg:p-6" data-testid="pavimento-page">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Monitoração do pavimento</h1>
          <p className="mt-1 max-w-2xl text-app-body text-lichen">
            Leituras de irregularidade, afundamento, deflexão e outros parâmetros, comparadas com os limites da concessão. Cada campanha reúne os
            arquivos de uma medição.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/pavimento/limites" className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center whitespace-nowrap">
            Limites da concessão
          </Link>
          {projetoId && pode && <NovaCampanha />}
        </div>
      </header>

      <BaixarModelos />

      {!projetoId ? (
        <div className="rounded-card bg-paper elev-lattice">
          <EmptyState
            titulo="Esta obra não está ligada a uma concessão"
            descricao="A monitoração do pavimento é por concessão. Escolha, no seletor do topo, uma obra vinculada a uma concessão."
          />
        </div>
      ) : !dados ? (
        <div className="rounded-card bg-paper elev-lattice">
          <ErrorState titulo="Não foi possível ler as campanhas" descricao="Nada foi alterado. Recarregue a página; se continuar, avise o suporte." />
        </div>
      ) : linhas.length === 0 ? (
        <div className="rounded-card bg-paper elev-lattice">
          <EmptyState
            titulo="Nenhuma campanha ainda"
            descricao={
              pode
                ? "Crie a primeira campanha e importe dentro dela a planilha de leituras. Baixe a planilha-modelo acima para preencher."
                : "Quando alguém com acesso de escrita criar a primeira campanha, ela aparece aqui."
            }
          />
        </div>
      ) : (
        <CampanhasTabela linhas={linhas} />
      )}
    </div>
  );
}
