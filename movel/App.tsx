import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, StatusBar, View } from "react-native";
import { criarApi } from "./src/api";
import { enviarPendentes, esperando } from "./src/envio";
import { criarFila } from "./src/fila";
import { ENDERECO } from "./src/instalacao";
import NativeCofre from "./src/nativo/NativeCofre";
import { s } from "./src/pecas";
import { criarSessao, telaDe, type Cofre, type Resultado } from "./src/sessao";
import { Entrar, Inicio, PrepararTurno } from "./src/telas";

const cofre = (chave: string): Cofre => ({
  ler: () => NativeCofre.ler(chave),
  gravar: (valor) => NativeCofre.gravar(chave, valor),
  apagar: () => NativeCofre.apagar(chave),
});
/** Com registro esperando e o aplicativo aberto, tenta de novo a cada minuto. */
const INTERVALO_MS = 60_000;
const TELAS = { entrar: Entrar, preparar: PrepararTurno, inicio: Inicio };

const REGISTROS_ILEGIVEIS = {
  ok: false,
  codigo: "server_error",
  erro: "Não foi possível ler os registros guardados neste celular. Eles não foram apagados. Feche e abra o aplicativo; se continuar, avise o escritório antes de registrar.",
} as const;

export default function App() {
  const { sessao, fila } = useMemo(() => {
    const api = criarApi(ENDERECO);
    return { sessao: criarSessao(cofre("sessao"), api), fila: criarFila(cofre("registros"), api) };
  }, []);
  // `null`: lendo o cofre, por uma fração de segundo; só o fundo aparece.
  const [r, setR] = useState<Resultado | null>(null);
  useEffect(() => {
    void (async () => {
      const estado = await sessao.abrir();
      try {
        await fila.abrir();
        setR({ estado, aviso: null });
      } catch {
        setR({ estado, aviso: REGISTROS_ILEGIVEIS });
      }
    })();
  }, [sessao, fila]);

  const enviar = useCallback(() => enviarPendentes(sessao, fila), [sessao, fila]);
  const haEspera = !!r?.estado.token && esperando(fila, r.estado) > 0;
  useEffect(() => {
    if (!haEspera) return;
    // Rodada automática: falha de rede é o normal na pista e não vira aviso.
    const rodar = () => void enviar().then((n) => setR(n.aviso?.codigo === "rede" ? { ...n, aviso: null } : n));
    const relogio = setInterval(() => AppState.currentState === "active" && rodar(), INTERVALO_MS);
    const volta = AppState.addEventListener("change", (s) => s === "active" && rodar());
    return () => {
      clearInterval(relogio);
      volta.remove();
    };
  }, [haEspera, enviar]);

  const Tela = r && TELAS[telaDe(r.estado)];
  return (
    <View style={s.fundo}>
      <StatusBar barStyle="dark-content" />
      {Tela ? <Tela sessao={sessao} fila={fila} enviar={enviar} estado={r.estado} aviso={r.aviso} mudou={setR} /> : null}
    </View>
  );
}
