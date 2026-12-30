import { useEffect, useMemo, useState } from "react";
import { StatusBar, View } from "react-native";
import { criarApi } from "./src/api";
import { ENDERECO } from "./src/instalacao";
import NativeCofre from "./src/nativo/NativeCofre";
import { s } from "./src/pecas";
import { criarSessao, telaDe, type Resultado } from "./src/sessao";
import { Entrar, Inicio, PrepararTurno } from "./src/telas";

const CHAVE = "sessao";
const TELAS = { entrar: Entrar, preparar: PrepararTurno, inicio: Inicio };

export default function App() {
  const sessao = useMemo(
    () =>
      criarSessao(
        {
          ler: () => NativeCofre.ler(CHAVE),
          gravar: (valor) => NativeCofre.gravar(CHAVE, valor),
          apagar: () => NativeCofre.apagar(CHAVE),
        },
        criarApi(ENDERECO),
      ),
    [],
  );
  // `null`: lendo o cofre, por uma fração de segundo; só o fundo aparece.
  const [r, setR] = useState<Resultado | null>(null);
  useEffect(() => void sessao.abrir().then((estado) => setR({ estado, aviso: null })), [sessao]);

  const Tela = r && TELAS[telaDe(r.estado)];
  return (
    <View style={s.fundo}>
      <StatusBar barStyle="dark-content" />
      {Tela ? <Tela sessao={sessao} estado={r.estado} aviso={r.aviso} mudou={setR} /> : null}
    </View>
  );
}
