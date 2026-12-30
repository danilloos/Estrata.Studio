/** Peças das telas de campo: alvo de toque de 56 px e texto que cresce com o ajuste de fonte do aparelho. */
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { COR } from "./tema";

export function Tela({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <ScrollView style={s.fundo} contentContainerStyle={s.tela} keyboardShouldPersistTaps="handled">
      <Text style={s.titulo} accessibilityRole="header">
        {titulo}
      </Text>
      {children}
    </ScrollView>
  );
}

export function Botao(p: { texto: string; aoTocar: () => void; secundario?: boolean; ocupado?: boolean; desligado?: boolean }) {
  const parado = p.ocupado || p.desligado;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!parado, busy: !!p.ocupado }}
      disabled={parado}
      onPress={p.aoTocar}
      style={({ pressed }) => [
        s.botao,
        p.secundario ? s.botaoSecundario : { backgroundColor: pressed ? COR.acaoPressionada : COR.acao },
        p.secundario && pressed ? { backgroundColor: COR.escolhido } : null,
        p.desligado ? s.desligado : null,
      ]}
    >
      {p.ocupado ? <ActivityIndicator color={p.secundario ? COR.acao : COR.papel} /> : null}
      <Text style={[s.botaoTexto, { color: p.secundario ? COR.acao : COR.papel }]}>{p.texto}</Text>
    </Pressable>
  );
}

export function Aviso({ texto }: { texto: string | null }) {
  // A região existe sempre: o leitor de tela só anuncia o que muda dentro dela.
  return (
    <View accessibilityLiveRegion="polite">{texto ? <Text style={s.aviso}>{texto}</Text> : null}</View>
  );
}

export function Dado({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <View style={s.dado} accessible>
      <Text style={s.rotulo}>{rotulo}</Text>
      <Text style={s.valor}>{valor}</Text>
    </View>
  );
}

export const s = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: COR.fundo },
  tela: { flexGrow: 1, gap: 20, paddingHorizontal: 20, paddingVertical: 24 },
  titulo: { fontSize: 28, lineHeight: 34, fontWeight: "700", color: COR.texto },
  subtitulo: { fontSize: 20, lineHeight: 27, fontWeight: "600", color: COR.texto },
  texto: { fontSize: 17, lineHeight: 25, color: COR.texto },
  apoio: { fontSize: 15, lineHeight: 22, color: COR.apoio },
  campo: {
    minHeight: 56,
    borderWidth: 1,
    borderColor: COR.bordaCampo,
    borderRadius: 4,
    backgroundColor: COR.papel,
    paddingHorizontal: 16,
    fontSize: 18,
    color: COR.texto,
  },
  grupo: { gap: 8 },
  rotulo: { fontSize: 15, lineHeight: 20, color: COR.apoio },
  valor: { fontSize: 18, lineHeight: 25, color: COR.texto },
  dado: { gap: 2, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COR.linha },
  botao: {
    minHeight: 56,
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 4,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  botaoSecundario: { borderWidth: 1, borderColor: COR.acao, backgroundColor: COR.papel },
  botaoTexto: { fontSize: 18, fontWeight: "600", textAlign: "center" },
  desligado: { opacity: 0.55 },
  aviso: { fontSize: 17, lineHeight: 25, color: COR.erro },
  opcao: {
    minHeight: 64,
    gap: 2,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COR.bordaCampo,
    borderRadius: 4,
    backgroundColor: COR.papel,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
});
