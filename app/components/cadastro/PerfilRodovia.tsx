"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { removerPontoGreideAction } from "@/lib/cadastro/greide/actions";
import type { PontoGreide } from "@/lib/cadastro/greide/schema";
import { JUSTIFICATIVA_MAX, JUSTIFICATIVA_MIN } from "@/lib/cadastro/greide/schema";
import { TIPO_OBRA_ARTE_ROTULO, type CenarioGreide, type TipoObraArte } from "@/lib/cadastro/status";
import { TIPOS_OBRA_QUE_INTERROMPEM, obraNoKm } from "@/lib/domain/cadastro/perfil_obras";
import { calcularEscala, dominioDosPontos, textoExagero } from "@/lib/domain/cadastro/perfil_desenho";
import {
  faixasCorteAterro,
  rotuloEixoCota,
  type DadosIntervalo,
  type PontoProjetoIntervalo,
} from "@/lib/domain/cadastro/perfil_intervalo";
import { RAIO_PERFIL_M } from "@/lib/domain/cadastro/perfil_superficie";
import { formatDate, formatDecimal, formatDecimalAte } from "@/lib/domain/format";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { AmostraFaixa, AmostraObra, AmostraProjeto, AmostraTerreno, PerfilGrafico, LARGURA_SVG } from "./PerfilGrafico";
import { PerfilEdicao, POR_QUE } from "./PerfilEdicao";
import { PerfilTopografiaTabela } from "./PerfilTopografiaTabela";

/**
 * "Perfil da rodovia": o terreno primitivo levantado (a base, sempre ligado) e o projeto a executar por cima, num intervalo de
 * marcos (km da concessão) que pode cruzar trechos SNV. A página lê o intervalo; aqui só se desenha. A escrita só existe para
 * quem `podeEditar` (a página decide com `podeAdministrar`; a action confere de novo) e grava no projeto a executar.
 */
export interface PerfilRodoviaProps {
  eixoId: string;
  intervalo: DadosIntervalo;
  podeEditar: boolean;
}

// topo de 26 px: o texto "Nome · 120 m" da obra de arte fica acima da barra, que começa no topo do desenho.
const MARGEM = { esq: 64, dir: 16, topo: 26, base: 40 };
/** Menor largura do desenho: abaixo disso os números dos eixos não cabem. */
const LARGURA_MIN = 280;

const th = "whitespace-nowrap py-1.5 pr-3 text-app-eyebrow font-mono uppercase text-lichen text-right";
const td = "py-1.5 pr-3 text-app-cell font-mono tabular-nums";
const caixa = "inline-flex min-h-[44px] items-center gap-2 text-app-body text-forest-ink";

const km3 = (v: number) => formatDecimal(v, 3);
const rampa = (v: number | null) => (v === null ? "—" : formatDecimalAte(v, 4));
/** Cota e rampas da tabela do projeto: sempre 2 casas, só na exibição (o valor gravado, o CSV e a edição não mudam). */
const dec2 = (v: number | null) => (v === null ? "—" : formatDecimal(v, 2));
/** O projeto a executar é o cenário PLANEJADO do greide; o EXECUTADO não aparece na tela. */
const PROJETO: CenarioGreide = "PLANEJADO";

export function PerfilRodovia({ eixoId, intervalo, podeEditar }: PerfilRodoviaProps) {
  const router = useRouter();
  const { terreno, projeto, obras, trechos } = intervalo;
  const [largura, setLargura] = useState(LARGURA_SVG);
  const [mostrarProjeto, setMostrarProjeto] = useState(true);
  const [mostrarFaixas, setMostrarFaixas] = useState(true);
  const [exagero10, setExagero10] = useState(false);
  const [ativo, setAtivo] = useState<number | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [removendo, setRemovendo] = useState<PontoProjetoIntervalo | null>(null);
  const [trechoEdicao, setTrechoEdicao] = useState(trechos[0]?.trecho ?? "");
  const medida = useRef<HTMLDivElement>(null);

  // O desenho segue a largura do contêiner: 1 unidade do desenho = 1 px, então o texto de 12 px é de 12 px de verdade.
  useEffect(() => {
    const el = medida.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver((entradas) => {
      const w = entradas[0]?.contentRect.width;
      if (w && w > 0) setLargura(Math.max(LARGURA_MIN, Math.round(w)));
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const origem = intervalo.terrenoSuperficie;
  const rotuloTerreno = origem ? `Terreno medido — levantamento ${origem.dtLevantamento ? `de ${formatDate(origem.dtLevantamento)}` : "sem data"}` : "Terreno primitivo";
  const temProjeto = projeto.length > 0;
  const faixas = useMemo(
    () => faixasCorteAterro(terreno, projeto, (km) => !!obraNoKm(km, obras)),
    [terreno, projeto, obras]
  );

  const dom = dominioDosPontos([terreno, projeto]);
  const semCota = dom === null;
  const escala = calcularEscala(
    { kmMin: intervalo.de, kmMax: intervalo.ate, cotaMin: dom?.cotaMin ?? 0, cotaMax: dom?.cotaMax ?? 10 },
    { largura, alturaPadrao: 300, alturaMin: 200, alturaMax: 700, margem: MARGEM, exagero10 }
  );
  const pontoAtivo = ativo === null ? undefined : projeto[ativo];
  const edicao = trechos.find((t) => t.trecho === trechoEdicao) ?? trechos[0];

  function aoGravar(_trecho: string, _cenario: CenarioGreide, _pontos: PontoGreide[], texto: string) {
    setAtivo(null);
    setMensagem(texto);
    router.refresh();
  }

  async function remover(p: PontoProjetoIntervalo, justificativa: string): Promise<string | null> {
    const r = await removerPontoGreideAction({ eixoId, trecho: p.trecho, cenario: PROJETO, km: p.kmSnv, justificativa });
    if (!r.ok) return r.error;
    aoGravar(p.trecho, PROJETO, r.pontos, r.mensagem);
    return null;
  }

  const temPonteOuViaduto = obras.some((o) => TIPOS_OBRA_QUE_INTERROMPEM.includes(o.tipo));
  const temPassarela = obras.some((o) => !TIPOS_OBRA_QUE_INTERROMPEM.includes(o.tipo));
  // Os dois avisos abaixo são da topografia antiga (pontos por recalcular, marcos no mesmo ponto do SNV): não valem para o terreno medido.
  const desatualizados = origem ? 0 : intervalo.terrenoDesatualizados;
  const marcosFora = origem ? [] : intervalo.marcosFora;

  return (
    <div data-testid="perfil-rodovia">
      <div className="rounded-card bg-paper elev-lattice p-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1" data-testid="legenda">
          <span className="inline-flex min-h-[44px] items-center gap-2 text-app-body text-forest-ink">
            <AmostraTerreno />
            <span>{rotuloTerreno}</span>
          </span>
          {intervalo.terrenoSuperficie?.temLacuna && (
            <span className="inline-flex min-h-[44px] items-center gap-1 text-app-label text-lichen" data-testid="aviso-sem-medida">
              <span aria-hidden>ⓘ</span>
              {`sem medida a até ${RAIO_PERFIL_M} m do eixo`}
            </span>
          )}
          {intervalo.superficieAviso === "indisponivel" && (
            <span role="status" className="inline-flex min-h-[44px] items-center gap-1 text-app-label text-status-warn-text" data-testid="aviso-superficie-indisponivel">
              <span aria-hidden>ⓘ</span>
              Terreno medido indisponível agora. Mostrando o terreno antigo.
            </span>
          )}
          {intervalo.superficieAviso === "nao_cobre" && (
            <span className="inline-flex min-h-[44px] items-center gap-1 text-app-label text-lichen" data-testid="aviso-superficie-nao-cobre">
              <span aria-hidden>ⓘ</span>
              A superfície medida não cobre este intervalo.
            </span>
          )}
          {temProjeto && (
            <label className={caixa}>
              <input type="checkbox" className="accent-accent-500" checked={mostrarProjeto} onChange={() => setMostrarProjeto((v) => !v)} />
              <AmostraProjeto />
              <span>Projeto a executar</span>
            </label>
          )}
          {projeto.length >= 2 && (
            <label className={caixa}>
              <input type="checkbox" className="accent-accent-500" checked={mostrarFaixas} onChange={() => setMostrarFaixas((v) => !v)} />
              <AmostraFaixa tipo="corte" />
              <AmostraFaixa tipo="aterro" />
              <span>Corte e aterro</span>
            </label>
          )}
          <div className="ml-auto flex items-center gap-2">
            <SegmentedControl
              ariaLabel="Exagero vertical"
              value={exagero10 ? "10x" : "auto"}
              onChange={(v) => setExagero10(v === "10x")}
              options={[
                { value: "auto", label: "Automático" },
                { value: "10x", label: "10x" },
              ]}
            />
          </div>
        </div>
        <p className="mt-1 text-app-label text-lichen" data-testid="exagero-vertical">
          {textoExagero(escala, exagero10)}
        </p>
        {semCota && <p className="mt-2 text-app-body text-lichen">Este intervalo ainda não tem terreno nem ponto de projeto.</p>}

        {obras.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1" data-testid="legenda-obras">
            {temPonteOuViaduto && (
              <span className="inline-flex items-center gap-2 text-app-body text-forest-ink">
                <AmostraObra interrompe />
                Ponte ou viaduto
              </span>
            )}
            {temPassarela && (
              <span className="inline-flex items-center gap-2 text-app-body text-forest-ink">
                <AmostraObra interrompe={false} />
                Passarela
              </span>
            )}
          </div>
        )}

        <div ref={medida} className="mt-2 w-full">
          <PerfilGrafico
            rotulo={`km ${km3(intervalo.de)} a ${km3(intervalo.ate)}`}
            escala={escala}
            topografia={terreno}
            projeto={projeto}
            mostrarProjeto={mostrarProjeto}
            faixas={mostrarProjeto && mostrarFaixas ? faixas : []}
            ativo={ativo}
            onAtivar={setAtivo}
            semCota={semCota}
            obras={obras}
            rotuloCota={rotuloEixoCota(intervalo.datums)}
          />
        </div>

        {temPonteOuViaduto && terreno.length > 0 && (
          <p className="mt-1 text-app-label text-lichen" data-testid="nota-terreno-sob-obra">
            Sob ponte ou viaduto, o levantamento passou sobre a obra.
          </p>
        )}
        {obras.length > 0 && (
          <ul className="mt-2 grid gap-1 text-app-body text-forest-ink sm:grid-cols-2" data-testid="lista-obras-trecho">
            {obras.map((o, i) => (
              <li key={i} className="rounded-sm bg-parchment px-3 py-1.5">
                <span className="font-semibold">{TIPO_OBRA_ARTE_ROTULO[o.tipo as TipoObraArte] ?? o.tipo}</span>
                {" · "}
                {o.nome || "Sem nome"}
                <span className="block text-app-label text-lichen">
                  km {km3(o.kmInicial)} a {km3(o.kmFinal)}
                  {o.extensaoM == null ? "" : ` · ${formatDecimal(Math.round(o.extensaoM), 0)} m`}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1 min-h-5 text-app-label text-forest-ink" data-testid="ponto-ativo" aria-live="polite">
          {pontoAtivo ? (
            `Projeto a executar: km ${km3(pontoAtivo.km)}, cota ${km3(pontoAtivo.cota)} m, rampa de entrada ${
              pontoAtivo.rampa_entrada_pct === null ? "—" : `${rampa(pontoAtivo.rampa_entrada_pct)}%`
            }, rampa de saída ${pontoAtivo.rampa_saida_pct === null ? "—" : `${rampa(pontoAtivo.rampa_saida_pct)}%`}, ${
              pontoAtivo.comp_curva_m > 0 ? `curva de ${formatDecimalAte(pontoAtivo.comp_curva_m, 3)} m` : "sem curva"
            }.`
          ) : (
            <span data-testid="dica-ponto">
              <span className="[@media(pointer:coarse)]:hidden">Passe o mouse ou foque num ponto para ver km, cota, rampas e curva.</span>
              <span className="hidden [@media(pointer:coarse)]:inline">Toque num ponto para ver km, cota, rampas e curva.</span>
            </span>
          )}
        </p>
      </div>

      {desatualizados > 0 && (
        <p role="note" data-testid="aviso-topografia-desatualizada" className="mt-3 rounded-card border border-data bg-parchment p-3 text-app-body text-forest-ink">
          <span aria-hidden>ⓘ </span>
          {desatualizados === 1 ? "1 ponto de topografia aguarda recálculo" : `${desatualizados} pontos de topografia aguardam recálculo`}
        </p>
      )}

      {marcosFora.length > 0 && (
        <div role="note" data-testid="aviso-marcos-fora" className="mt-3 rounded-card border border-data bg-parchment p-3 text-app-body text-forest-ink">
          <p className="font-medium">
            <span aria-hidden>ⓘ </span>
            Aviso: marcos no mesmo ponto
          </p>
          <p className="mt-1 text-app-label text-lichen">
            Quando dois marcos caem no mesmo ponto do SNV, o perfil usa a cota do marco de menor km. Estes ficaram de fora:
          </p>
          <ul className="mt-1 list-disc pl-5 font-mono tabular-nums text-app-cell">
            {marcosFora.map((m) => (
              <li key={`${m.trecho}-${m.kmSnv}-${m.kmMarcoFora}`}>
                km SNV {km3(m.kmSnv)} · marco usado: km {km3(m.kmMarcoUsado)} · marco de fora: km {km3(m.kmMarcoFora)}, cota {km3(m.cotaFora)} m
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

      {(temProjeto || podeEditar) && (
        <section className="mt-6" aria-label="Projeto a executar">
          {podeEditar && edicao && (
            <div className="flex flex-wrap items-center justify-end gap-3">
              {trechos.length > 1 && (
                <label className="block">
                  <span className="block text-app-label font-medium text-lichen">Trecho SNV para editar</span>
                  <select
                    value={edicao.trecho}
                    onChange={(e) => setTrechoEdicao(e.target.value)}
                    className="mt-1 min-h-[44px] px-3 py-2 rounded-input border border-data text-app-body font-mono"
                  >
                    {trechos.map((t) => (
                      <option key={t.trecho} value={t.trecho}>
                        {t.trecho} (km SNV {km3(t.kmSnvIni)} a {km3(t.kmSnvFim)})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <PerfilEdicao
                eixoId={eixoId}
                trecho={edicao.trecho}
                cenario={PROJETO}
                limites={{ kmIni: edicao.kmSnvIni, kmFim: edicao.kmSnvFim }}
                onGravado={aoGravar}
              />
            </div>
          )}
          {temProjeto && (
            <div className="mt-3 max-w-full overflow-x-auto">
              <table className="w-auto border-collapse text-right" aria-label="Pontos do projeto a executar">
                <thead>
                  <tr>
                    <th scope="col" className={th}>Km</th>
                    <th scope="col" className={th}>Cota (m)</th>
                    <th scope="col" className={th}>Curva (m)</th>
                    <th scope="col" className={th}>Rampa de entrada (%)</th>
                    <th scope="col" className={th}>Rampa de saída (%)</th>
                    <th scope="col" className={th}>Km SNV</th>
                    {podeEditar && <th scope="col" className={th}>Ação</th>}
                  </tr>
                </thead>
                <tbody>
                  {projeto.map((p) => (
                    <tr key={`${p.trecho}-${p.kmSnv}`} className="data-border">
                      <td className={td}>{km3(p.km)}</td>
                      <td className={td}>{dec2(p.cota)}</td>
                      <td className={td}>{formatDecimalAte(p.comp_curva_m, 3)}</td>
                      <td className={td}>{dec2(p.rampa_entrada_pct)}</td>
                      <td className={td}>{dec2(p.rampa_saida_pct)}</td>
                      <td className={td}>{km3(p.kmSnv)}</td>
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
      )}

      <PerfilTopografiaTabela
        de={intervalo.de}
        ate={intervalo.ate}
        terreno={terreno}
        projeto={projeto}
        mostrarProjeto={mostrarProjeto}
        obras={obras}
        semPlanilha={origem !== undefined}
      />

      {podeEditar && (
        <ConfirmDialog
          open={removendo !== null}
          onOpenChange={(o) => {
            if (!o) setRemovendo(null);
          }}
          titulo="Remover ponto do projeto"
          descricao={
            removendo ? `Remove o ponto do km ${km3(removendo.km)} do projeto a executar. O sistema recalcula as rampas dos vizinhos.` : ""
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
