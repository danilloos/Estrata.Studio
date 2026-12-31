import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, StatusBar, View } from "react-native";
import { criarApi, type Envio } from "./src/api";
import { TelaBloqueio, useBloqueio } from "./src/bloqueio";
import { enviarPendentes, esperando } from "./src/envio";
import { criarFila, type Registro } from "./src/fila";
import { marcaDaEstampa, type FormRegistro } from "./src/foto";
import { ENDERECO } from "./src/instalacao";
import { novaJanela } from "./src/janela";
import NativeAparelho from "./src/nativo/NativeAparelho";
import NativeCofre from "./src/nativo/NativeCofre";
import NativeFoto from "./src/nativo/NativeFoto";
import { s } from "./src/pecas";
import type { TipoRegistro } from "./src/registro";
import { criarSessao, horaDoServidor, semContato, telaDe, venceu, type Cofre, type Resultado } from "./src/sessao";
import { TelaJanela } from "./src/telaJanela";
import { Entrar, Inicio, PrepararTurno } from "./src/telas";
import { TelaTestemunho } from "./src/telaTestemunho";
import { novoTestemunho } from "./src/testemunho";

const cofre = (chave: string): Cofre => ({
  ler: () => NativeCofre.ler(chave),
  gravar: (valor) => NativeCofre.gravar(chave, valor),
  apagar: () => NativeCofre.apagar(chave),
});
/** Com o aplicativo aberto, confere a cada minuto se há o que enviar ou se o servidor ficou tempo demais sem responder. */
const INTERVALO_MS = 60_000;
const TELAS = { entrar: Entrar, preparar: PrepararTurno, inicio: Inicio };

const REGISTROS_ILEGIVEIS = {
  ok: false,
  codigo: "server_error",
  erro: "Não foi possível ler os registros guardados neste celular. Eles não foram apagados. Feche e abra o aplicativo; se continuar, avise o escritório antes de registrar.",
} as const;

const JA_ENVIANDO = {
  ok: false,
  codigo: "server_error",
  erro: "Este registro começou a ser enviado e não pode mais ser corrigido neste celular.",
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

  const [aberto, setAberto] = useState<{ form: FormRegistro; motivo: string | null } | null>(null);
  const { id: usuarioId, nome: usuarioNome } = r?.estado.pacote?.usuario ?? { id: "", nome: "" };
  const guardar = useCallback((form: FormRegistro, ops?: Envio[]) => fila.guardar(usuarioId, form, ops, usuarioNome), [fila, usuarioId, usuarioNome]);
  const fechar = useCallback(() => setAberto(null), []);
  const abrir = async (registro: Registro | TipoRegistro) => {
    const { estado } = r!;
    if (typeof registro === "string") {
      if (venceu(estado)) return setR(await sessao.atualizar());
      const concessao = estado.pacote!.concessoes.find((c) => c.id === estado.concessaoId)!;
      const novo = registro === "janela" ? novaJanela : novoTestemunho;
      setAberto({ form: novo(NativeAparelho.novoId(), concessao, horaDoServidor(estado)), motivo: null });
      return;
    }
    try {
      // Volta a ser rascunho antes de abrir: assim não sobe pela metade enquanto a pessoa corrige.
      await guardar(registro.form);
      setAberto({ form: registro.form, motivo: registro.recusa });
    } catch {
      setR({ estado, aviso: JA_ENVIANDO });
    }
  };

  const enviar = useCallback(() => enviarPendentes(sessao, fila), [sessao, fila]);
  // Com formulário aberto, nada disto roda: quem passou das 12 horas termina o registro antes de entrar de novo.
  useEffect(() => {
    if (!r?.estado.token || aberto) return;
    // Rodada automática: falha de rede é o normal na pista e não vira aviso.
    const rodar = () => {
      if (esperando(fila, r.estado) > 0 || semContato(r.estado, 1)) void enviar().then((n) => setR(n.aviso?.codigo === "rede" ? { ...n, aviso: null } : n));
    };
    if (venceu(r.estado)) rodar();
    const relogio = setInterval(() => AppState.currentState === "active" && rodar(), INTERVALO_MS);
    const volta = AppState.addEventListener("change", (s) => s === "active" && rodar());
    return () => {
      clearInterval(relogio);
      volta.remove();
    };
  }, [r, aberto, enviar, fila]);

  // A cada mudança e sem formulário aberto: some a original do que já chegou ao servidor e a sobra do que foi apagado.
  useEffect(() => {
    const emUso = aberto ? null : fila.fotosEmUso();
    if (emUso) void NativeFoto.limpar(emUso);
  }, [r, aberto, fila]);

  // Baixada ao preparar o turno; sem ela, a estampa leva o nome da concessão.
  const pacote = r?.estado.pacote;
  const concessao = pacote?.concessoes.find((c) => c.id === (aberto?.form.projetoId ?? r!.estado.concessaoId));
  const marca = concessao && marcaDaEstampa(concessao, pacote!.cliente.logoUrl, ENDERECO);
  const logo = marca?.logo;
  const baixadoEm = r?.estado.baixadoEm;
  useEffect(() => {
    if (logo) void NativeFoto.guardarLogo(logo).catch(() => undefined);
  }, [logo, baixadoEm]);

  const formulario = aberto && marca && {
    motivo: aberto.motivo,
    rodovias: concessao.rodovias,
    marca,
    responsavel: pacote!.usuario.nome,
    hora: () => horaDoServidor(r!.estado),
    guardar,
    apagar: fila.apagar,
    fechar,
  };
  const Tela = r && TELAS[telaDe(r.estado)];
  const { seguro, barrado, liberar } = useBloqueio(r && (!!r.estado.pacote || fila.naoEnviados().length > 0));
  return (
    <View style={s.fundo}>
      <StatusBar barStyle="dark-content" />
      {/* Escondido, e não desmontado: o formulário volta no mesmo ponto. */}
      <View style={barrado ? { display: "none" } : s.fundo}>
        {formulario ? (
          aberto.form.tipo === "janela" ? (
            <TelaJanela key={aberto.form.id} inicial={aberto.form} {...formulario} />
          ) : (
            <TelaTestemunho key={aberto.form.id} inicial={aberto.form} {...formulario} concessionaria={pacote!.cliente.nome} />
          )
        ) : Tela ? (
          <Tela sessao={sessao} fila={fila} enviar={enviar} abrir={(x) => void abrir(x)} estado={r.estado} aviso={r.aviso} mudou={setR} />
        ) : null}
      </View>
      {r && barrado ? <TelaBloqueio seguro={seguro} liberar={liberar} /> : null}
    </View>
  );
}
