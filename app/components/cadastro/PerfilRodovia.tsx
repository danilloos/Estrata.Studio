"use client";

import { useEffect, useRef, useState } from "react";
import {
  carregarTrechoAction,
  removerPontoGreideAction,
} from "@/lib/cadastro/greide/actions";
import type { DadosTrecho, PontoGreide, TrechoSnv } from "@/lib/cadastro/greide/schema";
import { JUSTIFICATIVA_MAX, JUSTIFICATIVA_MIN } from "@/lib/cadastro/greide/schema";
import { CENARIOS_GREIDE, CENARIO_ROTULO, TIPO_OBRA_ARTE_ROTULO, type CenarioGreide, type TipoObraArte } from "@/lib/cadastro/status";
import { TIPOS_OBRA_QUE_INTERROMPEM, obraNoKm } from "@/lib/domain/cadastro/perfil_obras";
import {
  calcularEscala,
  dominioDosPontos,
  textoExagero,
  trechosParaPrecarregar,
} from "@/lib/domain/cadastro/perfil_desenho";
import { formatDecimal, formatDecimalAte } from "@/lib/domain/format";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { AmostraLegenda, AmostraObra, AmostraTerreno, PerfilGrafico, LARGURA_SVG, type PontoAtivo } from "./PerfilGrafico";
import { PerfilEdicao, POR_QUE } from "./PerfilEdicao";
import { PerfilTopografiaTabela } from "./PerfilTopografiaTabela";

/**
 * "Perfil da rodovia": um trecho SNV por vez. O trecho aberto vem da página; o anterior e o seguinte são lidos em segundo
 * plano e ficam em memória (por trecho). Nunca a rodovia inteira. A escrita só existe para quem `podeEditar` (a página
 * decide com `podeAdministrar`; a action confere de novo).
 */
export interface PerfilRodoviaProps {
  eixoId: string;
  eixoCodigo: string;
  trechos: TrechoSnv[];
  indiceInicial: number;
  inicial: DadosTrecho | null;
  podeEditar: boolean;
}

// topo de 26 px: o texto "Nome · 120 m" da obra de arte fica acima da barra, que começa no topo do desenho.
const MARGEM = { esq: 56, dir: 16, topo: 26, base: 40 };
const OPCOES = { largura: LARGURA_SVG, alturaPadrao: 300, alturaMin: 200, alturaMax: 700, margem: MARGEM };

const th = "py-1.5 pr-3 text-app-eyebrow font-mono uppercase text-lichen";
const td = "py-1.5 pr-3 text-app-cell font-mono tabular-nums";

const km3 = (v: number) => formatDecimal(v, 3);
const rampa = (v: number | null) => (v === null ? "—" : formatDecimalAte(v, 4));
const porKm = (a: PontoGreide, b: PontoGreide) => a.km - b.km;

export function PerfilRodovia({ eixoId, eixoCodigo, trechos, indiceInicial, inicial, podeEditar }: PerfilRodoviaProps) {
  const [indice, setIndice] = useState(indiceInicial);
  const [memoria, setMemoria] = useState<Record<string, DadosTrecho>>(() => (inicial ? { [inicial.trecho]: inicial } : {}));
  const [falhas, setFalhas] = useState<Record<string, string>>({});
  const [tentativa, setTentativa] = useState(0);
  const pedidos = useRef(new Set<string>());
  const vivo = useRef(true);
  const [visiveis, setVisiveis] = useState<Record<CenarioGreide, boolean>>({ PLANEJADO: true, EXECUTADO: true });
  // Vale só onde há terreno primitivo: aí o relevo estimado começa desligado. Sem topografia, ele é a única linha e fica sempre ligado.
  const [terrenoMarcos, setTerrenoMarcos] = useState(false);
  const [terrenoTopografia, setTerrenoTopografia] = useState(true);
  const [exagero10, setExagero10] = useState(false);
  const [cenarioTabela, setCenarioTabela] = useState<CenarioGreide>(
    () => CENARIOS_GREIDE.find((c) => (inicial?.greide[c].length ?? 0) > 0) ?? "PLANEJADO"
  );
  const [ativo, setAtivo] = useState<PontoAtivo | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [removendo, setRemovendo] = useState<PontoGreide | null>(null);

  const atual = trechos[indice];
  const dados = atual ? memoria[atual.trecho_snv] : undefined;

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  // Carga: o trecho aberto primeiro, depois o anterior e o seguinte. Um pedido por trecho; o que falha sai da fila.
  useEffect(() => {
    const alvos = [indice, ...trechosParaPrecarregar(indice, trechos.length)];
    for (const i of alvos) {
      const nome = trechos[i]?.trecho_snv;
      if (!nome || memoria[nome] || pedidos.current.has(nome) || falhas[nome]) continue;
      pedidos.current.add(nome);
      void carregarTrechoAction(eixoId, nome).then((r) => {
        if (!vivo.current) return;
        if (r.ok) {
          setMemoria((m) => ({ ...m, [nome]: r.dados }));
        } else {
          pedidos.current.delete(nome);
          // Falha do trecho vizinho é silenciosa: tenta de novo quando a pessoa chegar nele.
          if (i === indice) setFalhas((f) => ({ ...f, [nome]: r.error }));
        }
      });
    }
  }, [indice, trechos, eixoId, memoria, falhas, tentativa]);

  if (!atual) return null;

  const irPara = (i: number) => {
    setIndice(i);
    setAtivo(null);
    setMensagem(null);
  };
  const tentarDeNovo = () => {
    pedidos.current.delete(atual.trecho_snv);
    setFalhas((f) => {
      const { [atual.trecho_snv]: _descartada, ...resto } = f;
      return resto;
    });
    setTentativa((n) => n + 1);
  };

  function aoGravar(trecho: string, cenario: CenarioGreide, pontos: PontoGreide[], texto: string) {
    setMemoria((m) => {
      const t = m[trecho];
      return t ? { ...m, [trecho]: { ...t, greide: { ...t.greide, [cenario]: [...pontos].sort(porKm) } } } : m;
    });
    setAtivo(null);
    setMensagem(texto);
  }

  async function remover(p: PontoGreide, justificativa: string): Promise<string | null> {
    const r = await removerPontoGreideAction({
      eixoId,
      trecho: atual.trecho_snv,
      cenario: cenarioTabela,
      km: p.km,
      justificativa,
    });
    if (!r.ok) return r.error;
    aoGravar(atual.trecho_snv, cenarioTabela, r.pontos, r.mensagem);
    return null;
  }

  const falha = falhas[atual.trecho_snv];
  const limites = { kmIni: atual.km_snv_ini, kmFim: atual.km_snv_fim };

  let corpo: React.ReactNode;
  if (!dados) {
    corpo = falha ? (
      <div role="alert" className="rounded-card bg-paper elev-lattice p-5">
        <p className="text-app-body text-status-block-text">{falha}</p>
        <p className="mt-1 text-app-label text-lichen">Confira a conexão e tente de novo.</p>
        <button type="button" className="btn btn-outline btn-sm mt-3" onClick={tentarDeNovo}>
          Tentar de novo
        </button>
      </div>
    ) : (
      <p role="status" className="rounded-card bg-paper elev-lattice p-5 text-app-body text-lichen">
        Carregando o trecho {atual.trecho_snv}…
      </p>
    );
  } else {
    const topografia = dados.topografia ?? [];
    const temTopografia = topografia.length > 0;
    const desatualizados = dados.topografiaDesatualizados ?? 0;
    const dom = dominioDosPontos([dados.terreno, topografia, ...CENARIOS_GREIDE.map((c) => dados.greide[c])]);
    const semCota = dom === null;
    const kmMin = Math.min(atual.km_snv_ini, atual.km_snv_fim);
    const kmMax = Math.max(atual.km_snv_ini, atual.km_snv_fim);
    const dominio = {
      kmMin: dom ? Math.min(dom.kmMin, kmMin) : kmMin,
      kmMax: dom ? Math.max(dom.kmMax, kmMax) : kmMax,
      cotaMin: dom?.cotaMin ?? 0,
      cotaMax: dom?.cotaMax ?? 10,
    };
    const escala = calcularEscala(dominio, { ...OPCOES, exagero10 });
    const pontos = dados.greide[cenarioTabela];
    const pontoAtivo = ativo ? dados.greide[ativo.cenario].find((p) => p.km === ativo.km) : undefined;

    corpo = (
      <>
        <div className="rounded-card bg-paper elev-lattice p-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2" data-testid="legenda">
            {CENARIOS_GREIDE.filter((c) => dados.greide[c].length > 0).map((c) => (
              <label key={c} className="inline-flex items-center gap-2 text-app-body text-forest-ink">
                <input type="checkbox" checked={visiveis[c]} onChange={() => setVisiveis((v) => ({ ...v, [c]: !v[c] }))} />
                <AmostraLegenda cenario={c} />
                <span>{CENARIO_ROTULO[c]}</span>
              </label>
            ))}
            {temTopografia ? (
              <>
                <label className="inline-flex min-h-[44px] items-center gap-2 text-app-body text-forest-ink">
                  <input type="checkbox" checked={terrenoMarcos} onChange={() => setTerrenoMarcos((v) => !v)} />
                  <AmostraTerreno fonte="marcos" />
                  <span>Relevo estimado (marcos)</span>
                </label>
                <label className="inline-flex min-h-[44px] items-center gap-2 text-app-body text-forest-ink">
                  <input type="checkbox" checked={terrenoTopografia} onChange={() => setTerrenoTopografia((v) => !v)} />
                  <AmostraTerreno fonte="topografia" />
                  <span>Terreno primitivo</span>
                </label>
              </>
            ) : (
              <span className="inline-flex items-center gap-2 text-app-body text-lichen">
                <svg width="34" height="12" viewBox="0 0 34 12" aria-hidden className="text-lichen">
                  <line x1="1" y1="6" x2="33" y2="6" stroke="currentColor" strokeWidth="1.5" />
                </svg>
                Relevo estimado (marcos)
              </span>
            )}
            <label className="ml-auto inline-flex items-center gap-2 text-app-body text-forest-ink">
              <input type="checkbox" checked={exagero10} onChange={() => setExagero10((v) => !v)} />
              <span>Exagero 10x</span>
            </label>
          </div>
          <p className="mt-2 text-app-label text-lichen" data-testid="exagero-vertical">
            {textoExagero(escala, exagero10)}
          </p>
          {semCota && (
            <p className="mt-2 text-app-body text-lichen">Este trecho ainda não tem terreno nem ponto de projeto.</p>
          )}
          {/* No celular o desenho mantém largura mínima e rola de lado: encolhido, os números dos eixos ficam ilegíveis. */}
          <div className="relative mt-2">
          <div className="overflow-x-auto">
            <div className="min-w-[640px] lg:min-w-0">
            <PerfilGrafico
              trecho={atual.trecho_snv}
              escala={escala}
              terreno={dados.terreno}
              greide={dados.greide}
              obras={dados.obras}
              visiveis={visiveis}
              ativo={ativo}
              onAtivar={setAtivo}
              semCota={semCota}
              topografia={topografia}
              mostrarMarcos={!temTopografia || terrenoMarcos}
              mostrarTopografia={terrenoTopografia}
            />
            </div>
          </div>
          <div
            aria-hidden
            data-testid="sombra-rolagem"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-linear-to-r from-transparent to-paper lg:hidden"
          />
          </div>
          <p className="mt-1 text-app-label text-lichen lg:hidden">Arraste para ver o trecho inteiro</p>
          {dados.obras?.length ? (
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1" data-testid="legenda-obras">
              {dados.obras.some((o) => TIPOS_OBRA_QUE_INTERROMPEM.includes(o.tipo)) && (
                <span className="inline-flex items-center gap-2 text-app-body text-forest-ink">
                  <AmostraObra interrompe />
                  Ponte ou viaduto
                </span>
              )}
              {dados.obras.some((o) => !TIPOS_OBRA_QUE_INTERROMPEM.includes(o.tipo)) && (
                <span className="inline-flex items-center gap-2 text-app-body text-forest-ink">
                  <AmostraObra interrompe={false} />
                  Passarela
                </span>
              )}
            </div>
          ) : null}
          {temTopografia && terrenoTopografia && dados.obras?.some((o) => TIPOS_OBRA_QUE_INTERROMPEM.includes(o.tipo)) && (
            <p className="mt-1 text-app-label text-lichen" data-testid="nota-terreno-sob-obra">
              Sob ponte ou viaduto, o levantamento passou sobre a obra.
            </p>
          )}
          {dados.obras?.length ? (
            <ul className="mt-2 grid gap-1 text-app-body text-forest-ink sm:grid-cols-2" data-testid="lista-obras-trecho">
              {dados.obras.map((o, i) => (
                <li key={i} className="rounded-sm bg-parchment px-3 py-1.5">
                  <span className="font-semibold">{TIPO_OBRA_ARTE_ROTULO[o.tipo as TipoObraArte] ?? o.tipo}</span>
                  {" · "}
                  {o.nome || "Sem nome"}
                  <span className="block text-app-label text-lichen">
                    km {formatDecimal(o.kmInicial, 3)} a {formatDecimal(o.kmFinal, 3)}
                    {o.extensaoM == null ? "" : ` · ${formatDecimal(Math.round(o.extensaoM), 0)} m`}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-1 min-h-5 text-app-label text-forest-ink" data-testid="ponto-ativo" aria-live="polite">
            {ativo && pontoAtivo
              ? `${CENARIO_ROTULO[ativo.cenario]}: km ${km3(pontoAtivo.km)}, cota ${km3(pontoAtivo.cota)} m, rampa de entrada ${
                  pontoAtivo.rampa_entrada_pct === null ? "—" : `${rampa(pontoAtivo.rampa_entrada_pct)}%`
                }, rampa de saída ${pontoAtivo.rampa_saida_pct === null ? "—" : `${rampa(pontoAtivo.rampa_saida_pct)}%`}, ${
                  pontoAtivo.comp_curva_m > 0 ? `curva de ${formatDecimalAte(pontoAtivo.comp_curva_m, 3)} m` : "sem curva"
                }.`
              : "Passe o mouse ou foque num ponto para ver km, cota, rampas e curva."}
          </p>
        </div>

        {desatualizados > 0 && (
          <p role="note" data-testid="aviso-topografia-desatualizada" className="mt-3 rounded-card border border-data bg-parchment p-3 text-app-body text-forest-ink">
            <span aria-hidden>ⓘ </span>
            {desatualizados === 1 ? "1 ponto de topografia aguarda recálculo" : `${desatualizados} pontos de topografia aguardam recálculo`}
          </p>
        )}

        {(dados.marcosFora?.length ?? 0) > 0 && (
          <div
            role="note"
            data-testid="aviso-marcos-fora"
            className="mt-3 rounded-card border border-data bg-parchment p-3 text-app-body text-forest-ink"
          >
            <p className="font-medium">
              <span aria-hidden>ⓘ </span>
              Aviso: marcos no mesmo ponto
            </p>
            <p className="mt-1 text-app-label text-lichen">
              Quando dois marcos caem no mesmo ponto do SNV, o perfil usa a cota do marco de menor km. Estes ficaram de fora:
            </p>
            <ul className="mt-1 list-disc pl-5 font-mono tabular-nums text-app-cell">
              {dados.marcosFora!.map((m) => (
                <li key={`${m.kmSnv}-${m.kmMarcoFora}`}>
                  km SNV {km3(m.kmSnv)} · marco usado: km {km3(m.kmMarcoUsado)} · marco de fora: km {km3(m.kmMarcoFora)}, cota{" "}
                  {km3(m.cotaFora)} m
                </li>
              ))}
            </ul>
          </div>
        )}

        {mensagem && (
          <p role="status" className="mt-3 text-app-body text-forest-ink">
            {mensagem}
          </p>
        )}

        <section className="mt-6" aria-label="Greide de projeto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              ariaLabel="Cenário da tabela"
              value={cenarioTabela}
              onChange={(c) => {
                setCenarioTabela(c);
                setMensagem(null);
              }}
              options={CENARIOS_GREIDE.map((c) => ({ value: c, label: CENARIO_ROTULO[c] }))}
            />
            {podeEditar && (
              <PerfilEdicao
                eixoId={eixoId}
                trecho={atual.trecho_snv}
                cenario={cenarioTabela}
                limites={limites}
                onGravado={aoGravar}
              />
            )}
          </div>
          {pontos.length === 0 ? (
            <p className="mt-3 text-app-body text-lichen">
              Sem ponto de projeto no cenário {CENARIO_ROTULO[cenarioTabela].toLowerCase()} neste trecho.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-right" aria-label={`Pontos do greide — ${CENARIO_ROTULO[cenarioTabela]}`}>
                <thead>
                  <tr>
                    <th scope="col" className={`${th} text-right`}>Km</th>
                    <th scope="col" className={`${th} text-right`}>Cota (m)</th>
                    <th scope="col" className={`${th} text-right`}>Curva (m)</th>
                    <th scope="col" className={`${th} text-right`}>Rampa de entrada (%)</th>
                    <th scope="col" className={`${th} text-right`}>Rampa de saída (%)</th>
                    {podeEditar && <th scope="col" className={`${th} text-right`}>Ação</th>}
                  </tr>
                </thead>
                <tbody>
                  {pontos.map((p) => (
                    <tr key={p.km} className="data-border">
                      <td className={td}>{km3(p.km)}</td>
                      <td className={td}>{km3(p.cota)}</td>
                      <td className={td}>{formatDecimalAte(p.comp_curva_m, 3)}</td>
                      <td className={td}>{rampa(p.rampa_entrada_pct)}</td>
                      <td className={td}>{rampa(p.rampa_saida_pct)}</td>
                      {podeEditar && (
                        <td className="py-1.5 pr-3">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            aria-label={`Remover ponto do km ${km3(p.km)}`}
                            onClick={() => setRemovendo(p)}
                          >
                            Remover
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="mt-6" aria-label="Relevo estimado (marcos)">
          {dados.terreno.length === 0 ? (
            <p className="text-app-body text-lichen">Sem cota dos marcos neste trecho.</p>
          ) : (
            <div className="max-h-64 overflow-auto">
              <p className="mb-2 text-left text-app-label text-lichen" data-testid="legenda-marcos">Relevo estimado (marcos): cota estimada de cada marco.</p>
              <table className="w-full border-collapse text-right" aria-label="Relevo estimado (marcos)">
                <thead>
                  <tr>
                    <th scope="col" className={`${th} text-right`}>Km</th>
                    <th scope="col" className={`${th} text-right`}>Cota (m)</th>
                  </tr>
                </thead>
                <tbody>
                  {dados.terreno.map((p) => {
                    const obra = obraNoKm(p.km, dados.obras ?? []);
                    return (
                      <tr key={p.km} className="data-border">
                        <td className={td}>{km3(p.km)}</td>
                        <td className={td}>
                          {obra && (
                            <>
                              <span className="pill-category mr-2">{TIPO_OBRA_ARTE_ROTULO[obra.tipo as TipoObraArte]}</span>
                              {obra.nome && (
                                <span className="mr-2 inline-block max-w-[16ch] truncate align-bottom font-sans text-app-label text-lichen" title={obra.nome}>
                                  {obra.nome}
                                </span>
                              )}
                            </>
                          )}
                          {km3(p.cota)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <PerfilTopografiaTabela trecho={atual.trecho_snv} kmIni={kmMin} kmFim={kmMax} topografia={topografia} />
      </>
    );
  }

  return (
    <div data-testid="perfil-rodovia">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="block text-app-label font-medium text-lichen">Trecho SNV</span>
          <select
            value={atual.trecho_snv}
            onChange={(e) => irPara(Math.max(0, trechos.findIndex((t) => t.trecho_snv === e.target.value)))}
            className="mt-1 px-3 py-2 rounded-input border border-data text-app-body font-mono"
          >
            {trechos.map((t) => (
              <option key={t.trecho_snv} value={t.trecho_snv}>
                {t.trecho_snv} (km {km3(t.km_snv_ini)} a {km3(t.km_snv_fim)})
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn btn-outline btn-sm" aria-label="Trecho anterior" disabled={indice === 0} onClick={() => irPara(indice - 1)}>
          ← Anterior
        </button>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          aria-label="Próximo trecho"
          disabled={indice === trechos.length - 1}
          onClick={() => irPara(indice + 1)}
        >
          Próximo →
        </button>
        <p className="text-app-label text-lichen">
          Eixo <span className="font-mono">{eixoCodigo}</span> · trecho {indice + 1} de {trechos.length}
        </p>
      </div>

      {corpo}

      {podeEditar && (
        <ConfirmDialog
          open={removendo !== null}
          onOpenChange={(o) => {
            if (!o) setRemovendo(null);
          }}
          titulo="Remover ponto do greide"
          descricao={
            removendo
              ? `Remove o ponto do km ${km3(removendo.km)} do cenário ${CENARIO_ROTULO[cenarioTabela].toLowerCase()}. O sistema recalcula as rampas dos vizinhos.`
              : ""
          }
          justificativaLabel={POR_QUE}
          confirmarLabel="Remover"
          justificativaMin={JUSTIFICATIVA_MIN}
          justificativaMax={JUSTIFICATIVA_MAX}
          onConfirmar={(j) => (removendo ? remover(removendo, j) : null)}
        />
      )}
    </div>
  );
}
