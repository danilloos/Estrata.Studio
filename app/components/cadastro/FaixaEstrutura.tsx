"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { passosDoEixoMinimo, posicionarRotulos } from "@/lib/domain/cadastro/perfil_intervalo";
import { formatDecimal, formatDecimalAte } from "@/lib/domain/format";
import type { CamadaEstrutura, GrupoEstrutura, PontoResolvido } from "@/lib/domain/sondagem/janela_estrutura";
import { FUNCAO_PAVIMENTO_ROTULO, MATERIAIS_PAVIMENTO, MATERIAL_OUTRO, rotuloMaterial } from "@/lib/domain/sondagem/janela_pavimento";
import { SENTIDO_ROTULO } from "@/lib/domain/testemunho/reserva";
import { useLarguraDesenho } from "@/lib/hooks/useLarguraDesenho";
import type { LeituraEstrutura } from "@/lib/sondagem/estrutura_queries";
import { TRECHO_PISTA_LABEL } from "@/lib/trecho/status";
import { LARGURA_SVG } from "./PerfilGrafico";

/**
 * Estrutura do pavimento sob o perfil da rodovia (protótipo aprovado, DECISÃO-356), com o mesmo eixo de km. Cada coluna é uma
 * janela ou um testemunho; entre duas janelas iguais a transição é reta e estimada; entre diferentes aparece a mudança de estrutura.
 * Uma sequência por vez: via, pista ou acostamento e sentido. Pista simples vale para os dois sentidos (DECISÃO-355).
 */
export interface FaixaEstruturaProps {
  de: number;
  ate: number;
  /** Margens laterais do perfil: os dois desenhos têm o mesmo eixo de km. */
  margem: { esq: number; dir: number };
  larguraMin: number;
  leitura: LeituraEstrutura;
}

const FONTE = 12;
const TOPO = 44;
const SUBLEITO_PX = 16;
const BASE = 42;
const ALTURA_CAMADAS_MAX = 220;
const PX_POR_CM_MAX = 3;
const COLUNA_MAX = 40;
const COLUNA_MIN = 6;
const COLUNA_APERTADA = 10;
/** Largura da área de toque de uma coluna, quando a vizinha deixa. */
const TOQUE = 24;

const SUBLEITO = "subleito";
const COR: Record<string, string> = {
  concreto_asfaltico: "text-chart-forest",
  tratamento_superficial: "text-chart-teal",
  brita_graduada: "text-chart-olive",
  solo_cimento: "text-chart-plum",
  macadame: "text-chart-cyan",
  solo_estabilizado: "text-chart-saffron",
  paralelepipedo: "text-chart-iris",
  concreto_cimento: "text-chart-lichen",
  [MATERIAL_OUTRO]: "text-forest-ink",
  [SUBLEITO]: "text-lichen",
};
/** Hachura de cada material: a cor nunca é o único sinal. */
const TRACO: Record<string, { l: number; a: number; d?: string; pontos?: [number, number, number][]; anel?: boolean; tracejado?: boolean }> = {
  concreto_asfaltico: { l: 6, a: 6, pontos: [[1.5, 1.5, 1], [4.5, 4.5, 1]] },
  tratamento_superficial: { l: 10, a: 8, d: "M0 5 q2.5 -4 5 0 t5 0" },
  brita_graduada: { l: 10, a: 10, d: "M1 9 L4 2 L7 9 Z", pontos: [[8.5, 3, 0.9]] },
  solo_cimento: { l: 10, a: 10, d: "M5 2v6 M2 5h6" },
  macadame: { l: 14, a: 14, pontos: [[4, 4, 3.3], [11, 11, 3.3]], anel: true },
  solo_estabilizado: { l: 8, a: 8, d: "M-1 9 L9 -1 M-1 1 L1 -1 M7 9 L9 7" },
  paralelepipedo: { l: 14, a: 10, d: "M0 0.5h14 M0 5.5h14 M3.5 0.5v5 M10.5 5.5v5" },
  concreto_cimento: { l: 8, a: 8, d: "M0 0L8 8 M8 0L0 8" },
  [MATERIAL_OUTRO]: { l: 8, a: 10, d: "M2 0V10 M6 0V10", tracejado: true },
  [SUBLEITO]: { l: 12, a: 9, d: "M0 4.5h5 M7 8h5", pontos: [[9, 2, 0.8]] },
};

type Material = Pick<CamadaEstrutura, "funcao" | "materialCod" | "materialTexto">;
const hachuraDe = (c: Material) => (c.funcao === SUBLEITO ? SUBLEITO : MATERIAIS_PAVIMENTO.some((m) => m.codigo === c.materialCod) ? (c.materialCod as string) : MATERIAL_OUTRO);
const nomeMaterial = (c: Material) => rotuloMaterial(c.materialCod, c.materialTexto) ?? "Não informado";
const km3 = (v: number) => formatDecimal(v, 3);
const cm1 = (v: number | null) => (v === null ? "—" : formatDecimalAte(v, 1));

const FONTE_ROTULO = { janela: "Janela", testemunho: "Testemunho", estimada: "Estimada pela transição" } as const;
const ORIGEM_ROTULO = { janela: "Janela", testemunho: "Testemunho", "janela+testemunho": "Janela e testemunho" } as const;
const viaRotulo = (v: string) => (TRECHO_PISTA_LABEL as Record<string, string>)[v] ?? v;
const plataformaRotulo = (v: string) => (v === "pista" ? "Pista" : `Acostamento ${v.endsWith("?") ? "sem lado" : v.split(":")[1]}`);
const sentidoRotulo = (v: string) => SENTIDO_ROTULO[v] ?? "Sem sentido";
const distintos = (l: string[]) => [...new Set(l)];

export function FaixaEstrutura({ leitura, ...resto }: FaixaEstruturaProps) {
  if (leitura.ok && leitura.dados.grupos.length + leitura.dados.semFuncao.length + leitura.dados.semEstado.length === 0) return null;
  return (
    <section aria-labelledby="estrutura-titulo" className="mt-4 rounded-card bg-paper elev-lattice p-4" data-testid="faixa-estrutura">
      <h2 id="estrutura-titulo" className="font-display text-app-h2 text-forest-ink">
        Estrutura do pavimento
      </h2>
      {!leitura.ok ? (
        <p role="alert" className="mt-2 text-app-body text-status-block-text">
          Não foi possível ler as janelas e os testemunhos deste intervalo. Recarregue a página.
        </p>
      ) : (
        <>
          {leitura.dados.grupos.length > 0 && <Sequencia {...resto} grupos={leitura.dados.grupos} codigos={leitura.dados.codigos} />}
          {leitura.dados.semFuncao.length > 0 && (
            <p className="mt-3 text-app-body text-status-warn-text wrap-break-word">
              Fora do desenho, porque falta a função de alguma camada: {leitura.dados.semFuncao.join(", ")}.
            </p>
          )}
          {leitura.dados.semEstado.length > 0 && (
            <p className="mt-3 text-app-body text-status-warn-text wrap-break-word">
              Fora do desenho, porque a rodovia está sem o estado (exemplo: BR-000/UF): {leitura.dados.semEstado.join(", ")}.
            </p>
          )}
        </>
      )}
    </section>
  );
}

function Escolha({ rotulo, valores, valor, nome, onChange }: { rotulo: string; valores: string[]; valor: string; nome: (v: string) => string; onChange: (v: string) => void }) {
  if (valores.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-app-label text-lichen">{rotulo}</span>
      <SegmentedControl
        ariaLabel={rotulo}
        value={valor}
        onChange={onChange}
        options={valores.map((v) => ({ value: v, label: nome(v) }))}
        className="flex-wrap [&_button]:min-h-[44px]"
      />
    </div>
  );
}

function Sequencia({ grupos, codigos, ...resto }: Omit<FaixaEstruturaProps, "leitura"> & { grupos: GrupoEstrutura[]; codigos: Record<string, string> }) {
  const [escolha, setEscolha] = useState({ via: "principal", plataforma: "pista", direcao: "crescente" });
  const valida = (valores: string[], v: string) => (valores.includes(v) ? v : (valores[0] ?? ""));

  const vias = distintos(grupos.map((g) => g.via));
  const via = valida(vias, escolha.via);
  const daVia = grupos.filter((g) => g.via === via);
  const plataformas = distintos(daVia.map((g) => g.plataforma)).sort((a, b) => Number(b === "pista") - Number(a === "pista") || a.localeCompare(b));
  const plataforma = valida(plataformas, escolha.plataforma);
  const daPlataforma = daVia.filter((g) => g.plataforma === plataforma);
  const direcoes = distintos(daPlataforma.map((g) => g.direcao).filter((d) => d !== "unica"));
  const direcao = valida(direcoes, escolha.direcao);
  const visiveis = daPlataforma.filter((g) => g.direcao === direcao || g.direcao === "unica");

  return (
    <>
      <p className="mt-1 max-w-prose text-app-body text-lichen">Entre janelas, a estrutura é estimada por transição gradual. Não é medida.</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
        <Escolha rotulo="Via" valores={vias} valor={via} nome={viaRotulo} onChange={(v) => setEscolha({ ...escolha, via: v })} />
        <Escolha rotulo="Faixa" valores={plataformas} valor={plataforma} nome={plataformaRotulo} onChange={(v) => setEscolha({ ...escolha, plataforma: v })} />
        <Escolha rotulo="Sentido" valores={direcoes} valor={direcao} nome={sentidoRotulo} onChange={(v) => setEscolha({ ...escolha, direcao: v })} />
      </div>
      <Desenho key={`${via}|${plataforma}|${direcao}`} {...resto} grupos={visiveis} codigos={codigos} />
    </>
  );
}

function Hachura({ id, material }: { id: string; material: string }) {
  const t = TRACO[material];
  return (
    <pattern id={id} width={t.l} height={t.a} patternUnits="userSpaceOnUse" className={COR[material]}>
      <rect width={t.l} height={t.a} className="text-paper" fill="currentColor" />
      <rect width={t.l} height={t.a} fill="currentColor" fillOpacity="0.22" />
      {t.d && <path d={t.d} fill="none" stroke="currentColor" strokeWidth="1.1" strokeDasharray={t.tracejado ? "3 2" : undefined} />}
      {t.pontos?.map(([cx, cy, r]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill={t.anel ? "none" : "currentColor"} stroke={t.anel ? "currentColor" : "none"} strokeWidth="1.1" />
      ))}
    </pattern>
  );
}

function Desenho({ de, ate, margem, larguraMin, grupos, codigos }: Omit<FaixaEstruturaProps, "leitura"> & { grupos: GrupoEstrutura[]; codigos: Record<string, string> }) {
  const idBase = useId();
  const { ref, largura } = useLarguraDesenho(LARGURA_SVG, larguraMin);
  const [ativoId, setAtivoId] = useState<string | null>(null);

  const pontos = grupos.flatMap((g) => g.pontos).sort((a, b) => a.km - b.km);
  const intervalos = grupos.flatMap((g) => g.intervalos).sort((a, b) => a.deKm - b.deKm);
  const avisos = grupos.flatMap((g) => g.avisos);
  const ativo = pontos.find((p) => p.id === ativoId);

  const plot = largura - margem.esq - margem.dir;
  const x = (km: number) => margem.esq + ((km - de) / (ate - de)) * plot;
  const soma = (l: (number | null)[]) => l.reduce<number>((t, v) => t + (v ?? 0), 0);
  const maior = Math.max(1, ...pontos.map((p) => p.espessuraTotalCm), ...intervalos.flatMap((i) => (i.camadas ? [soma(i.camadas.map((c) => c.de)), soma(i.camadas.map((c) => c.ate))] : [])));
  const ppc = Math.min(PX_POR_CM_MAX, ALTURA_CAMADAS_MAX / maior);
  const fundo = TOPO + maior * ppc;
  const yEixo = fundo + SUBLEITO_PX + 20;
  const altura = yEixo + BASE;

  const xs = pontos.map((p) => x(p.km));
  // Vizinhas próximas afinam só as colunas do aperto.
  const vao = xs.map((v, i) => Math.min(i > 0 ? v - xs[i - 1] : Infinity, i < xs.length - 1 ? xs[i + 1] - v : Infinity));
  const cols = vao.map((v) => Math.min(COLUNA_MAX, Math.max(COLUNA_MIN, v - 2)));
  // Coluna na borda do intervalo: anda para dentro o bastante para não sair do desenho.
  const xCol = xs.map((v, i) => Math.min(Math.max(v - cols[i] / 2, 0), largura - cols[i]));

  const codigo = (p: PontoResolvido) => `${codigos[p.id] ?? "Sem código"}${p.incompleto ? "*" : ""}`;
  const area = { xMin: 0, xMax: largura };
  const rotulos = posicionarRotulos(pontos.map((p, i) => ({ centro: xs[i], largura: codigo(p).length * 7.5, ativo: p.id === ativoId })), area);
  const totais = posicionarRotulos(pontos.map((p, i) => ({ centro: xs[i], largura: `${cm1(p.espessuraTotalCm)} cm`.length * 7.5, ativo: p.id === ativoId })), area);

  const materiais = new Map<string, Set<string>>();
  for (const c of [...pontos.flatMap((p) => p.camadas), ...intervalos.flatMap((i) => i.camadas ?? [])]) {
    const h = hachuraDe(c);
    materiais.set(h, (materiais.get(h) ?? new Set()).add(nomeMaterial(c)));
  }
  const url = (h: string) => `url(#${idBase}-${h})`;
  const usados = Object.keys(TRACO).filter((h) => materiais.has(h));

  return (
    <>
      <div ref={ref} className="mt-2 w-full">
        <svg width={largura} height={altura} viewBox={`0 0 ${largura} ${altura}`} role="group" aria-label={`Estrutura do pavimento do km ${km3(de)} ao km ${km3(ate)}`} className="block max-w-full">
          <defs>
            {usados.map((h) => (
              <Hachura key={h} id={`${idBase}-${h}`} material={h} />
            ))}
            <pattern id={`${idBase}-mudanca`} width="10" height="10" patternUnits="userSpaceOnUse" className="text-lichen">
              <path d="M-1 11 L11 -1 M-1 1 L1 -1 M9 11 L11 9" fill="none" stroke="currentColor" strokeOpacity="0.5" />
            </pattern>
          </defs>

          <g fontSize={FONTE} fill="currentColor" className="text-lichen" aria-hidden>
            <line x1={margem.esq} x2={margem.esq + plot} y1={yEixo} y2={yEixo} stroke="currentColor" strokeOpacity="0.4" />
            {passosDoEixoMinimo(de, ate, Math.max(2, Math.floor(plot / 90)), 2).map((v) => (
              <g key={v}>
                <line x1={x(v)} x2={x(v)} y1={yEixo} y2={yEixo + 5} stroke="currentColor" strokeOpacity="0.6" />
                <text x={x(v)} y={yEixo + 18} textAnchor="middle" className="font-mono">
                  {formatDecimalAte(v, 3)}
                </text>
              </g>
            ))}
            <text x={margem.esq + plot / 2} y={altura - 6} textAnchor="middle">
              Km do marco
            </text>
          </g>

          {intervalos.map((iv, chave) => {
            const x1 = x(iv.deKm);
            const x2 = x(iv.ateKm);
            if (!iv.camadas) {
              return (
                <g key={chave} data-testid="mudanca-estrutura" className="text-lichen">
                  <rect x={x1} y={TOPO} width={x2 - x1} height={fundo - TOPO} fill={`url(#${idBase}-mudanca)`} stroke="currentColor" strokeDasharray="4 3" />
                  {x2 - x1 > 150 + COLUNA_MAX && (
                    <text x={(x1 + x2) / 2} y={(TOPO + fundo) / 2 + 4} textAnchor="middle" fontSize={FONTE} fill="currentColor" stroke="var(--color-paper)" strokeWidth="4" paintOrder="stroke" className="text-forest-ink">
                      Mudança de estrutura
                    </text>
                  )}
                </g>
              );
            }
            let topoE = TOPO;
            let topoD = TOPO;
            return (
              <g key={chave} data-testid="transicao" className="text-forest-ink">
                {iv.camadas.map((c, i) => {
                  const e0 = topoE;
                  const d0 = topoD;
                  topoE += (c.de ?? 0) * ppc;
                  topoD += (c.ate ?? 0) * ppc;
                  return (
                    <g key={i}>
                      <path d={`M${x1},${e0} L${x2},${d0} L${x2},${topoD} L${x1},${topoE} Z`} fill={url(hachuraDe(c))} fillOpacity="0.45" />
                      <line x1={x1} x2={x2} y1={topoE} y2={topoD} stroke="currentColor" strokeOpacity="0.7" strokeDasharray="4 3" />
                    </g>
                  );
                })}
              </g>
            );
          })}

          {pontos.map((p, i) => {
            let y = TOPO;
            const x0 = xCol[i];
            const col = cols[i];
            const toque = Math.max(col, Math.min(TOQUE, vao[i]));
            const fim = TOPO + p.espessuraTotalCm * ppc;
            const temSubleito = p.camadas.some((c) => c.funcao === SUBLEITO);
            const base = fim + (temSubleito ? SUBLEITO_PX : 0);
            const escolher = () => setAtivoId(p.id === ativoId ? null : p.id);
            return (
              <g
                key={p.id}
                role="button"
                tabIndex={0}
                aria-pressed={p.id === ativoId}
                aria-label={`${codigos[p.id] ?? "Sem código"}, km ${km3(p.km)}, ${ORIGEM_ROTULO[p.origem].toLowerCase()}, ${cm1(p.espessuraTotalCm)} cm${p.rascunho ? ", em rascunho" : ""}${p.incompleto ? ", dados incompletos" : ""}`}
                onClick={escolher}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && e.key !== " ") return;
                  e.preventDefault();
                  escolher();
                }}
                className="group cursor-pointer text-forest-ink focus-visible:outline-hidden"
              >
                <rect x={x0 + col / 2 - toque / 2} y={0} width={toque} height={fundo + SUBLEITO_PX} fill="transparent" />
                {p.camadas.map((c, j) => {
                  if (c.funcao === SUBLEITO) return null;
                  const h = (c.espessuraCm ?? 0) * ppc;
                  y += h;
                  return <rect key={j} x={x0} y={y - h} width={col} height={h} fill={url(hachuraDe(c))} stroke="currentColor" strokeWidth="0.75" />;
                })}
                {temSubleito && <rect x={x0} y={fim} width={col} height={SUBLEITO_PX} fill={url(SUBLEITO)} stroke="currentColor" strokeWidth="0.75" strokeOpacity="0.5" />}
                <rect
                  x={x0 - 1}
                  y={TOPO - 1}
                  width={col + 2}
                  height={base - TOPO + 2}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={p.id === ativoId ? 3 : 1.5}
                  strokeDasharray={p.rascunho ? "5 3" : undefined}
                />
                <rect x={x0 - 4} y={TOPO - 4} width={col + 8} height={base - TOPO + 8} fill="none" stroke="currentColor" strokeWidth="2" className="opacity-0 text-accent-500 group-focus-visible:opacity-100" />
                {p.origem !== "janela" && <circle cx={x0 + col / 2} cy={TOPO - 10} r="5" fill="var(--color-paper)" stroke="currentColor" strokeWidth="2" />}
                <g fontSize={FONTE} fill="currentColor" textAnchor="middle" className="font-mono" aria-hidden>
                  {rotulos[i].visivel && (
                    <text x={rotulos[i].x} y={TOPO - 24}>
                      {codigo(p)}
                    </text>
                  )}
                  {totais[i].visivel && (
                    <text x={totais[i].x} y={base + 15}>
                      {cm1(p.espessuraTotalCm)} cm
                    </text>
                  )}
                </g>
              </g>
            );
          })}
        </svg>
      </div>

      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-app-body text-forest-ink" aria-label="Legenda da estrutura">
        {usados.map((h) => (
          <li key={h} className="inline-flex items-center gap-2">
            <svg width="28" height="16" aria-hidden className="shrink-0">
              <rect x="0.5" y="0.5" width="27" height="15" fill={url(h)} stroke="currentColor" strokeWidth="0.75" />
            </svg>
            {h === SUBLEITO ? "Subleito" : h === MATERIAL_OUTRO ? `Outro: ${materiais.get(h)!.size > 4 ? `${materiais.get(h)!.size} materiais (nome no detalhe da coluna)` : [...materiais.get(h)!].join(", ")}` : [...materiais.get(h)!][0]}
          </li>
        ))}
        {pontos.some((p) => p.origem !== "janela") && (
          <li className="inline-flex items-center gap-2">
            <svg width="16" height="16" aria-hidden className="shrink-0">
              <circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" strokeWidth="2" />
            </svg>
            Tem testemunho: a espessura vem dele
          </li>
        )}
        {pontos.some((p) => p.rascunho) && (
          <li className="inline-flex items-center gap-2">
            <svg width="28" height="16" aria-hidden className="shrink-0">
              <rect x="1" y="1" width="26" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="5 3" />
            </svg>
            Rascunho
          </li>
        )}
        {pontos.some((p) => p.incompleto) && <li>* Dados incompletos</li>}
        {pontos.some((p) => p.camadas.some((c) => c.funcao === SUBLEITO)) && <li className="text-lichen">A espessura total não inclui o subleito.</li>}
      </ul>

      <div aria-live="polite">
        {ativo ? (
          <Detalhe ponto={ativo} codigos={codigos} />
        ) : (
          pontos.length > 0 && <p className="mt-3 text-app-body text-lichen">
              Escolha uma coluna para ver as camadas.{cols.some((c) => c < COLUNA_APERTADA) && " Há janelas muito próximas: mostre um intervalo menor para separar as colunas."}
            </p>
        )}
      </div>

      {avisos.length > 0 && (
        <ul role="note" className="mt-3 space-y-1 text-app-body text-status-warn-text">
          {avisos.map((a, i) => (
            <li key={i}>{a.mensagem}</li>
          ))}
        </ul>
      )}

      {intervalos.length > 0 && (
        <details className="mt-2">
          <summary className="flex min-h-[44px] cursor-pointer items-center text-app-body text-forest-ink underline">Trechos entre janelas ({intervalos.length})</summary>
          <ul className="space-y-1 text-app-body text-forest-ink">
            {intervalos.map((iv, i) => (
              <li key={i}>
                <span className="font-mono tabular-nums">
                  Km {km3(iv.deKm)} a {km3(iv.ateKm)}
                </span>
                : {iv.motivo ? `mudança de estrutura. ${iv.motivo}` : "transição gradual, estimada."}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

const thCls = "whitespace-nowrap py-1.5 pr-4 text-left text-app-label font-medium text-lichen";
const tdCls = "py-1.5 pr-4 text-app-cell text-forest-ink";

function Detalhe({ ponto: p, codigos }: { ponto: PontoResolvido; codigos: Record<string, string> }) {
  return (
    <div className="mt-3 border-t border-subtle pt-3" data-testid="detalhe-estrutura">
      <h3 className="flex flex-wrap items-center gap-x-4 text-app-card font-medium text-forest-ink">
        {p.ids.map((id) => (
          <Link key={id} href={`/sondagens/${id}`} className="inline-flex min-h-[44px] items-center font-mono underline">
            {codigos[id] ?? "Sem código"}
          </Link>
        ))}
      </h3>
      <p className="text-app-body text-lichen">
        {ORIGEM_ROTULO[p.origem]} no km {km3(p.km)}. Espessura total: {cm1(p.espessuraTotalCm)} cm. {p.rascunho ? "Em rascunho." : "Conferida."}
        {p.incompleto ? " Faltam dados do local ou das camadas." : ""}
      </p>
      <div className="overflow-x-auto">
        <table className="mt-1 border-collapse">
          <thead>
            <tr>
              <th scope="col" className={thCls}>Camada</th>
              <th scope="col" className={thCls}>Material</th>
              <th scope="col" className={thCls}>Espessura (cm)</th>
              <th scope="col" className={thCls}>Origem da espessura</th>
            </tr>
          </thead>
          <tbody>
            {p.camadas.map((c, i) => (
              <tr key={i} className="border-t border-subtle">
                <td className={tdCls}>{FUNCAO_PAVIMENTO_ROTULO[c.funcao] ?? c.funcao}</td>
                <td className={tdCls}>{nomeMaterial(c)}</td>
                <td className={`${tdCls} font-mono tabular-nums`}>{cm1(c.espessuraCm)}</td>
                <td className={tdCls}>{FONTE_ROTULO[c.fonte]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
