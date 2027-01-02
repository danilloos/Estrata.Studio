import Link from "next/link";
import { notFound } from "next/navigation";
import { podeEscreverConcessao, requireUser } from "@/lib/auth";
import { formatDate, formatDecimal } from "@/lib/domain/format";
import { ehUuid, PARAMETROS } from "@/lib/pavimento/monitoracao/schema";
import type { Parametro, Pista, Sentido } from "@/lib/pavimento/monitoracao/schema";
import {
  getCampanha,
  getResumo,
  listCargas,
  listLeituras,
  type CampanhaPavimento,
  type CargaPavimento,
  type LeituraPavimento,
  type ResumoPavimento,
} from "@/lib/pavimento/monitoracao/queries";
import { BackLink } from "@/components/ui/BackLink";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { BaixarModelos } from "../BaixarModelos";
import { ROTULO_FORMATO, ROTULO_PARAMETRO, ROTULO_PISTA, ROTULO_SENTIDO, rotuloPeriodo } from "../rotulos";
import { CargasLista, type LinhaCarga } from "./CargasLista";
import { ResumoTabela, type LinhaResumo } from "./ResumoTabela";
import { SegmentosTabela, type LinhaSegmento } from "./SegmentosTabela";

/**
 * `/pavimento/[id]` — uma campanha: resumo por parâmetro, sentido e faixa; os segmentos do trecho escolhido, com o km
 * nas duas referências, o valor, o limite com a fonte e a situação; e as cargas, com cancelamento.
 * Todos consultam; quem escreve na concessão da campanha importa e cancela.
 */

type Busca = Record<string, string | string[] | undefined>;

function um(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

/** Um trecho do resumo é o par parâmetro, rodovia, UF, sentido, pista e faixa (a mesma chave da visão do banco). */
interface ChaveDoTrecho {
  parametro: string;
  rodovia: string;
  uf: string;
  sentido: string;
  pista: string;
  faixa: string;
}

function chaveTrecho(r: ChaveDoTrecho): string {
  return JSON.stringify([r.parametro, r.rodovia, r.uf, r.sentido, r.pista, r.faixa]);
}

const POR_PAGINA = 100;

/** Endereço do trecho na campanha, sem página (a página entra depois, em `&pagina=`). */
function hrefTrecho(campanhaId: string, r: ChaveDoTrecho): string {
  const q = new URLSearchParams({ parametro: r.parametro, rodovia: r.rodovia, uf: r.uf, sentido: r.sentido, pista: r.pista, faixa: r.faixa });
  return `/pavimento/${campanhaId}?${q.toString()}`;
}

function kmTexto(ini: number, fim: number): string {
  return ini === fim ? formatDecimal(ini, 3) : `${formatDecimal(ini, 3)} a ${formatDecimal(fim, 3)}`;
}

function linhaSegmento(l: LeituraPavimento): LinhaSegmento {
  return {
    id: l.id,
    km: `km ${kmTexto(l.km_per_ini, l.km_per_fim)} PER / ${kmTexto(l.km_snv_ini, l.km_snv_fim)} SNV`,
    kmEscrito: l.metodo_km === "km_escrito",
    pista: ROTULO_PISTA[l.pista],
    valor: l.valor === null ? null : formatDecimal(l.valor, 2),
    limite: l.limite === null ? null : formatDecimal(l.limite, 2),
    fonte: l.limite_fonte,
    situacao: l.situacao,
    alerta: l.alerta,
    observacao: l.observacao,
  };
}

function linhaCarga(c: CargaPavimento): LinhaCarga {
  const cancelada = c.cancelado_em
    ? `Cancelada em ${formatDate(c.cancelado_em)}. Motivo: ${c.cancelamento_motivo ?? "não informado"}`
    : null;
  return {
    id: c.id,
    arquivo: c.arquivo_nome,
    detalhe: `${ROTULO_FORMATO[c.formato] ?? c.formato} · km escrito em ${c.referencia_km} · enviada em ${formatDate(c.criado_em)}`,
    cancelamento: cancelada,
  };
}

interface Dados {
  campanha: CampanhaPavimento | null;
  resumo: ResumoPavimento[];
  cargas: CargaPavimento[];
  trecho: ResumoPavimento | null;
  leituras: LeituraPavimento[];
}

/** `null` quando alguma leitura falha: a tela mostra o estado de erro, nunca tabela vazia. */
async function carregar(id: string, busca: Busca): Promise<Dados | null> {
  try {
    const campanha = await getCampanha(id);
    if (!campanha) return { campanha: null, resumo: [], cargas: [], trecho: null, leituras: [] };
    const [resumo, cargas] = await Promise.all([getResumo(id), listCargas(id)]);
    // O trecho pedido na URL só vale se existir no resumo; o resto é ignorado.
    const pedido = chaveTrecho({
      parametro: um(busca.parametro),
      rodovia: um(busca.rodovia),
      uf: um(busca.uf),
      sentido: um(busca.sentido),
      pista: um(busca.pista),
      faixa: um(busca.faixa),
    });
    const trecho = resumo.find((r) => chaveTrecho(r) === pedido) ?? null;
    const leituras = trecho
      ? await listLeituras(id, {
          parametro: trecho.parametro as Parametro,
          rodovia: trecho.rodovia,
          uf: trecho.uf,
          sentido: trecho.sentido as Sentido,
          pista: trecho.pista as Pista,
          faixa: trecho.faixa,
        })
      : [];
    return { campanha, resumo, cargas, trecho, leituras };
  } catch {
    return null;
  }
}

function rotuloTrecho(r: ResumoPavimento): string {
  return `${ROTULO_PARAMETRO[r.parametro as Parametro] ?? r.parametro}, ${r.rodovia}/${r.uf}, sentido ${ROTULO_SENTIDO[r.sentido as Sentido] ?? r.sentido}, pista ${(ROTULO_PISTA[r.pista] ?? r.pista).toLowerCase()}, faixa ${r.faixa}`;
}

export default async function DetalhePagina({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Busca> }) {
  await requireUser();
  const { id } = await params;
  const busca = await searchParams;
  if (!ehUuid(id)) notFound();
  const dados = await carregar(id, busca);
  if (dados && !dados.campanha) notFound();

  if (!dados || !dados.campanha) {
    return (
      <div className="mx-auto max-w-[1200px] space-y-5 p-4 lg:p-6" data-testid="pavimento-detalhe">
        <BackLink href="/pavimento" label="Monitoração do pavimento" />
        <div className="rounded-card bg-paper elev-lattice">
          <ErrorState titulo="Não foi possível ler a campanha" descricao="Nada foi alterado. Recarregue a página; se continuar, avise o suporte." />
        </div>
      </div>
    );
  }

  const { campanha, resumo, cargas, trecho, leituras } = dados;
  const pode = await podeEscreverConcessao(campanha.projeto_id);
  // Página da URL: inválida, zero, negativa ou além do fim cai numa página válida. O navegador só recebe a fatia.
  const totalPaginas = Math.max(1, Math.ceil(leituras.length / POR_PAGINA));
  const pedida = Number.parseInt(um(busca.pagina), 10);
  const paginaAtual = Number.isFinite(pedida) ? Math.min(Math.max(pedida, 1), totalPaginas) : 1;

  const linhasResumo: LinhaResumo[] = resumo
    .slice()
    .sort((a, b) => PARAMETROS.indexOf(a.parametro as Parametro) - PARAMETROS.indexOf(b.parametro as Parametro) || chaveTrecho(a).localeCompare(chaveTrecho(b)))
    .map((r) => {
      return {
        chave: chaveTrecho(r),
        parametro: ROTULO_PARAMETRO[r.parametro as Parametro] ?? r.parametro,
        rodovia: `${r.rodovia}/${r.uf}`,
        sentido: ROTULO_SENTIDO[r.sentido as Sentido] ?? r.sentido,
        pista: ROTULO_PISTA[r.pista] ?? r.pista,
        faixa: r.faixa,
        lidos: formatDecimal(Number(r.km_lidos), 2),
        atende: formatDecimal(Number(r.km_atende), 2),
        emRisco: formatDecimal(Number(r.km_em_risco), 2),
        naoAtende: formatDecimal(Number(r.km_nao_atende), 2),
        semLeitura: formatDecimal(Number(r.km_sem_leitura), 2),
        semLimite: formatDecimal(Number(r.km_sem_limite), 2),
        href: `${hrefTrecho(campanha.id, r)}#segmentos`,
        descricao: rotuloTrecho(r),
      };
    });

  return (
    <div className="mx-auto max-w-[1200px] space-y-6 p-4 lg:p-6" data-testid="pavimento-detalhe">
      <BackLink href="/pavimento" label="Monitoração do pavimento" />

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">{campanha.nome}</h1>
          <p className="mt-1 text-app-body text-lichen">
            Executora: {campanha.executora ?? "Não informada"} · Período: {rotuloPeriodo(campanha.data_ini, campanha.data_fim)}
            {campanha.contrato_numero ? ` · Contrato ${campanha.contrato_numero}` : ""}
          </p>
          {campanha.observacao && <p className="mt-1 max-w-2xl text-app-body text-lichen">{campanha.observacao}</p>}
        </div>
        {pode && (
          <Link href={`/pavimento/${campanha.id}/importar`} className="btn btn-fill btn-sm min-h-[44px] inline-flex items-center whitespace-nowrap">
            Importar leituras
          </Link>
        )}
      </header>

      <section aria-labelledby="pav-resumo" className="space-y-3">
        <h2 id="pav-resumo" className="font-display text-app-h2 text-forest-ink">
          Resumo por parâmetro, sentido e faixa
        </h2>
        {linhasResumo.length === 0 ? (
          <div className="rounded-card bg-paper elev-lattice">
            <EmptyState
              titulo="Nenhuma leitura nesta campanha"
              descricao={pode ? "Importe a planilha de leituras para ver o resumo. Baixe a planilha-modelo abaixo para preencher." : "Quando uma carga for importada, o resumo aparece aqui."}
            />
          </div>
        ) : (
          <ResumoTabela linhas={linhasResumo} />
        )}
      </section>

      {/* Sem aria-labelledby: a própria tabela já é a região "Segmentos do trecho escolhido". */}
      <section id="segmentos" className="space-y-3">
        <h2 className="font-display text-app-h2 text-forest-ink">
          Segmentos
        </h2>
        {trecho ? (
          <>
            <p className="text-app-body text-lichen">{rotuloTrecho(trecho)}</p>
            <SegmentosTabela
              linhas={leituras.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA).map(linhaSegmento)}
              paginacao={{ total: leituras.length, pagina: paginaAtual, porPagina: POR_PAGINA, hrefBase: hrefTrecho(campanha.id, trecho) }}
            />
          </>
        ) : (
          <p className="text-app-body text-lichen">Escolha um trecho no resumo acima, em "Ver segmentos", para ver cada segmento lido.</p>
        )}
      </section>

      <section aria-labelledby="pav-cargas" className="space-y-3">
        <h2 id="pav-cargas" className="font-display text-app-h2 text-forest-ink">
          Cargas da campanha
        </h2>
        {cargas.length === 0 ? (
          <p className="text-app-body text-lichen">
            Nenhuma carga nesta campanha.{" "}
            {pode ? "Use “Importar leituras” para enviar a primeira planilha." : "Quem tem acesso de escrita pode importar a primeira planilha."}
          </p>
        ) : (
          <CargasLista cargas={cargas.map(linhaCarga)} podeCancelar={pode} />
        )}
      </section>

      {pode && <BaixarModelos />}
    </div>
  );
}
