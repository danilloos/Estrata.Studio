/** Mostra a etiqueta como ela sai no papel, escolhe a impressora entre as pareadas e imprime. Funciona sem sinal. */
import { useCallback, useEffect, useRef, useState } from "react";
import { Image, Linking, PermissionsAndroid, Platform, StyleSheet, Text, View } from "react-native";
import { falhaDaImpressora, lerImpressora, type Impressora } from "./etiqueta";
import { useVoltar } from "./formulario";
import NativeCofre from "./nativo/NativeCofre";
import NativeImpressora, { type EtiquetaImpressa } from "./nativo/NativeImpressora";
import { Aviso, Botao, s, Tela } from "./pecas";
import { COR } from "./tema";

const CHAVE = "impressora";
/** O Android 12 passou a pedir permissão para falar com aparelho pareado. */
const PEDE_PERMISSAO = 31;

export function TelaEtiqueta({ titulo, etiqueta, fechar }: { titulo: string; etiqueta: EtiquetaImpressa; fechar: () => void }) {
  const [imagem, setImagem] = useState<string | null>(null);
  const [impressora, setImpressora] = useState<Impressora | null>(null);
  const [pareadas, setPareadas] = useState<Impressora[] | null>(null);
  const [ocupado, setOcupado] = useState<"" | "buscando" | "imprimindo">("");
  const [falha, setFalha] = useState<string | null>(null);
  const [impressa, setImpressa] = useState(false);
  useVoltar(fechar);

  // A tela pai redesenha durante o preenchimento; a etiqueta só muda de verdade quando o conteúdo muda.
  const conteudo = JSON.stringify(etiqueta);
  const montada = useRef(etiqueta);
  montada.current = etiqueta;
  useEffect(() => {
    NativeImpressora.desenhar(montada.current).then(setImagem, () => setFalha("Não foi possível desenhar a etiqueta. Feche e abra de novo."));
  }, [conteudo]);
  useEffect(() => {
    NativeCofre.ler(CHAVE).then((v) => setImpressora(lerImpressora(v)), () => undefined);
  }, []);

  const rodar = useCallback(async (o_que: "buscando" | "imprimindo", acao: () => Promise<void>) => {
    setOcupado(o_que);
    setFalha(null);
    setImpressa(false);
    try {
      const permissao = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
      if (Number(Platform.Version) >= PEDE_PERMISSAO && (await PermissionsAndroid.request(permissao)) !== PermissionsAndroid.RESULTS.GRANTED) {
        setFalha(falhaDaImpressora({ code: "PERMISSAO" }));
        return;
      }
      await acao();
    } catch (e) {
      setFalha(falhaDaImpressora(e));
    } finally {
      setOcupado("");
    }
  }, []);

  const buscar = () => rodar("buscando", async () => setPareadas(await NativeImpressora.listar()));
  const escolher = (i: Impressora) => {
    setImpressora(i);
    setPareadas(null);
    // Não guardar só obriga a escolher de novo na próxima vez.
    void NativeCofre.gravar(CHAVE, JSON.stringify(i)).catch(() => undefined);
  };
  const imprimir = (i: Impressora) =>
    rodar("imprimindo", async () => {
      await NativeImpressora.imprimir(i.endereco, etiqueta);
      setImpressa(true);
    });

  return (
    <Tela titulo={titulo}>
      <View style={t.papel}>
        {imagem ? <Image source={{ uri: imagem }} style={t.imagem} resizeMode="contain" accessibilityLabel={`Etiqueta ${etiqueta.codigo}`} /> : null}
      </View>
      <Text style={s.apoio}>Tamanho de 60 por 40 mm. Sai deitada no papel de 58 mm.</Text>
      <Aviso texto={falha} />
      <Text accessibilityLiveRegion="polite" style={s.texto}>
        {impressa ? "Etiqueta enviada. Confira se saiu inteira e se o QR está nítido." : impressora ? `Impressora: ${impressora.nome}` : "Escolha a impressora. Ela precisa estar ligada e pareada com este celular."}
      </Text>

      {pareadas ? (
        <View style={s.grupo}>
          <Text style={s.subtitulo} accessibilityRole="header">
            Aparelhos pareados
          </Text>
          {pareadas.length === 0 ? <Text style={s.texto}>Nenhum. Abra os ajustes, pareie a impressora e volte aqui.</Text> : null}
          {pareadas.map((i) => (
            <Botao key={i.endereco} secundario esquerda texto={i.nome} aoTocar={() => escolher(i)} />
          ))}
          <Botao
            secundario
            texto="Abrir os ajustes de Bluetooth"
            aoTocar={() => void Linking.sendIntent("android.settings.BLUETOOTH_SETTINGS").catch(() => setFalha("Abra os ajustes do celular e procure por Bluetooth."))}
          />
        </View>
      ) : null}

      {impressora && !pareadas ? (
        <Botao
          texto={ocupado === "imprimindo" ? "Imprimindo" : impressa ? "Imprimir outra via" : "Imprimir"}
          ocupado={ocupado === "imprimindo"}
          desligado={ocupado !== "" || !imagem}
          aoTocar={() => void imprimir(impressora)}
        />
      ) : null}
      <Botao
        secundario={!!impressora || !!pareadas}
        texto={ocupado === "buscando" ? "Procurando" : pareadas ? "Procurar de novo" : impressora ? "Trocar a impressora" : "Escolher a impressora"}
        ocupado={ocupado === "buscando"}
        desligado={ocupado !== ""}
        aoTocar={() => void buscar()}
      />
      <Botao secundario texto="Voltar" desligado={ocupado === "imprimindo"} aoTocar={fechar} />
    </Tela>
  );
}

const t = StyleSheet.create({
  papel: { width: "100%", aspectRatio: 1.5, borderWidth: 1, borderColor: COR.linha, backgroundColor: COR.papel },
  imagem: { width: "100%", height: "100%" },
});
