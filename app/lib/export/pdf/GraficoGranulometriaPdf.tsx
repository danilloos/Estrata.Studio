/**
 * Gráfico "Distribuição granulométrica" da FE09 no laudo PDF: o mesmo desenho da tela, com as medidas de
 * `lib/ficha/grafico_granulometria`. O react-pdf não tem hachura (`pattern`) nem contorno atrás da letra: a hachura
 * do ponto fora da faixa são riscos, e um fundo branco separa o nome da peneira da linha vizinha.
 */
import React from "react";
import { Circle, G, Path, Polygon, Polyline, Rect, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import { FE09_PENEIRAS, type PontoGranulometria } from "@/lib/domain/ficha_catalogo/FE09_granulometria_agregados";
import {
  BASE, DIR, ESQ, MM_NO_EIXO, PCT_NO_EIXO, TOPO, contornoDaFaixa, fmtMm, limiteFurado, linhaDaAmostra, textoForaDaFaixa, x, y,
} from "@/lib/ficha/grafico_granulometria";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import { FONTE_LAUDO } from "./fontes";

const estilos = StyleSheet.create({
  legenda: { flexDirection: "row", gap: 14, marginBottom: 3, color: CHART_COLORS.stone, fontSize: 8 },
  item: { flexDirection: "row", alignItems: "center", gap: 4 },
  fora: { color: CHART_COLORS.blockDark, fontSize: 8, marginBottom: 3 },
  foraTitulo: { fontWeight: 700 },
  foraLista: { flexDirection: "row", flexWrap: "wrap" },
  foraItem: { width: "33%" },
  desenho: { alignSelf: "center" },
  // Texto dentro do desenho não herda a fonte da página.
  eixo: { fontFamily: FONTE_LAUDO, fontSize: 10 },
  peneira: { fontFamily: FONTE_LAUDO, fontSize: 10, fontWeight: 700 },
});

/** Menor que a largura útil da folha (531 pt) para caber abaixo dos resultados, na primeira página; proporção 640 × 350. */
const LARGURA = 480;
const ALTURA = (LARGURA * 350) / 640;

export function GraficoGranulometriaPdf({ pontos }: { readonly pontos: readonly PontoGranulometria[] }) {
  const temFaixa = pontos.some((p) => p.min !== null || p.max !== null);
  const fora = pontos.filter((p) => limiteFurado(p) !== null);
  const faixa = contornoDaFaixa(pontos);
  return (
    <View>
      <View style={estilos.legenda}>
        <View style={estilos.item}>
          <Svg viewBox="0 0 24 14" width={18} height={10.5}>
            <Path d="M0 7H24" stroke={CHART_COLORS.chartTeal} strokeWidth={2.4} />
            <Circle cx={12} cy={7} r={3.2} fill="white" stroke={CHART_COLORS.chartTeal} strokeWidth={2} />
          </Svg>
          <Text>Amostra</Text>
        </View>
        {temFaixa && (
          <View style={estilos.item}>
            <Svg viewBox="0 0 24 14" width={18} height={10.5}>
              <Rect x={0} y={0} width={24} height={14} fill={CHART_COLORS.chartTeal} fillOpacity={0.16} />
              <Path d="M6 1H18M6 13H18" stroke={CHART_COLORS.mist} strokeWidth={1.6} />
            </Svg>
            <Text>Faixa de trabalho</Text>
          </View>
        )}
      </View>
      {fora.length > 0 && (
        <View style={estilos.fora}>
          <Text style={estilos.foraTitulo}>Fora da faixa de trabalho</Text>
          <View style={estilos.foraLista}>
            {fora.map((p) => (
              <Text key={p.mm} style={estilos.foraItem}>{textoForaDaFaixa(p)}</Text>
            ))}
          </View>
        </View>
      )}
      <Svg viewBox="0 0 640 350" width={LARGURA} height={ALTURA} style={estilos.desenho}>
        {PCT_NO_EIXO.map((pct) => (
          <G key={pct}>
            <Path d={`M${ESQ} ${y(pct)}H${DIR}`} stroke={CHART_COLORS.dataBorder} strokeWidth={1} />
            <Text x={ESQ - 8} y={y(pct) + 4} textAnchor="end" fill={CHART_COLORS.stone} style={estilos.eixo}>
              {String(pct)}
            </Text>
          </G>
        ))}
        {/* Nomes em duas alturas: peneiras vizinhas ficam perto demais na escala logarítmica. */}
        {FE09_PENEIRAS.map(({ row, mm }, i) => (
          <Path key={row} d={`M${x(mm)} ${i % 2 ? 20 : 36}V${BASE}`} stroke={CHART_COLORS.dataBorder} strokeWidth={1} />
        ))}
        {FE09_PENEIRAS.map(({ row, mm, rotulo }, i) => (
          <G key={row}>
            {i % 2 === 0 && <Rect x={x(mm) - rotulo.length * 2.9} y={22} width={rotulo.length * 5.8} height={13} fill="white" />}
            <Text x={x(mm)} y={i % 2 ? 16 : 32} textAnchor="middle" fill={CHART_COLORS.forestInk} style={estilos.peneira}>
              {rotulo}
            </Text>
          </G>
        ))}
        {MM_NO_EIXO.map((mm) => (
          <Text key={mm} x={x(mm)} y={BASE + 17} textAnchor="middle" fill={CHART_COLORS.stone} style={estilos.eixo}>
            {fmtMm(mm)}
          </Text>
        ))}
        <Text x={(ESQ + DIR) / 2} y={BASE + 36} textAnchor="middle" fill={CHART_COLORS.stone} style={estilos.eixo}>
          Abertura das peneiras (mm)
        </Text>
        <G transform={`translate(13 ${(TOPO + BASE) / 2}) rotate(-90)`}>
          <Text x={0} y={0} textAnchor="middle" fill={CHART_COLORS.stone} style={estilos.eixo}>
            % passando
          </Text>
        </G>
        {faixa && <Polygon points={faixa} fill={CHART_COLORS.chartTeal} fillOpacity={0.16} />}
        {pontos.flatMap((p) =>
          [p.min, p.max].map((lim, i) =>
            lim === null ? null : (
              <Path key={`${p.mm}-${i}`} d={`M${x(p.mm) - 6} ${y(lim)}h12`} stroke={CHART_COLORS.mist} strokeWidth={1.6} />
            )
          )
        )}
        <Polyline points={linhaDaAmostra(pontos)} fill="none" stroke={CHART_COLORS.chartTeal} strokeWidth={2.4} />
        {pontos.map((p) =>
          limiteFurado(p) ? (
            <G key={p.mm} transform={`translate(${x(p.mm) - 6} ${y(p.passante) - 6})`}>
              <Rect x={0} y={0} width={12} height={12} fill="white" />
              <Path d="M0 4L4 0M0 8L8 0M0 12L12 0M4 12L12 4M8 12L12 8" stroke={CHART_COLORS.blockDot} strokeWidth={1.4} />
              <Rect x={0} y={0} width={12} height={12} fill="none" stroke={CHART_COLORS.blockDot} strokeWidth={1.6} />
            </G>
          ) : (
            <Circle key={p.mm} cx={x(p.mm)} cy={y(p.passante)} r={3.2} fill="white" stroke={CHART_COLORS.chartTeal} strokeWidth={2} />
          )
        )}
      </Svg>
    </View>
  );
}
