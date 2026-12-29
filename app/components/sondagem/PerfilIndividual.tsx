"use client";

import { useId, type Ref } from "react";
import { formatDate } from "@/lib/domain/format";
import { FUNCAO_PAVIMENTO_ROTULO, rotuloMaterial } from "@/lib/domain/sondagem/janela_pavimento";
import { formatKm } from "@/lib/trecho/format";
import { COTA_ORIGEM_ROTULO, CRITERIO_ROTULO, TIPO_ROTULO, type CriterioParalisacao } from "@/lib/sondagem/status";
import type { SondagemDetalhe, SondagemUnidadeRow } from "@/lib/sondagem/schema";
import { hachurasDe } from "./hachuras";
import { passoRotuloCompacto } from "./escalaCompacta";

/**
 * Perfil individual do furo — SPECS §Sondagens §5. Desenho técnico no layout do
 * boletim NBR 6484: régua de profundidade (+ cota), coluna litológica, NA,
 * gráfico N-SPT, [recuperação/RQD], [função/material], descrição.
 *
 * Componente PURO (props → SVG, sem fetch): o perfil longitudinal reusa a
 * versão `compacto` no tooltip. Os `id` de `<pattern>` saem de `useId`, então
 * duas instâncias na mesma página não colidem. Fontes e cores são inline: o
 * SVG exportado não depende do CSS da página. Fundo branco (DS §9.7: A4 em
 * branco puro).
 */

export type UnidadePerfil = SondagemUnidadeRow & { hachura?: string | null };

export interface PerfilIndividualProps {
  sondagem: SondagemDetalhe;
  unidades: UnidadePerfil[];
  /** Sem cabeçalho, sem descrição e sem legenda — para tooltip. */
  compacto?: boolean;
  /** Largura renderizada (CSS px). Padrão = largura do viewBox. */
  larguraPx?: number;
  /** Escala vertical (px/m); só vale com `compacto` (ver `escalaCompacta`). Sem ela, mínimo de 40 px/m. */
  pxPorMetro?: number;
  /** Texto do `aria-label` do SVG; padrão "Perfil individual do furo <código>". */
  rotuloAcessivel?: string;
  svgRef?: Ref<SVGSVGElement>;
}

// ---------------------------------------------------------------------------
// Constantes de desenho
// ---------------------------------------------------------------------------

const LARGURA = 720;
const MARGEM = 8;
const PX_POR_METRO_MIN = 40;
const N_MAX = 50;
const PEN_COMPLETA = 15;
const NAO_CLASSIFICADA = "#d1d5db";

const TINTA = "#262b2f";
const LIQUEN = "#535b61";
const GRADE = "#d5dbdb";
const DADO = "#003d3d";
const VALOR = "#7d500c";
const AGUA = "#22B8B5";
const ALERTA = "#a32d26";

const FONTE_TEXTO = "Overpass, 'Helvetica Neue', Arial, sans-serif";
const FONTE_DADO = FONTE_TEXTO;

const W = { prof: 40, cota: 54, lito: 58, na: 46, nspt: 168, manobra: 86, pav: 96 };
const H_CABECALHO = 62;
const H_TITULOS = 30;
const H_BOCA = 16;
const H_LINHA = 13;
/** Distância mínima (px) entre dois rótulos de profundidade/cota. */
const H_ROTULO_MIN = 12;
/** Janela e testemunho têm camadas de poucos centímetros: a escala cresce até a mais fina caber em duas linhas de texto, com este teto de altura. */
const ALTURA_RASO_MAX = 640;

const ORIGEM_ROTULO: Record<string, string> = {
  aterro: "Aterro",
  transportado: "Solo transportado",
  residual: "Solo residual",
  saprolito: "Saprolito",
  rocha_alterada: "Rocha alterada",
  rocha_sa: "Rocha sã",
  pavimento: "Pavimento",
};
const NA_ROTULO: Record<string, string> = { inicial: "inicial", "24h": "24 h", outro: "outro" };

// O formatDecimal do projeto troca 0 por "—" (KPI); aqui 0 m e N = 0 são dado.
const fmts = new Map<number, Intl.NumberFormat>();
function num(v: number, casas: number): string {
  let f = fmts.get(casas);
  if (!f) {
    f = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
    fmts.set(casas, f);
  }
  return f.format(v);
}
const cm = (v: number) => (Number.isInteger(v) ? String(v) : num(v, 1));

// ---------------------------------------------------------------------------
// Leitura tolerante das filhas (Record<string, unknown> vindo de getSondagem)
// ---------------------------------------------------------------------------

const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const s = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

/** Quebra simples por largura estimada (SVG não quebra texto). */
function quebrar(texto: string, maxCar: number, maxLinhas: number): string[] {
  const linhas: string[] = [];
  let atual = "";
  for (const palavra of texto.split(/\s+/).filter(Boolean)) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (tentativa.length <= maxCar || !atual) atual = tentativa;
    else {
      linhas.push(atual);
      atual = palavra;
    }
  }
  if (atual) linhas.push(atual);
  if (linhas.length > maxLinhas) {
    const cortadas = linhas.slice(0, Math.max(1, maxLinhas));
    cortadas[cortadas.length - 1] = `${cortadas[cortadas.length - 1].replace(/.{0,1}$/, "")}…`;
    return cortadas;
  }
  return linhas;
}

/** Registro bruto da 1ª parcela que não completou 15 cm (ex.: "30/12"). */
function registroImpenetravel(r: Record<string, unknown>): string | null {
  for (const i of [1, 2, 3]) {
    const pen = n(r[`pen_${i}_cm`]);
    if (pen !== null && pen < PEN_COMPLETA) return `${n(r[`golpes_${i}`]) ?? 0}/${cm(pen)}`;
  }
  return null;
}

// ---------------------------------------------------------------------------

interface Coluna {
  x: number;
  w: number;
}

export function PerfilIndividual({
  sondagem,
  unidades,
  compacto = false,
  larguraPx,
  pxPorMetro,
  rotuloAcessivel,
  svgRef,
}: PerfilIndividualProps) {
  const uid = `perfil${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  const camadas = sondagem.camadas;
  const temCota = sondagem.cota_boca_m !== null;
  const cotaEstimada = sondagem.cota_origem === "mdt" || sondagem.cota_origem === "topografia_projeto";
  const temManobras = sondagem.manobras.length > 0;
  const temPavimento = sondagem.tipo === "pavimento" || sondagem.tipo === "poco_inspecao" || sondagem.tipo === "testemunho";
  const temSpt = sondagem.spt.length > 0 || sondagem.tipo === "spt" || sondagem.tipo === "mista";

  // Colunas da esquerda para a direita
  let cursor = MARGEM;
  const col = (w: number): Coluna => {
    const c = { x: cursor, w };
    cursor += w;
    return c;
  };
  const cProf = col(W.prof);
  const cCota = temCota ? col(W.cota) : null;
  const cLito = col(W.lito);
  const cNa = col(W.na);
  const cNspt = temSpt ? col(W.nspt) : null;
  const cMan = temManobras ? col(W.manobra) : null;
  const cPav = temPavimento ? col(W.pav) : null;
  const cDesc = compacto ? null : col(Math.max(120, LARGURA - MARGEM - cursor));
  const largura = compacto ? cursor + MARGEM : LARGURA;
  const xFim = largura - MARGEM;

  // Extensão vertical
  const raso = !compacto && (sondagem.tipo === "pavimento" || sondagem.tipo === "testemunho");
  const fundo = Math.max(
    raso ? 0.1 : 1,
    sondagem.prof_final_m || 0,
    ...camadas.map((c) => n(c.prof_ate_m) ?? 0),
    ...sondagem.spt.map((r) => (n(r.prof_m) ?? 0) + 0.45),
    ...sondagem.manobras.map((m) => n(m.prof_ate_m) ?? 0)
  );
  const maisFina = Math.min(...camadas.map((c) => (n(c.prof_ate_m) ?? 0) - (n(c.prof_de_m) ?? 0)).filter((e) => e > 0));
  const ppm = raso
    ? Math.max(PX_POR_METRO_MIN, Math.min((2 * H_LINHA) / maisFina, ALTURA_RASO_MAX / fundo))
    : compacto && pxPorMetro !== undefined
      ? pxPorMetro
      : PX_POR_METRO_MIN;
  const passoRegua = raso && ppm * 0.1 >= H_ROTULO_MIN ? 0.1 : 0.5;
  const yTitulos = compacto ? MARGEM : H_CABECALHO;
  const y0 = yTitulos + H_TITULOS + H_BOCA;
  const yFundo = y0 + fundo * ppm;
  const y = (prof: number) => y0 + prof * ppm;
  // Rótulos de metro só quando há altura para eles (completo: todos a 40 px/m; compacto: passo redondo 1/2/5/10… m, rótulos a 18 px ou mais).
  const passoRotulo = compacto ? passoRotuloCompacto(ppm) : Math.max(1, Math.ceil(H_ROTULO_MIN / ppm));

  const naLidos = sondagem.na.filter((r) => (r.tipo === "inicial" || r.tipo === "24h") && n(r.prof_na_m) !== null);
  const naAusentes = sondagem.na.filter((r) => r.nao_encontrado === true);

  // Unidades usadas → padrões
  const porId = new Map(unidades.map((u) => [u.id, u]));
  const usadasNoFuro = camadas
    .map((c) => porId.get(s(c.unidade_id) ?? ""))
    .filter((u): u is UnidadePerfil => Boolean(u));
  const hachuras = hachurasDe(usadasNoFuro, uid);
  const preenchimento = (c: Record<string, unknown>): string => {
    const u = porId.get(s(c.unidade_id) ?? "");
    return u ? hachuras.preenchimento(u) : NAO_CLASSIFICADA;
  };
  const usadas = Array.from(
    new Map(
      camadas.map((c) => {
        const u = porId.get(s(c.unidade_id) ?? "");
        return [u?.id ?? "", u ?? null] as const;
      })
    ).entries()
  );

  // Rodapé: NA não encontrado + legenda
  const linhasRodape = compacto ? 0 : naAusentes.length + (usadas.length ? 1 + Math.ceil(usadas.length / 3) : 0);
  const altura = Math.ceil(yFundo + (linhasRodape ? 14 + linhasRodape * 16 : 0) + MARGEM + 12);

  const xN = (v: number) => cNspt!.x + 10 + (Math.min(v, N_MAX) / N_MAX) * (cNspt!.w - 20);

  const pontosN = sondagem.spt
    .map((r) => ({ prof: n(r.prof_m), nspt: n(r.nspt), r }))
    .filter((p): p is { prof: number; nspt: number | null; r: Record<string, unknown> } => p.prof !== null)
    .sort((a, b) => a.prof - b.prof);
  const comN = pontosN.filter((p) => p.nspt !== null) as { prof: number; nspt: number; r: Record<string, unknown> }[];

  const titulo = (c: Coluna | null, texto: string, sub?: string) =>
    c && (
      <g>
        <text x={c.x + c.w / 2} y={yTitulos + 13} textAnchor="middle" fontSize={10} fontWeight={600} fill={TINTA}>
          {texto}
        </text>
        {sub && (
          <text x={c.x + c.w / 2} y={yTitulos + 25} textAnchor="middle" fontSize={9} fill={LIQUEN} fontFamily={FONTE_DADO}>
            {sub}
          </text>
        )}
      </g>
    );

  const kmTexto =
    sondagem.km !== null ? `${sondagem.rodovia ?? ""} km ${formatKm(sondagem.km)}${sondagem.lado ? ` ${sondagem.lado}` : ""}` : "Fora da malha";
  const coordTexto =
    sondagem.latitude !== null && sondagem.longitude !== null
      ? `${num(sondagem.latitude, 5)}°, ${num(sondagem.longitude, 5)}°`
      : null;
  const cotaTexto =
    sondagem.cota_boca_m !== null
      ? `Cota ${num(sondagem.cota_boca_m, 2)} m${sondagem.cota_origem ? ` (${COTA_ORIGEM_ROTULO[sondagem.cota_origem as keyof typeof COTA_ORIGEM_ROTULO] ?? sondagem.cota_origem})` : ""}`
      : "Sem cota";
  const dataIni = formatDate(s(sondagem.dados.data_inicio));
  const dataFim = formatDate(sondagem.data_fim);
  const criterio = s(sondagem.dados.criterio_paralisacao);
  const linha3 = [
    dataIni || dataFim ? `Execução ${[dataIni, dataFim].filter(Boolean).join(" a ")}` : null,
    `Prof. final ${num(sondagem.prof_final_m, 2)} m`,
    criterio ? `Paralisação: ${CRITERIO_ROTULO[criterio as CriterioParalisacao] ?? criterio}` : null,
  ]
    .filter(Boolean)
    .join("  ·  ");

  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${largura} ${altura}`}
      width={larguraPx ?? largura}
      height={larguraPx ? (larguraPx * altura) / largura : altura}
      fontFamily={FONTE_TEXTO}
      style={{ fontVariantNumeric: "tabular-nums" }}
      role="img"
      aria-label={rotuloAcessivel ?? `Perfil individual do furo ${sondagem.codigo}`}
      data-perfil-individual
    >
      <defs>{hachuras.defs}</defs>

      <rect x={0} y={0} width={largura} height={altura} fill="#ffffff" />

      {/* Cabeçalho do boletim */}
      {!compacto && (
        <g>
          <text x={MARGEM} y={20} fontSize={15} fontWeight={700} fill={TINTA} fontFamily={FONTE_DADO}>
            {sondagem.codigo}
          </text>
          <text x={MARGEM + sondagem.codigo.length * 9.5 + 10} y={20} fontSize={12} fill={LIQUEN}>
            {TIPO_ROTULO[sondagem.tipo]}
          </text>
          <text x={MARGEM} y={37} fontSize={10.5} fill={TINTA} fontFamily={FONTE_DADO}>
            {[kmTexto, coordTexto, cotaTexto].filter(Boolean).join("  ·  ")}
          </text>
          <text x={MARGEM} y={52} fontSize={10.5} fill={LIQUEN}>
            {linha3}
          </text>
        </g>
      )}

      {/* Títulos das colunas */}
      <line x1={MARGEM} x2={xFim} y1={yTitulos} y2={yTitulos} stroke={TINTA} strokeWidth={1} />
      {titulo(cProf, "Prof.", "(m)")}
      {titulo(cCota, "Cota", "(m)")}
      {titulo(cLito, "Perfil")}
      {titulo(cNa, "NA")}
      {cNspt && (
        <g>
          <text x={cNspt.x + cNspt.w / 2} y={yTitulos + 13} textAnchor="middle" fontSize={10} fontWeight={600} fill={TINTA}>
            N-SPT (golpes/30 cm)
          </text>
          {[0, 10, 20, 30, 40, 50].map((v) => (
            <text key={v} x={xN(v)} y={yTitulos + 25} textAnchor="middle" fontSize={9} fill={LIQUEN} fontFamily={FONTE_DADO}>
              {v}
            </text>
          ))}
        </g>
      )}
      {titulo(cMan, "Rec. · RQD", "(%)")}
      {titulo(cPav, "Função", "material")}
      {cDesc && (
        <text x={cDesc.x + 6} y={yTitulos + 13} fontSize={10} fontWeight={600} fill={TINTA}>
          Descrição tátil-visual · origem
        </text>
      )}
      <line x1={MARGEM} x2={xFim} y1={yTitulos + H_TITULOS} y2={yTitulos + H_TITULOS} stroke={TINTA} strokeWidth={0.75} />

      {/* Grade vertical do N-SPT */}
      {cNspt &&
        [0, 10, 20, 30, 40, 50].map((v) => (
          <line key={v} x1={xN(v)} x2={xN(v)} y1={y0} y2={yFundo} stroke={GRADE} strokeWidth={v === 0 ? 0.75 : 0.5} />
        ))}

      {/* Régua de profundidade e de cota */}
      <g fontFamily={FONTE_DADO} fontSize={9.5}>
        {Array.from({ length: Math.floor(fundo / passoRegua + 1e-6) + 1 }, (_, i) => (passoRegua === 0.1 ? i / 10 : i / 2)).map((p) => {
          const inteiro = Number.isInteger(p);
          const rotulado = passoRegua === 0.1 || (inteiro && p % passoRotulo === 0);
          return (
            <g key={p}>
              <line
                x1={cProf.x + cProf.w - (inteiro ? 8 : 4)}
                x2={cProf.x + cProf.w}
                y1={y(p)}
                y2={y(p)}
                stroke={TINTA}
                strokeWidth={0.75}
              />
              {rotulado && (
                <text x={cProf.x + cProf.w - 11} y={y(p) + 3.5} textAnchor="end" fill={TINTA}>
                  {inteiro ? p : num(p, 1)}
                </text>
              )}
            </g>
          );
        })}
        <line x1={cProf.x + cProf.w} x2={cProf.x + cProf.w} y1={y0} y2={yFundo} stroke={TINTA} strokeWidth={0.75} />
        {cCota && sondagem.cota_boca_m !== null && (
          <g data-escala-cota>
            {Array.from({ length: Math.floor(fundo) + 1 }, (_, i) => i).map((p) => (
              <g key={p}>
                <line x1={cCota.x + cCota.w - 6} x2={cCota.x + cCota.w} y1={y(p)} y2={y(p)} stroke={LIQUEN} strokeWidth={0.75} />
                {p % passoRotulo === 0 && (
                  <text x={cCota.x + cCota.w - 9} y={y(p) + 3.5} textAnchor="end" fill={LIQUEN}>
                    {num(sondagem.cota_boca_m! - p, 2)}
                  </text>
                )}
              </g>
            ))}
            <line x1={cCota.x + cCota.w} x2={cCota.x + cCota.w} y1={y0} y2={yFundo} stroke={LIQUEN} strokeWidth={0.75} />
          </g>
        )}
      </g>

      {/* Coluna litológica + descrição + função/material */}
      {camadas.length === 0 ? (
        <text x={(cDesc ?? cLito).x + 6} y={y0 + 18} fontSize={11} fill={LIQUEN} fontStyle="italic">
          Nenhuma camada lançada
        </text>
      ) : (
        camadas.map((c, i) => {
          const de = n(c.prof_de_m) ?? 0;
          const ate = n(c.prof_ate_m) ?? de;
          const h = (ate - de) * ppm;
          const id = s(c.id) ?? `camada-${i}`;
          const descricao = `${s(c.descricao) ?? ""}${c.lente === true ? " (lente)" : ""}`;
          const origem = ORIGEM_ROTULO[s(c.origem) ?? ""];
          const maxLinhas = Math.max(1, Math.floor((h - 4) / H_LINHA));
          const linhas = cDesc ? quebrar(descricao, Math.floor((cDesc.w - 12) / 5.9), origem && maxLinhas > 1 ? maxLinhas - 1 : maxLinhas) : [];
          const funcao = FUNCAO_PAVIMENTO_ROTULO[s(c.funcao_pavimento) ?? ""];
          const material = rotuloMaterial(s(c.material_pavimento_cod), s(c.material_pavimento));
          return (
            <g key={id}>
              <title>{`${num(de, 2)}–${num(ate, 2)} m · ${descricao}`}</title>
              <rect
                data-camada={id}
                x={cLito.x}
                y={y(de)}
                width={cLito.w}
                height={Math.max(h, 0.5)}
                fill={preenchimento(c)}
                stroke={TINTA}
                strokeWidth={0.75}
              />
              <line x1={cLito.x + cLito.w} x2={xFim} y1={y(ate)} y2={y(ate)} stroke={GRADE} strokeWidth={0.75} />
              {cDesc && (
                <text x={cDesc.x + 6} y={y(de) + 12} fontSize={10.5} fill={TINTA}>
                  {linhas.map((l, k) => (
                    <tspan key={k} x={cDesc.x + 6} dy={k === 0 ? 0 : H_LINHA}>
                      {l}
                    </tspan>
                  ))}
                  {origem && maxLinhas > 1 && (
                    <tspan x={cDesc.x + 6} dy={H_LINHA} fill={LIQUEN} fontStyle="italic">
                      {origem}
                    </tspan>
                  )}
                </text>
              )}
              {cPav && compacto && (funcao || material) && Math.floor(h / H_LINHA) >= 1 && (
                // Compacto: só o que cabe na altura da camada (uma linha por H_LINHA); o resto se omite.
                <text x={cPav.x + 6} y={y(de) + 12} fontSize={10} fill={TINTA}>
                  {[
                    funcao ? { k: "f", t: funcao, mono: false } : null,
                    material ? { k: "m", t: material, mono: true } : null,
                  ]
                    .filter((l): l is { k: string; t: string; mono: boolean } => l !== null)
                    .slice(0, Math.floor(h / H_LINHA))
                    .map((l, k) => (
                      <tspan key={l.k} x={cPav.x + 6} dy={k === 0 ? undefined : H_LINHA} {...(l.mono ? { fontFamily: FONTE_DADO, fill: VALOR } : {})}>
                        {l.t}
                      </tspan>
                    ))}
                </text>
              )}
              {cPav && !compacto && (funcao || material) && (
                <text x={cPav.x + 6} y={y(de) + 12} fontSize={10} fill={TINTA}>
                  {funcao && <tspan x={cPav.x + 6}>{funcao}</tspan>}
                  {material && (
                    <tspan x={cPav.x + 6} dy={funcao && h >= 2 * H_LINHA ? H_LINHA : 0} dx={funcao && h < 2 * H_LINHA ? 4 : 0} fontFamily={FONTE_DADO} fill={VALOR}>
                      {material}
                    </tspan>
                  )}
                </text>
              )}
            </g>
          );
        })
      )}

      {/* Boca do furo: tracejada quando a cota é estimada (MDT/topografia) */}
      <line
        data-boca
        x1={MARGEM}
        x2={xFim}
        y1={y0}
        y2={y0}
        stroke={TINTA}
        strokeWidth={1.25}
        strokeDasharray={cotaEstimada ? "6 3" : undefined}
      />
      {temCota && (
        <text x={xFim} y={y0 - 4} textAnchor="end" fontSize={9.5} fill={cotaEstimada ? VALOR : TINTA} fontFamily={FONTE_DADO}>
          {`Boca ${num(sondagem.cota_boca_m!, 2)} m${cotaEstimada ? " — cota estimada" : ""}`}
        </text>
      )}

      {/* Nível d'água */}
      {naLidos.map((r, i) => {
        const p = n(r.prof_na_m)!;
        const cx = cNa.x + cNa.w / 2;
        return (
          <g key={s(r.id) ?? i} data-na={r.tipo as string}>
            <line x1={cLito.x} x2={cNa.x + cNa.w} y1={y(p)} y2={y(p)} stroke={AGUA} strokeWidth={1} strokeDasharray="3 2" />
            <path d={`M${cx - 6},${y(p) - 9} L${cx + 6},${y(p) - 9} L${cx},${y(p)} Z`} fill={AGUA} stroke={DADO} strokeWidth={0.75} />
            <text x={cx} y={y(p) - 12} textAnchor="middle" fontSize={8} fill={DADO}>
              {NA_ROTULO[r.tipo as string]}
            </text>
            <text x={cx} y={y(p) + 11} textAnchor="middle" fontSize={9} fill={DADO} fontFamily={FONTE_DADO}>
              {num(p, 2)}
            </text>
          </g>
        );
      })}

      {/* N-SPT */}
      {cNspt && (
        <g fontFamily={FONTE_DADO}>
          {comN.length > 1 && (
            <polyline
              points={comN.map((p) => `${xN(p.nspt)},${y(p.prof)}`).join(" ")}
              fill="none"
              stroke={DADO}
              strokeWidth={1.25}
            />
          )}
          {pontosN.map((p, idx) => {
            if (p.nspt === null) {
              const bruto = registroImpenetravel(p.r);
              if (!bruto) return null;
              const x = xN(N_MAX);
              return (
                <g key={`${p.prof}-${idx}`} data-impenetravel>
                  <title>{`Impenetrável a ${num(p.prof, 2)} m: ${bruto} (golpes/cm)`}</title>
                  <path d={`M${x - 5},${y(p.prof) + 4} L${x + 5},${y(p.prof) + 4} L${x},${y(p.prof) - 5} Z`} fill={ALERTA} />
                  <text x={x - 8} y={y(p.prof) + 3.5} textAnchor="end" fontSize={9.5} fill={ALERTA}>
                    {bruto}
                  </text>
                </g>
              );
            }
            const cortado = p.nspt > N_MAX;
            const x = xN(p.nspt);
            return (
              <g key={`${p.prof}-${idx}`}>
                <circle data-nspt={p.nspt} cx={x} cy={y(p.prof)} r={3} fill={cortado ? "#ffffff" : DADO} stroke={DADO} strokeWidth={1.25} />
                <text
                  x={cortado ? x - 7 : x + 6}
                  y={y(p.prof) + 3.5}
                  textAnchor={cortado ? "end" : "start"}
                  fontSize={9.5}
                  fontWeight={600}
                  fill={VALOR}
                >
                  {p.nspt}
                </text>
              </g>
            );
          })}
        </g>
      )}

      {/* Manobras: recuperação (cheia) e RQD (âmbar) por manobra */}
      {cMan &&
        sondagem.manobras.map((m, i) => {
          const de = n(m.prof_de_m) ?? 0;
          const ate = n(m.prof_ate_m) ?? de;
          const rec = n(m.recuperacao_pct);
          const rqd = n(m.rqd_pct);
          const wUtil = cMan.w - 10;
          const meio = (y(de) + y(ate)) / 2;
          return (
            <g key={s(m.id) ?? i} fontFamily={FONTE_DADO}>
              <rect x={cMan.x + 4} y={y(de)} width={cMan.w - 8} height={(ate - de) * ppm} fill="none" stroke={GRADE} />
              {rec !== null && (
                <rect data-recuperacao={rec} x={cMan.x + 5} y={meio - 9} width={(rec / 100) * wUtil} height={7} fill={DADO} />
              )}
              {rqd !== null && (
                <rect data-rqd={rqd} x={cMan.x + 5} y={meio + 2} width={(rqd / 100) * wUtil} height={7} fill={VALOR} />
              )}
              <text x={cMan.x + cMan.w / 2} y={meio + 20} textAnchor="middle" fontSize={9} fill={TINTA}>
                {`${rec ?? "—"} · ${rqd ?? "—"}`}
              </text>
            </g>
          );
        })}

      {/* Fundo do furo */}
      <line x1={MARGEM} x2={xFim} y1={yFundo} y2={yFundo} stroke={TINTA} strokeWidth={1} />

      {/* Rodapé: NA não encontrado + legenda das unidades */}
      {!compacto && (
        <g fontSize={10}>
          {naAusentes.map((r, i) => (
            <text key={s(r.id) ?? i} x={MARGEM} y={yFundo + 22 + i * 16} fill={DADO}>
              {`NA não encontrado (${NA_ROTULO[r.tipo as string] ?? r.tipo})`}
            </text>
          ))}
          {usadas.length > 0 &&
            usadas.map(([chave, u], i) => {
              const base = yFundo + 22 + naAusentes.length * 16 + 16;
              const lx = MARGEM + (i % 3) * 230;
              const ly = base + Math.floor(i / 3) * 16;
              const fill = u ? hachuras.preenchimento(u) : NAO_CLASSIFICADA;
              return (
                <g key={chave || "nc"}>
                  <rect x={lx} y={ly - 9} width={18} height={11} fill={fill} stroke={TINTA} strokeWidth={0.5} />
                  <text x={lx + 24} y={ly} fill={TINTA}>
                    {u ? u.nome : "Não classificada"}
                  </text>
                </g>
              );
            })}
        </g>
      )}
    </svg>
  );
}
