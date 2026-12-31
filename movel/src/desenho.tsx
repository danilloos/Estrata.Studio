/** Corte do pavimento: barra proporcional à espessura e a lista das camadas, de cima para baixo. Cores iguais às do site. */
import { StyleSheet, Text, View } from "react-native";
import { espessuraTotalCm, FUNCAO_PAVIMENTO_ROTULO, rotuloMaterial } from "@/lib/domain/sondagem/janela_pavimento";
import { lerNumero } from "@/lib/domain/malha/numeros";
import { CHART_COLORS } from "@/lib/theme/chart-colors";
import type { FormCamada } from "./registro";
import { COR } from "./tema";

/** Mesma escolha de `app/components/sondagem/materiais.tsx`. Macadame usa o ciano da marca (`--chart-cyan`). */
const COR_MATERIAL: Record<string, string> = {
  concreto_asfaltico: CHART_COLORS.chartForest,
  tratamento_superficial: CHART_COLORS.chartTeal,
  brita_graduada: CHART_COLORS.chartOlive,
  solo_cimento: CHART_COLORS.chartPlum,
  macadame: "#22b8b5",
  solo_estabilizado: CHART_COLORS.saffron,
  paralelepipedo: CHART_COLORS.chartIris,
  concreto_cimento: CHART_COLORS.lichen,
};
const corDe = (c: FormCamada) => (c.funcao === "subleito" ? CHART_COLORS.lichen : (COR_MATERIAL[c.materialCod] ?? CHART_COLORS.forestInk));

/** Quantas linhas cabem na lista sem empurrar o formulário para fora da tela. */
const LINHAS = 5;

export function nomeDaCamada(c: FormCamada): string {
  const material = rotuloMaterial(c.materialCod, c.materialTexto);
  return [FUNCAO_PAVIMENTO_ROTULO[c.funcao] ?? "Camada", material].filter(Boolean).join(": ");
}

export function Corte({ camadas }: { camadas: FormCamada[] }) {
  const medidas = camadas.map((c) => ({ c, cm: lerNumero(c.espessuraCm) ?? 0 }));
  const total = espessuraTotalCm(medidas.map(({ c, cm }) => ({ funcao: c.funcao, espessuraCm: cm })));
  return (
    <View style={d.corte} accessible accessibilityLabel={`Corte do pavimento, ${camadas.length} camadas, pavimento com ${total} centímetros`}>
      <View style={d.barra}>
        {medidas.map(({ c, cm }) => (
          <View key={c.id} style={{ flexGrow: cm, flexBasis: 6, backgroundColor: corDe(c), borderBottomWidth: 1, borderColor: COR.papel }} />
        ))}
      </View>
      <View style={d.lista}>
        {medidas.slice(0, LINHAS).map(({ c, cm }) => (
          <View key={c.id} style={d.linha}>
            <View style={[d.marca, { backgroundColor: corDe(c) }]} />
            <Text style={d.nome} numberOfLines={1}>
              {nomeDaCamada(c)}
            </Text>
            <Text style={d.medida}>{cm ? `${cm} cm` : "sem medida"}</Text>
          </View>
        ))}
        {camadas.length > LINHAS ? <Text style={d.nome}>e mais {camadas.length - LINHAS}</Text> : null}
        <Text style={d.total}>Pavimento: {total} cm</Text>
      </View>
    </View>
  );
}

const d = StyleSheet.create({
  corte: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: COR.papel,
    borderBottomWidth: 1,
    borderBottomColor: COR.linha,
  },
  barra: { width: 44, minHeight: 72 },
  lista: { flex: 1, gap: 2 },
  linha: { flexDirection: "row", alignItems: "center", gap: 8 },
  marca: { width: 12, height: 12 },
  nome: { flex: 1, fontSize: 15, lineHeight: 20, color: COR.texto },
  medida: { fontSize: 15, lineHeight: 20, color: COR.texto, fontVariant: ["tabular-nums"] },
  total: { fontSize: 15, lineHeight: 20, fontWeight: "600", color: COR.texto },
});
