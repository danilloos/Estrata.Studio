"use client";

import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useEscolhaObra } from "@/lib/hooks/useEscolhaObra";
import {
  FILTRO_PADRAO, filtrarObras, filtroDeParams, filtroParaParams,
  SITUACOES, type FiltroEscolha, type ObraEscolha, type SituacaoObra,
} from "@/lib/domain/obra/escolha";
import {
  LOTE_CONCESSAO, TH_SEM, acessosDoPacote, agruparConcessoes, agruparNiveis, nivelDeParams, nivelEfetivo, nivelParaParams,
  niveisParaGeoJson, obrasDoNivel, rotuloPacote, selecionavel, type EstadoNivel, type NiveisEscolha,
} from "@/lib/domain/obra/hierarquia";
import { resumoLocalizacao } from "@/lib/domain/obra/localizacao";
import {
  FILTRO_PONTOS_PADRAO, aplicarParamsDePontos, contarPorCamada, filtrarPontos, filtroPontosDeParams, vistaDeParams,
  type AcaoAbrir, type CamadaId, type FiltroPontos, type PontoMaterial, type Vista,
} from "@/lib/domain/obra/pontos";
import { EscolhaObraFiltros } from "./EscolhaObraFiltros";
import { EscolhaObraLista } from "./EscolhaObraLista";
import { ListaNiveis } from "./ListaNiveis";
import { TrilhaNiveis } from "./TrilhaNiveis";
import { caixaDoNivel } from "./mapa_camadas";
import {
  avisoDoNivel, dicaLote, dicaTh, itensConcessao, itensLote, itensTh, montarTrilha, plural, textoKmDoTh,
} from "./niveis_itens";
import type { AlvoNivel } from "./EscolhaObraMapa";
import { FiltrosMateriais, VALORES_PERMITIDOS } from "./FiltrosMateriais";
import { ListaPontos } from "./ListaPontos";
import { usePontosMateriais } from "./usePontosMateriais";
import { useTelaLarga } from "./useTelaLarga";
import Link from "next/link";
import { CabecalhoObras } from "./CabecalhoObras";
import { SemObras } from "./EscolhaObraTopo";
import { IconeUi } from "./IconeUi";
import { RodapePavicycle } from "./RodapePavicycle";
import { MARCA_NEUTRA, type MarcaCliente as Marca } from "@/lib/obra/marca";

const EscolhaObraMapa = dynamic(() => import("./EscolhaObraMapa"), {
  ssr: false,
  loading: () => <div aria-busy="true" className="h-full" />,
});

export interface EscolhaObraPainelProps {
  obras: ObraEscolha[];
  /** Lotes e trechos homogêneos da escolha por níveis (T-281). */
  niveis: NiveisEscolha;
  nextPath: string;
  podeConfigurar: boolean;
  userEmail: string | null;
  /** Usuário da sessão (o servidor entrega): o "Sair" apaga só os rascunhos dele. */
  userId?: string | null;
  /** Obra ativa (cookie) com a concessão dela; null = nenhuma (T-212). */
  obraAtiva: { id: string; projeto_id: string } | null;
  /** Pontos já lidos no servidor (link com `vista=materiais`); undefined = não lidos, null = falha. */
  pontosIniciais?: PontoMaterial[] | null;
  /** T-210 — logos do cliente e das concessões no topo. */
  marca?: Marca;
  /** T-210 — admin do cliente / Master Admin: mostra "Dashboard geral". */
  podeVerPainel?: boolean;
}

/** Sem nenhuma restrição: serve para contar o total de obras de um nível. */
const FILTRO_TODOS: FiltroEscolha = { ...FILTRO_PADRAO, situacoes: [...SITUACOES] };
const PALAVRA_LOTE_PADRAO = "Lote";

function semTrechoHomogeneo(n: number): string {
  return n === 1 ? "Esta obra não tem trecho homogêneo na malha neste km." : "Estas obras não têm trecho homogêneo na malha neste km.";
}

export function EscolhaObraPainel({
  obras, niveis, nextPath, podeConfigurar, userEmail, userId, obraAtiva, pontosIniciais, marca = MARCA_NEUTRA, podeVerPainel = false,
}: EscolhaObraPainelProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const chaveUrl = searchParams.toString();
  const estadoUrl = useMemo(() => nivelDeParams(new URLSearchParams(chaveUrl)), [chaveUrl]);
  const [filtro, setFiltro] = useState<FiltroEscolha>(() => filtroDeParams(new URLSearchParams(searchParams.toString())));
  const [vista, setVista] = useState<Vista>(() => vistaDeParams(new URLSearchParams(searchParams.toString())));
  const [filtroPontos, setFiltroPontos] = useState<FiltroPontos>(
    () => filtroPontosDeParams(new URLSearchParams(searchParams.toString()), VALORES_PERMITIDOS),
  );
  const { pontos, estado: estadoPontos, recarregar } = usePontosMateriais(vista, pontosIniciais);
  const [pontoDestacado, setPontoDestacado] = useState<string | null>(null);
  const larga = useTelaLarga();
  const [destacada, setDestacada] = useState<string | null>(null);

  const { concessoes, rodovias, contagem, tipos, entrando, erro, entrar } = useEscolhaObra(obras, nextPath);
  // A concessão é o 1º nível e mora só na URL (Voltar do navegador a muda); id velho é ignorado.
  const concessaoUrl = estadoUrl.concessao && concessoes.some((c) => c.id === estadoUrl.concessao) ? estadoUrl.concessao : null;
  const nivelUrl = useMemo<EstadoNivel>(
    () => ({ concessao: concessaoUrl, lote: estadoUrl.lote, th: estadoUrl.th, pacote: estadoUrl.pacote }),
    [concessaoUrl, estadoUrl.lote, estadoUrl.th, estadoUrl.pacote],
  );
  const efetivo = useMemo<FiltroEscolha>(() => ({ ...filtro, concessao: concessaoUrl }), [filtro, concessaoUrl]);
  // Os níveis recebem o filtro sem a concessão: quem restringe a concessão é o estado do nível.
  const filtroNiveis = useMemo<FiltroEscolha>(() => ({ ...filtro, concessao: null }), [filtro]);
  const nivel = useMemo(() => nivelEfetivo(obras, niveis, filtroNiveis, nivelUrl), [obras, niveis, filtroNiveis, nivelUrl]);
  const grupos = useMemo(() => agruparNiveis(obras, niveis, filtroNiveis), [obras, niveis, filtroNiveis]);
  // Identidade estável: o mapa re-envia o GeoJSON inteiro a cada nova referência.
  const filtradas = useMemo(() => obrasDoNivel(obras, niveis, filtroNiveis, nivel.estado), [obras, niveis, filtroNiveis, nivel.estado]);
  const totalNivel = useMemo(() => obrasDoNivel(obras, niveis, FILTRO_TODOS, nivel.estado).length, [obras, niveis, nivel.estado]);
  // T-282: acessos do pacote do trecho (sem obra principal, com trecho), nos níveis de obra e de pacote.
  const doPacote = useMemo(() => acessosDoPacote(obras, niveis, filtroNiveis, nivel.estado), [obras, niveis, filtroNiveis, nivel.estado]);
  const totalPacote = useMemo(() => acessosDoPacote(obras, niveis, FILTRO_TODOS, nivel.estado).length, [obras, niveis, nivel.estado]);
  const noPacote = nivel.nivel === "pacote";
  const noNivelObra = nivel.nivel === "obra" || noPacote;
  // No nível de obra o mapa desenha as obras e os acessos do pacote; no de pacote, só os acessos.
  const obrasNoMapa = useMemo(() => (noPacote ? doPacote : [...filtradas, ...doPacote]), [noPacote, doPacote, filtradas]);
  const acessosPorObra = useMemo(() => {
    const n: Record<string, number> = {};
    for (const o of obras) if (!selecionavel(o) && o.principal_id) n[o.principal_id] = (n[o.principal_id] ?? 0) + 1;
    return n;
  }, [obras]);
  const niveisGeo = useMemo(() => niveisParaGeoJson(niveis, nivel.estado), [niveis, nivel.estado]);
  const caixaNivel = useMemo(() => caixaDoNivel(niveisGeo, nivel.nivel, obrasNoMapa), [niveisGeo, nivel.nivel, obrasNoMapa]);
  const pontosFiltrados = useMemo(() => filtrarPontos(pontos, efetivo, filtroPontos), [pontos, efetivo, filtroPontos]);
  const contagemCamadas = useMemo(() => contarPorCamada(pontos), [pontos]);

  const palavraDe = (projetoId: string | null) => niveis.projetos.find((p) => p.id === projetoId)?.rotulo_lote || PALAVRA_LOTE_PADRAO;
  const palavra = palavraDe(nivel.estado.concessao);
  const gruposDoProjeto = grupos.filter((g) => g.projeto_id === nivel.estado.concessao);
  const grupoLote = gruposDoProjeto.find((g) => g.chave === nivel.estado.lote);
  const grupoTh = grupoLote?.ths.find((t) => t.chave === nivel.estado.th);
  const dicasNivel = useMemo(() => {
    const d: Record<string, string> = {};
    for (const g of grupos) {
      d[`${g.projeto_id}|${g.chave}`] = dicaLote(g, palavraDe(g.projeto_id));
      for (const t of g.ths) d[t.chave] = dicaTh(t);
    }
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `palavraDe` só lê `niveis`.
  }, [grupos, niveis]);

  /** Monta a URL: filtros + vista + pontos + nível + `next` preservado. */
  function montarUrl(f: FiltroEscolha, v: Vista, fp: FiltroPontos, n: EstadoNivel): string {
    const params = aplicarParamsDePontos(filtroParaParams({ ...f, concessao: null }), v, fp);
    for (const [chave, valor] of nivelParaParams(n)) params.set(chave, valor);
    const next = searchParams.get("next");
    if (next) params.set("next", next);
    const qs = params.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  }
  /** Único escritor da URL para filtros e vista (sem trocar de nível). */
  function escreverUrl(f: FiltroEscolha, v: Vista, fp: FiltroPontos) {
    // Sem round trip: a rota é force-dynamic e router.replace re-renderizaria no servidor
    // (segundos) antes de a URL mudar. O Next integra o history nativo ao useSearchParams.
    window.history.replaceState(null, "", montarUrl(f, v, fp, nivelUrl));
  }
  /** Troca de nível: pushState, para o botão Voltar do navegador devolver um nível (o Next 15 também sincroniza o push). */
  function irPara(novo: EstadoNivel, f: FiltroEscolha = efetivo) {
    const url = montarUrl(f, vista, filtroPontos, novo);
    if (url === (chaveUrl ? `${pathname}?${chaveUrl}` : pathname)) return;
    window.history.pushState(null, "", url);
  }
  /** Subida pela trilha: o alvo traz o nível efetivo; a concessão só entra na URL havendo mais de uma (nível pulado não se escreve). */
  function irParaTrilha(alvo: EstadoNivel) {
    irPara({ ...alvo, concessao: concessoes.length > 1 ? alvo.concessao : null });
  }
  /** Descida pelo mapa ou pela lista; o `th` só vale com `lote`, então escreve o lote efetivo. */
  function descer(alvo: { lote?: string; th?: string; concessao?: string }) {
    const lote = alvo.lote ?? (alvo.th ? nivel.estado.lote : nivelUrl.lote);
    irPara({ concessao: alvo.concessao ?? nivelUrl.concessao, lote, th: alvo.th ?? null, pacote: false });
  }
  /** "Ver acessos": abre a lista do pacote do trecho (pushState, o Voltar devolve a lista de obras). */
  function verPacote() {
    irPara({ concessao: nivelUrl.concessao, lote: nivel.estado.lote, th: nivel.estado.th, pacote: true });
  }
  function descerPeloMapa(a: AlvoNivel) {
    if (nivel.nivel === "concessao") descer({ concessao: a.projetoId, lote: a.loteChave });
    else if (nivel.nivel === "lote") descer({ lote: a.loteChave });
    else descer({ th: a.thId });
  }

  function mudarFiltro(f: FiltroEscolha) {
    setFiltro(f);
    // A concessão é o nível 0: trocá-la pelo seletor também troca de nível.
    if (f.concessao !== efetivo.concessao) return irPara({ concessao: f.concessao, lote: null, th: null, pacote: false }, f);
    escreverUrl(f, vista, filtroPontos);
  }
  function mudarVista(v: Vista) {
    setVista(v);
    escreverUrl(efetivo, v, filtroPontos);
  }
  function mudarFiltroPontos(fp: FiltroPontos) {
    setFiltroPontos(fp);
    escreverUrl(efetivo, vista, fp);
  }
  function alternarCamada(c: CamadaId) {
    const camadas = filtroPontos.camadas.includes(c) ? filtroPontos.camadas.filter((x) => x !== c) : [...filtroPontos.camadas, c];
    mudarFiltroPontos({ ...filtroPontos, camadas });
  }
  function alternarTipo(token: string) {
    const tiposAtivos = efetivo.tipos.includes(token) ? efetivo.tipos.filter((t) => t !== token) : [...efetivo.tipos, token];
    mudarFiltro({ ...efetivo, tipos: tiposAtivos });
  }

  function alternarSituacao(s: SituacaoObra) {
    const situacoes = efetivo.situacoes.includes(s)
      ? efetivo.situacoes.filter((x) => x !== s)
      : SITUACOES.filter((x) => x === s || efetivo.situacoes.includes(x));
    mudarFiltro({ ...efetivo, situacoes });
  }

  function abrirPonto(a: AcaoAbrir) {
    if (a.tipo === "entrar") void entrar(a.obraId, a.href);
  }
  function limpar() {
    const limpo = { ...FILTRO_PADRAO, concessao: efetivo.concessao };
    if (vista === "obras") return mudarFiltro(limpo);
    setFiltro(limpo);
    setFiltroPontos(FILTRO_PONTOS_PADRAO);
    escreverUrl(limpo, vista, FILTRO_PONTOS_PADRAO);
  }
  const emMateriais = vista === "materiais";

  // ---- listas, trilha e aviso do nível atual ----
  const palavraMin = palavra.toLowerCase();
  const itensDoNivel = useMemo(() => {
    if (nivel.nivel === "concessao") return itensConcessao(agruparConcessoes(obras, niveis, filtroNiveis));
    if (nivel.nivel === "lote") return itensLote(gruposDoProjeto, palavra);
    return itensTh(grupoLote?.ths ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `gruposDoProjeto`/`grupoLote` derivam de `grupos` e `nivel`.
  }, [nivel.nivel, obras, niveis, filtroNiveis, grupos, nivel.estado, palavra]);
  const tituloNivel = nivel.nivel === "concessao" ? "Concessões" : nivel.nivel === "lote" ? `${palavra}s` : "Trechos homogêneos";
  const vazioNivel = nivel.nivel === "th" ? `Nenhuma obra desta ${palavraMin} passa nos filtros.` : "Nenhuma obra passa nos filtros.";
  const trilhaItens = montarTrilha({
    nivel, multiplasConcessoes: concessoes.length > 1, concessoes, grupos,
    alvoEfetivo: (e) => nivelEfetivo(obras, niveis, filtroNiveis, e).estado,
  });
  const nomeAtual = trilhaItens.at(-1)?.rotulo ?? tituloNivel;
  const contagemAtual = noPacote
    ? plural(doPacote.length, "acesso", "acessos")
    : nivel.nivel === "obra"
    ? plural(filtradas.length, "obra", "obras")
    : plural(itensDoNivel.length, nivel.nivel === "th" ? "trecho homogêneo" : nivel.nivel === "lote" ? palavraMin : "concessão",
      nivel.nivel === "th" ? "trechos homogêneos" : nivel.nivel === "lote" ? `${palavraMin}s` : "concessões");
  const avisoAtual = avisoDoNivel(nivel.nivel === "concessao" ? "Concessões" : nomeAtual, contagemAtual);
  const contextoObra = grupoTh
    ? [noPacote ? rotuloPacote(grupoTh.rotulo) : grupoTh.rotulo,
      grupoTh.chave === TH_SEM ? semTrechoHomogeneo(filtradas.length) : textoKmDoTh(grupoTh.faixas)].filter(Boolean).join(" · ")
    : grupoLote && nivel.estado.lote === LOTE_CONCESSAO ? grupoLote.rotulo : undefined;
  const vazioObra = noPacote
    ? "Nenhum acesso deste pacote passa nos filtros."
    : nivel.estado.th && nivel.estado.th !== TH_SEM
    ? "Nenhuma obra deste trecho passa nos filtros."
    : `Nenhuma obra desta ${palavraMin} passa nos filtros.`;
  // Linha do pacote depois das obras: só com trecho real e acessos visíveis (T-282).
  const linhaPacote = nivel.nivel === "obra" && grupoTh && grupoTh.chave !== TH_SEM && grupoTh.n_pacote > 0
    ? { titulo: rotuloPacote(grupoTh.rotulo), resumo: resumoLocalizacao(grupoTh.n_pacote, grupoTh.n_pacote_provisorios), onVer: verPacote }
    : undefined;

  // Depois de trocar de nível: foco no cabeçalho da lista e aviso falado (não no 1º render).
  const listaRef = useRef<HTMLDivElement>(null);
  const chaveNivel = `${nivel.nivel}|${nivel.estado.concessao}|${nivel.estado.lote}|${nivel.estado.th}|${nivel.estado.pacote}`;
  const chaveAnterior = useRef(chaveNivel);
  const [aviso, setAviso] = useState("");
  useEffect(() => {
    if (chaveAnterior.current === chaveNivel) return;
    chaveAnterior.current = chaveNivel;
    listaRef.current?.querySelector<HTMLElement>("h2")?.focus();
    setAviso(avisoAtual);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só muda no instante da troca de nível.
  }, [chaveNivel]);

  const filtros = (
    <EscolhaObraFiltros filtro={efetivo} onChange={mudarFiltro} concessoes={concessoes} rodovias={rodovias} contagem={contagem}
      tipos={tipos} esconderSituacao={emMateriais} onLimpar={limpar}>
      {emMateriais && <FiltrosMateriais filtro={filtroPontos} onChange={mudarFiltroPontos} />}
    </EscolhaObraFiltros>
  );

  return (
    <div className="flex flex-col h-full bg-parchment">
      <CabecalhoObras titulo="Escolha a obra" marca={marca} concessaoId={efetivo.concessao} userEmail={userEmail} userId={userId}>
        {podeVerPainel && <Link href="/painel" className="inline-flex items-center gap-1.5 min-h-[44px] px-3 border border-data rounded-lg text-[13px] font-medium text-forest-ink transition-colors duration-state ease-lattice motion-reduce:transition-none hover:bg-accent-50 active:scale-[0.97]"><IconeUi nome="painel" />Dashboard geral</Link>}
        {obraAtiva && <Link href="/home" className="inline-flex min-h-11 items-center text-[13px] text-forest-ink underline">Voltar para a obra atual</Link>}
      </CabecalhoObras>
      <main className="flex-1 min-h-0 flex flex-col">
        {obras.length === 0 ? (
          <SemObras podeConfigurar={podeConfigurar} />
        ) : (
          <>
          <div className="px-4 pt-1">
            <TrilhaNiveis itens={trilhaItens} onIr={irParaTrilha} />
            <p role="status" aria-live="polite" className="sr-only">{aviso}</p>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[280px_minmax(0,1fr)_340px]">
            <div className="p-4 lg:overflow-y-auto">
              {larga ? filtros : (
                <details>
                  <summary className="min-h-[44px] flex items-center text-[13px] font-semibold text-forest-ink cursor-pointer">Filtros</summary>
                  {filtros}
                </details>
              )}
            </div>
            <div className="h-[45dvh] lg:h-full min-h-0">
              <EscolhaObraMapa
                obras={obrasNoMapa}
                contagem={contagem}
                situacoesAtivas={efetivo.situacoes}
                onAlternarSituacao={alternarSituacao}
                destacada={destacada}
                onDestacar={setDestacada}
                onEntrar={(id) => void entrar(id)}
                entrando={entrando}
                tipos={tipos}
                tiposAtivos={efetivo.tipos}
                onAlternarTipo={alternarTipo}
                vista={vista}
                onMudarVista={mudarVista}
                pontos={pontosFiltrados}
                contagemCamadas={contagemCamadas}
                camadasAtivas={filtroPontos.camadas}
                onAlternarCamada={alternarCamada}
                estadoPontos={estadoPontos}
                onRecarregarPontos={() => void recarregar()}
                pontoDestacado={pontoDestacado}
                obraAtiva={obraAtiva}
                onAbrirPonto={abrirPonto}
                nivel={nivel.nivel}
                niveisGeo={niveisGeo}
                dicasNivel={dicasNivel}
                caixaNivel={caixaNivel}
                onEntrarNivel={descerPeloMapa}
              />
            </div>
            <div key={vista} ref={listaRef} className="p-4 lg:overflow-y-auto animate-overlay-enter motion-reduce:animate-none">
              {emMateriais ? (
                <ListaPontos
                  pontos={pontosFiltrados}
                  total={pontos.length}
                  estado={estadoPontos}
                  destacado={pontoDestacado}
                  onDestacar={setPontoDestacado}
                  obraAtiva={obraAtiva}
                  onAbrir={abrirPonto}
                  onLimpar={limpar}
                  onRecarregar={() => void recarregar()}
                  onVerObras={() => mudarVista("obras")}
                />
              ) : (
              noNivelObra ? (
              <EscolhaObraLista
                obras={noPacote ? doPacote : filtradas}
                total={noPacote ? totalPacote : totalNivel}
                substantivo={noPacote ? ["acesso", "acessos"] : undefined}
                pacote={linhaPacote}
                destacada={destacada}
                onDestacar={setDestacada}
                onEntrar={(id) => void entrar(id)}
                destino={nextPath}
                entrando={entrando}
                erro={erro}
                onLimpar={limpar}
                acessos={acessosPorObra}
                contexto={contextoObra}
                vazio={vazioObra}
              />
              ) : (
              <ListaNiveis
                titulo={tituloNivel}
                itens={itensDoNivel}
                onEscolher={(chave) => (nivel.nivel === "concessao" ? irPara({ concessao: chave, lote: null, th: null, pacote: false }) : nivel.nivel === "lote" ? descer({ lote: chave }) : descer({ th: chave }))}
                vazio={vazioNivel}
                onLimpar={limpar}
              />
              )
              )}
            </div>
          </div>
          </>
        )}
      </main>
      <RodapePavicycle />
    </div>
  );
}
