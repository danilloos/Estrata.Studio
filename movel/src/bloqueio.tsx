/** Bloqueio do próprio celular (digital, rosto ou PIN) na abertura e na volta. A senha do sistema nunca fica no aparelho. */
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, BackHandler, Text } from "react-native";
import NativeAparelho from "./nativo/NativeAparelho";
import { Aviso, Botao, s, Tela } from "./pecas";

/** Ausência que pede o bloqueio de novo. Menos que isso é a câmera, uma ligação ou a janela de permissão. */
const AUSENCIA_MS = 5 * 60_000;

/** `temDados`: há o que proteger. Sem dados, só se confere se o celular tem bloqueio. `null` enquanto o cofre é lido. */
export function useBloqueio(temDados: boolean | null) {
  const [seguro, setSeguro] = useState(() => NativeAparelho.temBloqueio());
  const [trancado, setTrancado] = useState(true);
  const saida = useRef<number | null>(null);
  useEffect(() => {
    if (temDados === null) return;
    // Quem começa sem dados entra com a senha: não há por que pedir as duas coisas em seguida.
    if (!temDados) setTrancado(false);
    const sub = AppState.addEventListener("change", (a) => {
      if (a === "background") saida.current ??= Date.now();
      if (a !== "active") return;
      setSeguro(NativeAparelho.temBloqueio());
      if (saida.current !== null && temDados && Math.abs(Date.now() - saida.current) > AUSENCIA_MS) setTrancado(true);
      saida.current = null;
    });
    return () => sub.remove();
  }, [temDados]);
  const liberar = useCallback(() => {
    // A tela do Android também conta como saída: quem demorou nela não é barrado de novo.
    saida.current = null;
    setTrancado(false);
  }, []);
  return { seguro, barrado: !seguro || (trancado && !!temDados), liberar };
}

export function TelaBloqueio({ seguro, liberar }: { seguro: boolean; liberar: () => void }) {
  const [erro, setErro] = useState<string | null>(null);
  const pedir = useCallback(async () => {
    setErro(null);
    try {
      if (await NativeAparelho.desbloquear()) liberar();
    } catch {
      setErro("Não foi possível abrir o bloqueio do celular. Tente de novo.");
    }
  }, [liberar]);
  useEffect(() => {
    if (seguro) void pedir();
  }, [seguro, pedir]);
  // O formulário por trás continua montado: sem isto, o botão voltar do Android agiria nele.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, []);

  return seguro ? (
    <Tela titulo="PaviTrack.Studio Campo">
      <Text style={s.texto}>Use a digital, o rosto ou o PIN deste celular para continuar. O que você preencheu está guardado.</Text>
      <Aviso texto={erro} />
      <Botao texto="Desbloquear" aoTocar={() => void pedir()} />
    </Tela>
  ) : (
    <Tela titulo="Celular sem bloqueio de tela">
      <Text style={s.texto}>
        O aplicativo guarda registros da obra neste aparelho e só abre em celular com PIN, senha, desenho, digital ou rosto. Configure o bloqueio
        de tela e volte aqui.
      </Text>
      <Aviso texto={erro} />
      <Botao
        texto="Configurar o bloqueio"
        aoTocar={() => {
          setErro(null);
          NativeAparelho.configurarBloqueio().catch(() => setErro("Abra os ajustes do celular e procure por bloqueio de tela."));
        }}
      />
    </Tela>
  );
}
