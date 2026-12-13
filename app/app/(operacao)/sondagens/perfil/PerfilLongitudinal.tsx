"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type Ref } from "react";
import { useRouter } from "next/navigation";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { formatKm } from "@/lib/trecho/format";
import type { Perfil, Poligono } from "@/lib/domain/sondagem/perfil";
import type { SondagemDetalhe, SondagemUnidadeRow } from "@/lib/sondagem/schema";
import { PerfilIndividual } from "@/components/sondagem/PerfilIndividual";
import { hachurasDe } from "@/components/sondagem/hachuras";
import { CamadaEditor, camadasDoPerfil, type CamadaInfo, type ResultadoAjuste } from "./CamadaEditor";
import { criarEscala, dominioDoPerfil, metros, rotuloCota } from "./escala";

/**
 * Perfil geológico longitudinal — SPECS §Sondagens §6. Desenho técnico em
 * papel branco: x = km (estaca), y = cota (ou profundidade), exagero vertical
 * escrito no desenho. Polígonos do motor `montarPerfil` por baixo, colunas dos
 * furos por cima. Tracejado = inferido além de furo raso; lente translúcida;
 * "sem dados" hachurado e rotulado; boca estimada tracejada; NA sempre
 * tracejado azul com ▽ desenhado. Cores e fontes inline: o SVG exportado não
 * depende do CSS da página. Hover no furo mostra o perfil individual compacto,
 * clique abre o detalhe; clique (ou Enter) num polígono abre o ajuste manual.
 */

export interface PerfilLongitudinalProps {
  perfil: Perfil;
  unidades: SondagemUnidadeRow[];
  /** Por id do furo: alimenta o tooltip (mini perfil) e as descrições do editor. */
  detalhes?: Record<string, SondagemDetalhe>;
  exagero: number;
  rodovia: string | null;
  kmDe?: number;
  kmAte?: number;
  vaoMaxM?: number;
  /** dd/mm/aaaa, vindo do servidor (evita divergência de hidratação). */
  geradoEm?: string;
  /** Erros de leitura e avisos da carga (seleção, limite, corredor) — saem nas notas do desenho exportado. Avisos de parâmetro da URL não entram. */
  avisosCarga?: string[];
  svgRef?: Ref<SVGSVGElement>;
}

// Paleta DS §4.4 (literal: o arquivo exportado não lê CSS)
const TINTA = "#001f1f";
const LIQUEN = "#5c7070";
const GRADE = "#e3e8e8";
const DADO = "#003d3d";
const AGUA = "#22B8B5";
const VALOR = "#a36a14";
const NAO_CLASSIFICADA = "#d1d5db";
const VAZIO_FUNDO = "#f1f3f3";
const VAZIO_TRACO = "#9aa5a5";
const FONTE_TEXTO = "Inter, 'Helvetica Neue', Arial, sans-serif";
const FONTE_DADO = "'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace";

const M = { esq: 68, dir: 28, titulo: 64, rotulos: 64, eixoX: 46 };
const LARGURA_MIN = 760;
const COLUNA_W = 8;
const BOCA_W = 18;
const LEGENDA_COL_W = 210;
const LEGENDA_LINHA_H = 18;
const NOTA_LINHA_H = 15;
const CAR_POR_PX = 5.7; // largura média de caractere a 10,5 px (estimativa para quebrar texto)

const MIN_FUROS_INTERPOLAR = 2;

function quebrar(texto: string, maxCar: number): string[] {
  const linhas: string[] = [];
  let atual = "";
  for (const p of texto.split(/\s+/).filter(Boolean)) {
    const t = atual ? `${atual} ${p}` : p;
    if (t.length <= maxCar || !atual) atual = t;
    else {
      linhas.push(atual);
      atual = p;
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

type Ativo = { tipo: "poligono"; chave: string } | { tipo: "furo"; id: string } | null;

/**
 * Identidade estável do polígono: as camadas que ele liga. Índice e km mudam
 * quando o servidor recalcula o perfil depois de um ajuste; os ids das camadas não.
 */
const chavePoligono = (p: Poligono) => p.camadaIds.join("|");

/** Editor aberto: preso às camadas do polígono clicado (não ao índice) e ao título do momento do clique. */
type Editor = { ids: string[]; chave: string; titulo: string; x: number; y: number };

export function PerfilLongitudinal({
  perfil,
  unidades,
  detalhes = {},
  exagero,
  rodovia,
  kmDe,
  kmAte,
  vaoMaxM = 500,
  geradoEm,
  avisosCarga = [],
  svgRef,
}: PerfilLongitudinalProps) {
  const router = useRouter();
  const podeEscrever = usePodeEscrever();
  const uid = `pl${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const quadro = useRef<HTMLDivElement>(null);
  const [ativo, setAtivo] = useState<Ativo>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  // Resultado do último salvamento no popover: fica aqui, fora do formulário, e sobrevive ao refresh.
  const [resultadoEditor, setResultadoEditor] = useState<ResultadoAjuste | null>(null);

  const { furos, poligonos, vazios, na, modo } = perfil;
  const porUnidade = useMemo(() => new Map(unidades.map((u) => [u.id, u])), [unidades]);

  const camadaInfo = useMemo(() => camadasDoPerfil(furos, detalhes), [furos, detalhes]);

  if (furos.length === 0) return null;

  const nomeUnidade = (id: string | null) => (id ? (porUnidade.get(id)?.nome ?? "Unidade removida do catálogo") : "Camada não classificada");
  const hachuras = hachurasDe(
    Array.from(new Set(furos.flatMap((f) => f.camadas.map((c) => c.unidadeId))))
      .map((id) => (id ? porUnidade.get(id) : undefined))
      .filter((u): u is SondagemUnidadeRow => Boolean(u)),
    uid
  );
  /** Hachura da unidade sobre a cor dela (ou a cor sólida); fora do catálogo = cinza. */
  const preenchimento = (id: string | null) => {
    const u = id ? porUnidade.get(id) : undefined;
    return u ? hachuras.preenchimento(u) : NAO_CLASSIFICADA;
  };

  /** Os furos do polígono saem das camadas dele (dois furos no mesmo km não se confundem). */
  const rotuloPoligono = (p: Poligono): string => {
    const doPoligono = new Set(p.camadaIds.map((id) => camadaInfo.get(id)?.furoId));
    const indices = furos.flatMap((f, k) => (doPoligono.has(f.id) ? [k] : []));
    // Prolongado: só o furo fundo tem camada; a outra ponta é o vizinho adjacente no km onde o polígono termina.
    if (p.tracejado && indices.length === 1) {
      const kms = new Set(p.pontos.map((pt) => pt[0]));
      const k = indices[0];
      const vizinho = [k - 1, k + 1].find((j) => furos[j] && furos[j].km !== furos[k].km && kms.has(furos[j].km));
      if (vizinho !== undefined) indices.push(vizinho);
    }
    const codigos = indices.sort((a, b) => a - b).map((k) => furos[k].codigo);
    const onde = codigos.length >= 2 ? `entre ${codigos[0]} e ${codigos[codigos.length - 1]}` : `em ${codigos[0] ?? "?"}`;
    const tipo = p.tracejado ? " (prolongado, inferido)" : p.lente ? " (lente)" : codigos.length < 2 ? " (acunhamento)" : "";
    return `${nomeUnidade(p.unidadeId)} ${onde}${tipo}`;
  };

  // ---------------------------------------------------------------- escala
  const dom = dominioDoPerfil(furos.map((f) => ({ km: f.km, topo: f.topo, profFinal: f.profFinal })));
  const esc = criarEscala(dom, { exagero, origem: { x: M.esq, y: M.titulo + M.rotulos } });
  const largura = Math.max(LARGURA_MIN, Math.ceil(M.esq + esc.largura + M.dir));
  const plotX0 = M.esq;
  const plotX1 = M.esq + esc.largura;
  const plotY0 = M.titulo + M.rotulos;
  const plotY1 = plotY0 + esc.altura;
  const px = (km: number) => esc.x(km);
  const py = (v: number) => esc.y(v);
  const caminho = (p: Poligono) => `M${p.pontos.map(([k, v]) => `${px(k).toFixed(1)},${py(v).toFixed(1)}`).join(" L")} Z`;

  // ---------------------------------------------------------------- legenda e notas
  const presentes = new Set<string>();
  let temNaoClassificada = false;
  for (const f of furos) {
    for (const c of f.camadas) {
      if (c.unidadeId) presentes.add(c.unidadeId);
      else temNaoClassificada = true;
    }
  }
  const legendaUnidades = Array.from(presentes)
    .map((id) => porUnidade.get(id))
    .filter((u): u is SondagemUnidadeRow => Boolean(u))
    .sort((a, b) => a.ordem - b.ordem);
  const simbolos = [
    ...(temNaoClassificada ? ["nao-classificada"] : []),
    ...(poligonos.some((p) => p.tracejado) ? ["inferido"] : []),
    ...(poligonos.some((p) => p.lente) ? ["lente"] : []),
    ...(furos.some((f) => f.naProf !== null) ? ["na"] : []),
    ...(vazios.length ? ["vazio"] : []),
    ...(modo === "cota" && furos.some((f) => f.cotaEstimada) ? ["estimada"] : []),
  ];
  const porLinha = Math.max(1, Math.floor((largura - M.esq - M.dir) / LEGENDA_COL_W));
  const itensLegenda = legendaUnidades.length + simbolos.length;
  const yLegenda = plotY1 + M.eixoX + 8;
  const hLegenda = itensLegenda ? 20 + Math.ceil(itensLegenda / porLinha) * LEGENDA_LINHA_H : 0;
  const notas = [...perfil.avisos, ...avisosCarga].flatMap((a) => quebrar(`• ${a}`, Math.floor((largura - 2 * 16) / CAR_POR_PX)));
  const yNotas = yLegenda + hLegenda + 10;
  const altura = Math.ceil(yNotas + (notas.length ? 18 + notas.length * NOTA_LINHA_H : 0) + 12);

  // ---------------------------------------------------------------- estados
  const nenhumaClassificada = furos.some((f) => f.camadas.length > 0) && furos.every((f) => f.camadas.every((c) => c.unidadeId === null));
  const trecho =
    kmDe !== undefined && kmAte !== undefined
      ? `km ${formatKm(kmDe)} a ${formatKm(kmAte)}`
      : `km ${formatKm(furos[0].km)} a ${formatKm(furos[furos.length - 1].km)}`;

  // ---------------------------------------------------------------- interação
  const abrirEditor = (p: Poligono, x: number, y: number) => {
    const chave = chavePoligono(p);
    setResultadoEditor(null);
    setEditor({ ids: p.camadaIds, chave, titulo: rotuloPoligono(p), x, y });
    setAtivo({ tipo: "poligono", chave });
  };
  const pontoNoQuadro = (e: MouseEvent) => {
    const r = quadro.current?.getBoundingClientRect();
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: 0, y: 0 };
  };
  const centro = (p: Poligono) => ({
    x: p.pontos.reduce((s, pt) => s + px(pt[0]), 0) / p.pontos.length,
    y: p.pontos.reduce((s, pt) => s + py(pt[1]), 0) / p.pontos.length,
  });
  const teclaAbre = (e: KeyboardEvent, acao: () => void) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      acao();
    }
  };
  const abrirFuro = (id: string) => router.push(`/sondagens/${id}`);

  // Mesmas camadas depois do refresh, onde quer que o polígono tenha ido parar; se sumiram, o editor fecha.
  const camadasEditor = editor
    ? editor.ids.map((id) => camadaInfo.get(id)).filter((c): c is CamadaInfo => Boolean(c))
    : [];
  const furoHover = ativo?.tipo === "furo" ? furos.find((f) => f.id === ativo.id) : undefined;

  return (
    <div className="space-y-3">
      {(perfil.avisos.length > 0 || nenhumaClassificada || furos.length < MIN_FUROS_INTERPOLAR) && (
        <div role="status" className="rounded-input bg-status-warn-bg px-3 py-2 text-app-label text-status-warn-text space-y-1">
          {furos.length < MIN_FUROS_INTERPOLAR && (
            <p>Só um furo no trecho: a coluna aparece, mas é preciso ao menos dois furos para interpolar as camadas.</p>
          )}
          {nenhumaClassificada && (
            <p>
              Nenhuma camada classificada por unidade geotécnica: as colunas aparecem em cinza e nada é correlacionado.
              Classifique as camadas na tabela abaixo do perfil ou no detalhe de cada furo.
            </p>
          )}
          {perfil.avisos.map((a) => (
            <p key={a}>{a}</p>
          ))}
        </div>
      )}

      <div className="overflow-auto rounded-input border border-data bg-white max-h-[80vh]" tabIndex={0} aria-label="Perfil longitudinal (role para ver o trecho inteiro)">
        <div ref={quadro} className="relative" style={{ width: largura, height: altura }}>
          <svg
            ref={svgRef}
            xmlns="http://www.w3.org/2000/svg"
            viewBox={`0 0 ${largura} ${altura}`}
            width={largura}
            height={altura}
            fontFamily={FONTE_TEXTO}
            style={{ fontVariantNumeric: "tabular-nums", display: "block" }}
            role="group"
            aria-label={`Perfil geológico longitudinal ${rodovia ?? ""} ${trecho}, exagero vertical ${exagero}×`}
            data-perfil-longitudinal
          >
            <defs>
              <pattern id={`${uid}-vazio`} width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width={8} height={8} fill={VAZIO_FUNDO} />
                <line x1={0} y1={0} x2={0} y2={8} stroke={VAZIO_TRACO} strokeWidth={1.4} />
              </pattern>
              {hachuras.defs}
              <clipPath id={`${uid}-plot`}>
                <rect x={plotX0} y={plotY0} width={esc.largura} height={esc.altura} />
              </clipPath>
            </defs>

            <rect x={0} y={0} width={largura} height={altura} fill="#ffffff" />

            {/* Título (vale para o arquivo exportado) */}
            <g>
              <text x={16} y={22} fontSize={15} fontWeight={700} fill={TINTA}>
                Perfil geológico longitudinal{rodovia ? ` — ${rodovia}` : ""}
              </text>
              <text x={16} y={40} fontSize={11} fill={TINTA} fontFamily={FONTE_DADO}>
                {`${trecho} · ${furos.length} furo${furos.length === 1 ? "" : "s"}${geradoEm ? ` · gerado em ${geradoEm}` : ""}`}
              </text>
              <text x={16} y={56} fontSize={11} fill={VALOR} fontWeight={600}>
                {`EV ${exagero}× — escala vertical ${exagero} vezes a horizontal · vão máximo de interpolação ${vaoMaxM} m · ${modo === "cota" ? "cotas em m" : "profundidades em m"}`}
              </text>
            </g>

            {/* Grade e eixo vertical */}
            <g>
              {esc.ticksY.map((t) => (
                <g key={`y${t}`}>
                  <line x1={plotX0} x2={plotX1} y1={py(t)} y2={py(t)} stroke={GRADE} strokeWidth={1} />
                  <line x1={plotX0 - 5} x2={plotX0} y1={py(t)} y2={py(t)} stroke={TINTA} strokeWidth={1} />
                  <text x={plotX0 - 8} y={py(t) + 3.5} fontSize={10} textAnchor="end" fill={TINTA} fontFamily={FONTE_DADO}>
                    {rotuloCota(t, modo, esc.passoY)}
                  </text>
                </g>
              ))}
              <line x1={plotX0} x2={plotX0} y1={plotY0} y2={plotY1} stroke={TINTA} strokeWidth={1} />
              <text
                x={16}
                y={(plotY0 + plotY1) / 2}
                fontSize={10.5}
                fill={LIQUEN}
                textAnchor="middle"
                transform={`rotate(-90 16 ${(plotY0 + plotY1) / 2})`}
              >
                {modo === "cota" ? "Cota (m)" : "Profundidade (m)"}
              </text>
            </g>

            {/* Eixo horizontal */}
            <g>
              {esc.ticksKm.map((t) => (
                <g key={`x${t}`}>
                  <line x1={px(t)} x2={px(t)} y1={plotY0} y2={plotY1} stroke={GRADE} strokeWidth={1} />
                  <line x1={px(t)} x2={px(t)} y1={plotY1} y2={plotY1 + 5} stroke={TINTA} strokeWidth={1} />
                  <text x={px(t)} y={plotY1 + 18} fontSize={10} textAnchor="middle" fill={TINTA} fontFamily={FONTE_DADO}>
                    {formatKm(t)}
                  </text>
                </g>
              ))}
              <line x1={plotX0} x2={plotX1} y1={plotY1} y2={plotY1} stroke={TINTA} strokeWidth={1} />
              <text x={plotX1} y={plotY1 + 36} fontSize={10.5} fill={LIQUEN} textAnchor="end">
                Estaca (km+m)
              </text>
            </g>

            <g clipPath={`url(#${uid}-plot)`}>
              {/* Vãos sem interpolação */}
              {vazios.map((v, iv) => {
                const x0 = px(v.kmDe);
                const w = px(v.kmAte) - x0;
                const meio = x0 + w / 2;
                const vao = Math.round((v.kmAte - v.kmDe) * 1000);
                return (
                  <g key={`v${iv}`} data-vazio>
                    <rect x={x0} y={plotY0} width={w} height={esc.altura} fill={`url(#${uid}-vazio)`} />
                    <rect x={meio - 52} y={(plotY0 + plotY1) / 2 - 18} width={104} height={34} rx={4} fill="#ffffff" stroke={VAZIO_TRACO} />
                    <text x={meio} y={(plotY0 + plotY1) / 2 - 3} fontSize={11} fontWeight={700} textAnchor="middle" fill={TINTA}>
                      sem dados
                    </text>
                    <text x={meio} y={(plotY0 + plotY1) / 2 + 11} fontSize={9.5} textAnchor="middle" fill={LIQUEN} fontFamily={FONTE_DADO}>
                      {`vão ${vao.toLocaleString("pt-BR")} m > ${vaoMaxM} m`}
                    </text>
                  </g>
                );
              })}

              {/* Polígonos interpolados */}
              {poligonos.map((p, i) => {
                const rotulo = rotuloPoligono(p);
                const chave = chavePoligono(p);
                const destaque = (ativo?.tipo === "poligono" && ativo.chave === chave) || editor?.chave === chave;
                return (
                  <path
                    key={`p${i}`}
                    d={caminho(p)}
                    data-poligono
                    fill={preenchimento(p.unidadeId)}
                    fillOpacity={p.lente ? 0.7 : p.tracejado ? 0.55 : 1}
                    stroke={TINTA}
                    strokeOpacity={destaque ? 1 : 0.55}
                    strokeWidth={destaque ? 2.5 : 0.8}
                    strokeDasharray={p.tracejado ? "5 3" : undefined}
                    strokeLinejoin="round"
                    role="button"
                    tabIndex={0}
                    aria-label={rotulo}
                    style={{ cursor: "pointer", outline: "none" }}
                    onClick={(e) => {
                      const pt = pontoNoQuadro(e);
                      abrirEditor(p, pt.x, pt.y);
                    }}
                    onKeyDown={(e) =>
                      teclaAbre(e, () => {
                        const c = centro(p);
                        abrirEditor(p, c.x, c.y);
                      })
                    }
                    onFocus={() => setAtivo({ tipo: "poligono", chave })}
                    onBlur={() => setAtivo(null)}
                    onMouseEnter={() => setAtivo({ tipo: "poligono", chave })}
                    onMouseLeave={() => setAtivo(null)}
                  >
                    <title>{rotulo}</title>
                  </path>
                );
              })}

              {/* Terreno (linha das bocas) */}
              {modo === "cota" &&
                furos.slice(1).map((B, k) => {
                  const A = furos[k];
                  if (A.km === B.km || vazios.some((v) => v.kmDe === A.km && v.kmAte === B.km)) return null;
                  return (
                    <line
                      key={`t${A.id}`}
                      x1={px(A.km)} y1={py(A.topo)} x2={px(B.km)} y2={py(B.topo)}
                      stroke={TINTA} strokeWidth={1.4}
                      strokeDasharray={A.cotaEstimada || B.cotaEstimada ? "6 4" : undefined}
                    />
                  );
                })}
              {modo === "profundidade" && <line x1={plotX0} x2={plotX1} y1={py(0)} y2={py(0)} stroke={TINTA} strokeWidth={1.4} />}

              {/* NA interpolado */}
              {na.map((seg, k) => (
                <line
                  key={`na${k}`}
                  data-na-linha
                  x1={px(seg[0][0])} y1={py(seg[0][1])} x2={px(seg[1][0])} y2={py(seg[1][1])}
                  stroke={AGUA} strokeWidth={1.6} strokeDasharray="6 3"
                />
              ))}
            </g>

            {/* Furos por cima de tudo */}
            {furos.map((f) => {
              const x = px(f.km);
              const yTopo = py(f.topo);
              const yFundo = py(f.topo - f.profFinal);
              const estimada = modo === "cota" && f.cotaEstimada;
              const destaque = ativo?.tipo === "furo" && ativo.id === f.id;
              const nomeFuro = `Furo ${f.codigo}, km ${formatKm(f.km)}${estimada ? ", cota da boca estimada" : ""} — abrir detalhe`;
              const yNa = f.naProf !== null ? py(f.topo - f.naProf) : null;
              return (
                <g
                  key={f.id}
                  role="link"
                  tabIndex={0}
                  aria-label={nomeFuro}
                  style={{ cursor: "pointer", outline: "none" }}
                  onClick={() => abrirFuro(f.id)}
                  onKeyDown={(e) => teclaAbre(e, () => abrirFuro(f.id))}
                  onMouseEnter={() => setAtivo({ tipo: "furo", id: f.id })}
                  onMouseLeave={() => setAtivo(null)}
                  onFocus={() => setAtivo({ tipo: "furo", id: f.id })}
                  onBlur={() => setAtivo(null)}
                >
                  <rect x={x - 10} y={yTopo - 4} width={20} height={yFundo - yTopo + 8} fill="transparent" />
                  {f.camadas.map((c) => (
                    <rect
                      key={c.id}
                      data-coluna-camada={c.id}
                      x={x - COLUNA_W / 2}
                      y={py(f.topo - c.profDe)}
                      width={COLUNA_W}
                      height={Math.max(0.5, py(f.topo - c.profAte) - py(f.topo - c.profDe))}
                      fill={preenchimento(c.unidadeId)}
                    />
                  ))}
                  <rect
                    x={x - COLUNA_W / 2}
                    y={yTopo}
                    width={COLUNA_W}
                    height={Math.max(1, yFundo - yTopo)}
                    fill="none"
                    stroke={TINTA}
                    strokeWidth={destaque ? 2 : 1}
                  />
                  {/* fundo do furo */}
                  <line x1={x - 6} x2={x + 6} y1={yFundo} y2={yFundo} stroke={TINTA} strokeWidth={1.5} />
                  {/* boca */}
                  <line
                    data-boca={estimada ? "estimada" : "medida"}
                    x1={x - BOCA_W / 2} x2={x + BOCA_W / 2} y1={yTopo} y2={yTopo}
                    stroke={estimada ? VALOR : TINTA} strokeWidth={2}
                    strokeDasharray={estimada ? "3 2" : undefined}
                  />
                  {estimada && <circle cx={x} cy={yTopo} r={3} fill="#ffffff" stroke={VALOR} strokeWidth={1.4} />}
                  {/* NA da leitura que vale no furo: ▽ desenhado + traço */}
                  {yNa !== null && (
                    <g>
                      <line data-na-linha x1={x - 12} x2={x + 16} y1={yNa} y2={yNa} stroke={AGUA} strokeWidth={1.6} strokeDasharray="6 3" />
                      <path d={`M${x + 7},${yNa - 8} L${x + 15},${yNa - 8} L${x + 11},${yNa - 1} Z`} fill={AGUA} stroke={DADO} strokeWidth={0.8} />
                    </g>
                  )}
                  <text
                    x={x + 3}
                    y={yTopo - 8}
                    fontSize={10}
                    fontWeight={destaque ? 700 : 500}
                    fill={TINTA}
                    fontFamily={FONTE_DADO}
                    transform={`rotate(-90 ${x + 3} ${yTopo - 8})`}
                  >
                    {f.codigo}
                  </text>
                </g>
              );
            })}

            {/* Legenda das unidades presentes (ordem estratigráfica) + símbolos */}
            {itensLegenda > 0 && (
              <g>
                <text x={M.esq} y={yLegenda + 10} fontSize={10.5} fontWeight={600} fill={TINTA}>
                  Legenda
                </text>
                {[...legendaUnidades.map((u) => ({ chave: u.id, unidade: u })), ...simbolos.map((s) => ({ chave: s, unidade: null }))].map(
                  (item, k) => {
                    const lx = M.esq + (k % porLinha) * LEGENDA_COL_W;
                    const ly = yLegenda + 20 + Math.floor(k / porLinha) * LEGENDA_LINHA_H;
                    return (
                      <g
                        key={item.chave}
                        {...(item.unidade ? { "data-legenda-unidade": item.unidade.id } : { "data-legenda-simbolo": item.chave })}
                      >
                        <SimboloLegenda
                          x={lx}
                          y={ly}
                          chave={item.chave}
                          cor={item.unidade ? hachuras.preenchimento(item.unidade) : undefined}
                          vazioId={`${uid}-vazio`}
                        />
                        <text x={lx + 26} y={ly + 9} fontSize={10.5} fill={TINTA}>
                          {item.unidade ? item.unidade.nome : ROTULO_SIMBOLO[item.chave]}
                        </text>
                      </g>
                    );
                  }
                )}
              </g>
            )}

            {/* Notas */}
            {notas.length > 0 && (
              <g>
                <text x={16} y={yNotas + 10} fontSize={10.5} fontWeight={600} fill={TINTA}>
                  Notas
                </text>
                {notas.map((n, k) => (
                  <text key={k} x={16} y={yNotas + 26 + k * NOTA_LINHA_H} fontSize={10.5} fill={TINTA}>
                    {n}
                  </text>
                ))}
              </g>
            )}
          </svg>

          {furoHover && (
            <div
              role="tooltip"
              className="pointer-events-none absolute z-20 rounded-card bg-paper p-2 elev-lattice"
              style={{
                left: Math.min(px(furoHover.km) + 16, largura - 220),
                top: Math.max(8, py(furoHover.topo) - 20),
              }}
            >
              <p className="font-mono tnum text-app-label text-forest-ink">
                {furoHover.codigo} · km {formatKm(furoHover.km)} · {metros(furoHover.profFinal)} m
              </p>
              {detalhes[furoHover.id] ? (
                <div className="mt-1 max-h-[300px] overflow-hidden">
                  <PerfilIndividual sondagem={detalhes[furoHover.id]} unidades={unidades} compacto larguraPx={180} />
                </div>
              ) : null}
              <p className="mt-1 text-[11px] text-lichen">Clique para abrir o furo</p>
            </div>
          )}

          {podeEscrever && editor && camadasEditor.length > 0 && (
            <CamadaEditor
              aberto
              ancora={{ x: editor.x, y: editor.y }}
              titulo={editor.titulo}
              camadas={camadasEditor}
              unidades={unidades}
              resultado={resultadoEditor}
              onResultado={setResultadoEditor}
              onFechar={() => {
                setEditor(null);
                setResultadoEditor(null);
                setAtivo(null);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

const ROTULO_SIMBOLO: Record<string, string> = {
  "nao-classificada": "Não classificada (não correlaciona)",
  inferido: "Tracejado: inferido além de furo raso",
  lente: "Lente (fecha no meio do vão)",
  na: "Nível d'água (24 h, ou inicial)",
  vazio: "Sem dados (vão acima do máximo)",
  estimada: "Boca com cota estimada (MDT/projeto)",
};

function SimboloLegenda({ x, y, chave, cor, vazioId }: { x: number; y: number; chave: string; cor?: string; vazioId: string }) {
  if (cor) return <rect x={x} y={y} width={20} height={11} fill={cor} stroke={TINTA} strokeWidth={0.6} />;
  switch (chave) {
    case "nao-classificada":
      return <rect x={x} y={y} width={20} height={11} fill={NAO_CLASSIFICADA} stroke={TINTA} strokeWidth={0.6} />;
    case "inferido":
      return <rect x={x} y={y} width={20} height={11} fill="#ffffff" stroke={TINTA} strokeWidth={1} strokeDasharray="5 3" />;
    case "lente":
      return <path d={`M${x},${y + 5.5} L${x + 20},${y} L${x + 20},${y + 11} Z`} fill={LIQUEN} fillOpacity={0.7} stroke={TINTA} strokeWidth={0.6} />;
    case "na":
      return (
        <g>
          <line x1={x} x2={x + 20} y1={y + 9} y2={y + 9} stroke={AGUA} strokeWidth={1.6} strokeDasharray="6 3" />
          <path d={`M${x + 6},${y} L${x + 14},${y} L${x + 10},${y + 7} Z`} fill={AGUA} stroke={DADO} strokeWidth={0.8} />
        </g>
      );
    case "vazio":
      return <rect x={x} y={y} width={20} height={11} fill={`url(#${vazioId})`} stroke={VAZIO_TRACO} strokeWidth={0.6} />;
    case "estimada":
      return (
        <g>
          <line x1={x} x2={x + 20} y1={y + 5.5} y2={y + 5.5} stroke={VALOR} strokeWidth={2} strokeDasharray="3 2" />
          <circle cx={x + 10} cy={y + 5.5} r={3} fill="#ffffff" stroke={VALOR} strokeWidth={1.4} />
        </g>
      );
    default:
      return null;
  }
}
