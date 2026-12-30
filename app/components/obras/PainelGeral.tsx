"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useEscolhaObra } from "@/lib/hooks/useEscolhaObra";
import { FiltrarIcon } from "@/components/icons/acao";
import { ConcessoesIcon, FichasEnsaioIcon, NaoConformidadesIcon, ObrasIcon, TarefasIcon } from "@/components/icons/nav";
import { SetaIcon } from "@/components/icons/sinais";
import { KpiCard } from "@/components/ui/KpiCard";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  FILTRO_PADRAO, filtrarObras, filtroDeParams, filtroParaParams, SITUACOES,
  type FiltroEscolha, type ObraEscolha, type SituacaoObra,
} from "@/lib/domain/obra/escolha";
import { resumoPorConcessao, totais, type ContagemFichas } from "@/lib/domain/obra/painel";
import {
  CAMADAS, FILTRO_PONTOS_PADRAO, aplicarParamsDePontos, filtrarPontos, vistaDeParams,
  type CamadaId, type Vista,
} from "@/lib/domain/obra/pontos";
import type { MarcaCliente as Marca } from "@/lib/obra/marca";
import { EscolhaObraFiltros } from "./EscolhaObraFiltros";
import { CabecalhoObras } from "./CabecalhoObras";
import { AmostraSituacao, CamadasMateriais, ObrasPorTipo, TabelaConcessoes, TituloSecao, fmt } from "./PainelGeralSecoes";
import { usePontosMateriais } from "./usePontosMateriais";
import { useTelaLarga } from "./useTelaLarga";
import { RodapePavicycle } from "./RodapePavicycle";

const EscolhaObraMapa = dynamic(() => import("./EscolhaObraMapa"), {
  ssr: false,
  loading: () => <div aria-busy="true" className="h-full" />,
});

export interface PainelGeralProps {
  marca: Marca;
  obras: ObraEscolha[];
  /** Contagem de fichas por concessão; a tabela é montada aqui sobre as obras filtradas (T-212). */
  fichas: ContagemFichas[];
  /** true quando a contagem de fichas falhou: a tela avisa em vez de mostrar zeros. */
  fichasIndisponiveis: boolean;
  /** Contagem por camada de material; null = leitura falhou. */
  contagemCamadas: Record<CamadaId, number> | null;
}

/** No painel o padrão é ver as três situações; `situacao` ausente na URL = todas. */
const PADRAO_PAINEL: FiltroEscolha = { ...FILTRO_PADRAO, situacoes: [...SITUACOES] };
function filtroPainelDeParams(p: URLSearchParams): FiltroEscolha {
  const f = filtroDeParams(p);
  return p.get("situacao") === null ? { ...f, situacoes: [...SITUACOES] } : f;
}
function filtroPainelParaParams(f: FiltroEscolha): URLSearchParams {
  const p = filtroParaParams(f);
  const sit = SITUACOES.filter((s) => f.situacoes.includes(s));
  if (sit.length === SITUACOES.length) p.delete("situacao");
  else p.set("situacao", sit.join(","));
  return p;
}
const difereDoPadrao = (f: FiltroEscolha) =>
  f.situacoes.length !== SITUACOES.length || f.tipos.length > 0 || f.rodovia !== null || f.kmDe !== null || f.kmAte !== null;

/**
 * T-210 — dashboard geral do cliente (SPECS §Home-Obras §14): todas as
 * concessões somadas, mapa de todas as obras e a quebra por concessão. Sem obra
 * ativa; entrar numa obra pelo mapa leva ao painel dela.
 */
export function PainelGeral({ marca, obras, fichas, fichasIndisponiveis, contagemCamadas }: PainelGeralProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const larga = useTelaLarga();
  const [filtro, setFiltro] = useState<FiltroEscolha>(() => filtroPainelDeParams(new URLSearchParams(searchParams.toString())));
  const [vista, setVista] = useState<Vista>(() => vistaDeParams(new URLSearchParams(searchParams.toString())));
  const [camadas, setCamadas] = useState<CamadaId[]>([...CAMADAS]);
  const { pontos, estado: estadoPontos, recarregar } = usePontosMateriais(vista);
  const [destacada, setDestacada] = useState<string | null>(null);

  const { concessoes, rodovias, contagem, tipos, entrando, erro, entrar } = useEscolhaObra(obras, "/home");
  const filtradas = useMemo(() => filtrarObras(obras, filtro), [obras, filtro]);
  const linhas = useMemo(() => resumoPorConcessao(filtradas, fichas), [filtradas, fichas]);
  const t = totais(linhas);
  const qualidade = !fichasIndisponiveis;
  const pontosFiltrados = useMemo(
    () => filtrarPontos(pontos, filtro, { ...FILTRO_PONTOS_PADRAO, camadas }), [pontos, filtro, camadas],
  );

  function gravar(f: FiltroEscolha, v: Vista) {
    const params = aplicarParamsDePontos(filtroPainelParaParams(f), v, FILTRO_PONTOS_PADRAO);
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  }
  function mudarFiltro(f: FiltroEscolha) {
    setFiltro(f);
    gravar(f, vista);
  }
  function mudarVista(v: Vista) {
    setVista(v);
    gravar(filtro, v);
  }
  function alternar(s: SituacaoObra) {
    const situacoes = filtro.situacoes.includes(s) ? filtro.situacoes.filter((x) => x !== s) : SITUACOES.filter((x) => x === s || filtro.situacoes.includes(x));
    mudarFiltro({ ...filtro, situacoes });
  }
  function alternarTipo(token: string) {
    mudarFiltro({ ...filtro, tipos: filtro.tipos.includes(token) ? filtro.tipos.filter((x) => x !== token) : [...filtro.tipos, token] });
  }
  const filtros = (
    <EscolhaObraFiltros filtro={filtro} onChange={mudarFiltro} concessoes={concessoes} rodovias={rodovias}
      contagem={contagem} tipos={tipos} onLimpar={() => mudarFiltro(PADRAO_PAINEL)} />
  );

  return (
    <div className="flex flex-col min-h-full lg:h-full bg-parchment">
      <CabecalhoObras titulo="Dashboard geral" marca={marca} concessaoId={filtro.concessao}>
        <Link href="/obras" className="btn btn-outline btn-sm min-h-11!">
          <ObrasIcon width={20} height={20} /> Escolher obra
        </Link>
      </CabecalhoObras>

      <main className="flex-1 min-h-0">
        {obras.length === 0 ? (
          <div className="p-6 max-w-[480px]">
            <EmptyState
              titulo="Nenhuma obra cadastrada"
              descricao="Cadastre a malha e as obras da concessão para ver os indicadores aqui."
              acao={<Link href="/admin/implantacao" className="btn btn-sm">Configurar concessão</Link>}
            />
          </div>
        ) : (
          <div className="h-full grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_440px]">
            <div className="h-[45dvh] lg:h-full min-h-0 min-w-0 order-2 lg:order-1">
              <EscolhaObraMapa
                obras={filtradas}
                contagem={contagem}
                situacoesAtivas={filtro.situacoes}
                onAlternarSituacao={alternar}
                destacada={destacada}
                onDestacar={setDestacada}
                onEntrar={(id) => void entrar(id)}
                entrando={entrando}
                tipos={tipos}
                tiposAtivos={filtro.tipos}
                onAlternarTipo={alternarTipo}
                vista={vista}
                onMudarVista={mudarVista}
                pontos={pontosFiltrados}
                contagemCamadas={contagemCamadas ?? undefined}
                camadasAtivas={camadas}
                onAlternarCamada={(c) => setCamadas((a) => (a.includes(c) ? a.filter((x) => x !== c) : [...a, c]))}
                estadoPontos={estadoPontos}
                onRecarregarPontos={() => void recarregar()}
                obraAtiva={null}
              />
            </div>
            <div className="order-1 lg:order-2 min-w-0 lg:overflow-y-auto lg:border-l border-data bg-paper p-4 space-y-6">
              <details open={larga || undefined} className="group rounded-card border border-data p-3">
                <summary className="min-h-[44px] flex list-none items-center gap-2 text-app-card text-forest-ink cursor-pointer [&::-webkit-details-marker]:hidden">
                  <FiltrarIcon width={20} height={20} className="flex-none" />
                  Filtros
                  <SetaIcon className="ml-auto transition-transform duration-state ease-lattice group-open:rotate-90" />
                </summary>
                {filtros}
              </details>
              <section aria-label="Totais" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-3">
                <KpiCard size="sm" icone={<AmostraSituacao situacao="ativo" />} label="Obras ativas" value={fmt(t.porSituacao.ativo)} />
                <KpiCard size="sm" icone={<AmostraSituacao situacao="pausado" />} label="Pausadas" value={fmt(t.porSituacao.pausado)} />
                <KpiCard size="sm" icone={<AmostraSituacao situacao="encerrado" />} label="Encerradas" value={fmt(t.porSituacao.encerrado)} />
                <KpiCard size="sm" icone={<FichasEnsaioIcon width={18} height={18} className="flex-none text-forest-ink" />} label="Fichas" value={fichasIndisponiveis ? "—" : fmt(t.fichas)} />
                <KpiCard size="sm" icone={<NaoConformidadesIcon width={18} height={18} className={`flex-none ${qualidade && t.naoConformidades > 0 ? "text-status-block-dot" : "text-forest-ink"}`} />} label="Não conformidades" value={fichasIndisponiveis ? "—" : fmt(t.naoConformidades)} />
                <KpiCard size="sm" icone={<TarefasIcon width={18} height={18} className={`flex-none ${qualidade && t.pendencias > 0 ? "text-status-warn-dot" : "text-forest-ink"}`} />} label="Pendências" value={fichasIndisponiveis ? "—" : fmt(t.pendencias)} />
              </section>
              {fichasIndisponiveis && (
                <p role="status" className="text-app-label text-status-warn-text">
                  Indicadores de qualidade indisponíveis agora. Recarregue a página em instantes.
                </p>
              )}
              {erro && <p role="alert" className="text-app-label text-status-block-text">{erro}</p>}
              <section aria-labelledby="painel-concessoes" className="space-y-2">
                <TituloSecao id="painel-concessoes" icone={<ConcessoesIcon width={20} height={20} />}>Por concessão</TituloSecao>
                <TabelaConcessoes linhas={linhas} />
                {difereDoPadrao(filtro) && (
                  <p role="note" className="text-app-label text-lichen">
                    Fichas, não conformidades e pendências seguem só o filtro de concessão.
                  </p>
                )}
              </section>
              <CamadasMateriais contagem={contagemCamadas} />
              <section aria-labelledby="painel-tipos" className="space-y-2">
                <TituloSecao id="painel-tipos" icone={<ObrasIcon width={20} height={20} />}>Obras por tipo</TituloSecao>
                <ObrasPorTipo obras={filtradas} />
              </section>
            </div>
          </div>
        )}
      </main>
      <RodapePavicycle />
    </div>
  );
}
