/** Peças das telas de campo: alvo de toque de 56 px e texto que cresce com o ajuste de fonte do aparelho. */
import type { ComponentRef, ReactNode, Ref } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { COR } from "./tema";

export type Rolagem = ComponentRef<typeof ScrollView>;

export function Tela({ titulo, children, rolagem }: { titulo: string; children: ReactNode; rolagem?: Ref<Rolagem> }) {
  return (
    <ScrollView ref={rolagem} style={s.fundo} contentContainerStyle={s.tela} keyboardShouldPersistTaps="handled">
      <Text style={s.titulo} accessibilityRole="header">
        {titulo}
      </Text>
      {children}
    </ScrollView>
  );
}

export function Botao(p: { texto: string; aoTocar: () => void; secundario?: boolean; esquerda?: boolean; ocupado?: boolean; desligado?: boolean }) {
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
        p.esquerda ? { justifyContent: "flex-start" } : null,
        p.desligado ? s.desligado : null,
      ]}
    >
      {p.ocupado ? <ActivityIndicator color={p.secundario ? COR.acao : COR.papel} /> : null}
      <Text style={[s.botaoTexto, p.esquerda ? { flex: 1, textAlign: "left" } : null, { color: p.secundario ? COR.acao : COR.papel }]}>{p.texto}</Text>
    </Pressable>
  );
}

export function Aviso({ texto }: { texto: string | null }) {
  // A região existe sempre: o leitor de tela só anuncia o que muda dentro dela.
  return (
    <View accessibilityLiveRegion="polite">{texto ? <Text style={s.aviso}>{texto}</Text> : null}</View>
  );
}

/** Campo de texto com o rótulo em cima e o erro embaixo. */
export function Campo(p: {
  rotulo: string;
  valor: string;
  mudou: (v: string) => void;
  erro?: string;
  numero?: boolean;
  /** Número com vírgula. */
  decimal?: boolean;
  /** O teclado mostra também o sinal de menos. */
  sinal?: boolean;
  /** Observação que não impede salvar. */
  nota?: string;
  /** Teclado de telefone: tem os números e o "+" do km. */
  telefone?: boolean;
  maiusculas?: boolean;
  longo?: boolean;
  maximo?: number;
}) {
  return (
    <View style={s.grupo}>
      <Text style={s.rotulo}>{p.rotulo}</Text>
      <TextInput
        accessibilityLabel={p.rotulo}
        style={[s.campo, p.longo ? s.campoLongo : null, p.erro ? { borderColor: COR.erro, borderWidth: 2 } : null]}
        value={p.valor}
        onChangeText={p.mudou}
        keyboardType={p.sinal ? "numeric" : p.decimal ? "decimal-pad" : p.numero ? "number-pad" : p.telefone ? "phone-pad" : "default"}
        autoCapitalize={p.maiusculas ? "characters" : "sentences"}
        autoCorrect={!p.maiusculas}
        multiline={p.longo}
        maxLength={p.maximo ?? (p.numero ? 4 : p.decimal ? 12 : undefined)}
      />
      {p.erro ? <Text style={s.aviso}>{p.erro}</Text> : p.nota ? <Text style={s.apoio}>{p.nota}</Text> : null}
    </View>
  );
}

export interface Opcao {
  valor: string;
  rotulo: string;
}

/** Opções lado a lado. Uma só (padrão) ou várias. O escolhido muda de borda, de fundo e de peso: não depende só da cor. */
export function Escolha(p: {
  rotulo?: string;
  opcoes: Opcao[];
  marcados: string[];
  aoTocar: (valor: string) => void;
  varias?: boolean;
  erro?: string;
}) {
  return (
    <View style={s.grupo}>
      {p.rotulo ? <Text style={s.rotulo}>{p.rotulo}</Text> : null}
      <View style={s.opcoes} accessibilityRole={p.varias ? undefined : "radiogroup"} accessibilityLabel={p.rotulo}>
        {p.opcoes.map((o) => {
          const marcado = p.marcados.includes(o.valor);
          return (
            <Pressable
              key={o.valor}
              accessibilityRole={p.varias ? "checkbox" : "radio"}
              accessibilityState={{ checked: marcado }}
              onPress={() => p.aoTocar(o.valor)}
              style={({ pressed }) => [s.marcavel, marcado ? s.marcado : null, pressed ? { backgroundColor: COR.escolhido } : null]}
            >
              <Text style={[s.valor, marcado ? { fontWeight: "700", color: COR.acao } : null]}>{o.rotulo}</Text>
            </Pressable>
          );
        })}
      </View>
      {p.erro ? <Text style={s.aviso}>{p.erro}</Text> : null}
    </View>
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

/** Resultado do ensaio na hora. A frase diz a situação por extenso: não depende só da cor. */
export function Resultado({ texto, ruim, dados }: { texto: string; ruim: boolean; dados: [string, string][] }) {
  return (
    <View style={[s.cartao, { gap: 4, backgroundColor: COR.papel }, ruim ? { borderWidth: 2, borderColor: COR.erro } : null]} accessibilityLiveRegion="polite">
      <Text style={[s.valor, { fontWeight: "700" }, ruim ? { color: COR.erro } : null]}>{texto.replaceAll(" %", "\u00a0%")}</Text>
      {dados.map(([nome, valor]) => (
        <View key={nome} style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 12 }} accessible>
          <Text style={s.apoio}>{nome}</Text>
          <Text style={[s.apoio, { color: COR.texto }]}>{valor}</Text>
        </View>
      ))}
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
  campoLongo: { minHeight: 104, paddingVertical: 14, textAlignVertical: "top" },
  grupo: { gap: 8 },
  opcoes: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  marcavel: {
    minHeight: 56,
    maxWidth: "100%",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COR.bordaCampo,
    borderRadius: 4,
    backgroundColor: COR.papel,
    // Com a borda de 2 do marcado, a margem perde 1: a opção não muda de tamanho ao tocar.
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  marcado: { borderWidth: 2, borderColor: COR.acao, backgroundColor: COR.escolhido, paddingHorizontal: 15, paddingVertical: 9 },
  cartao: { gap: 20, borderWidth: 1, borderColor: COR.linha, borderRadius: 4, padding: 16, marginHorizontal: -4 },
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
  foto: { width: "100%", aspectRatio: 4 / 3, borderRadius: 4, backgroundColor: COR.linha },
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
