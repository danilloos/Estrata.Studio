/** Fotos de um registro: tirar, ver com o texto da estampa e remover. */
import { useState } from "react";
import { Alert, Image, Text, View } from "react-native";
import type { Foto } from "./foto";
import NativeAparelho from "./nativo/NativeAparelho";
import NativeFoto from "./nativo/NativeFoto";
import { Aviso, Botao, s } from "./pecas";

export function Fotos(p: { fotos: Foto[]; linhas: (f: Foto) => string[]; hora: () => Date; mudar: (fotos: Foto[]) => void }) {
  const [abrindo, setAbrindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const tirar = async () => {
    setAbrindo(true);
    setErro(null);
    const id = NativeAparelho.novoId();
    try {
      if (await NativeFoto.fotografar(id)) p.mudar([...p.fotos, { id, tiradaEm: p.hora().toISOString() }]);
    } catch {
      setErro("Não foi possível abrir a câmera deste celular.");
    } finally {
      setAbrindo(false);
    }
  };
  const remover = (f: Foto) =>
    Alert.alert("Remover esta foto?", "Ela some deste celular e não pode ser recuperada.", [
      { text: "Manter", style: "cancel" },
      { text: "Remover", style: "destructive", onPress: () => p.mudar(p.fotos.filter((x) => x.id !== f.id)) },
    ]);

  return (
    <View style={s.grupo}>
      <Text style={s.apoio}>
        {p.fotos.length > 0
          ? "A foto é enviada com a logo e o texto abaixo dela. O texto acompanha o que você corrigir aqui."
          : "Sem foto, o escritório não consegue conferir a janela."}
      </Text>
      {p.fotos.map((f, i) => (
        <View key={f.id} style={s.grupo}>
          <Image source={{ uri: NativeFoto.original(f.id) }} style={s.foto} resizeMode="contain" accessibilityLabel={`Foto ${i + 1}`} />
          <Text style={s.apoio}>{p.linhas(f).join("\n")}</Text>
          <Botao secundario texto={`Remover foto ${i + 1}`} aoTocar={() => remover(f)} />
        </View>
      ))}
      <Aviso texto={erro} />
      <Botao secundario texto={p.fotos.length > 0 ? "Tirar outra foto" : "Tirar foto"} ocupado={abrindo} aoTocar={() => void tirar()} />
    </View>
  );
}
