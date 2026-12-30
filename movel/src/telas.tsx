/** Telas da entrada: Entrar, Preparar turno e Início. A lógica fica em `sessao.ts`; aqui só o que se vê. */
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { Falha } from "./api";
import { Aviso, Botao, Dado, s, Tela } from "./pecas";
import type { Estado, Resultado, Sessao } from "./sessao";
import { COR, dataHora } from "./tema";
import { VERSAO } from "./versao";

interface Props {
  sessao: Sessao;
  estado: Estado;
  /** Falha da última ação. Mora no `App`: a tela pode trocar junto com ela. */
  aviso: Falha | null;
  mudou: (r: Resultado) => void;
}

/** Roda uma ação da sessão; enquanto ela corre, a tela fica ocupada e o aviso anterior sai. */
function useAcao({ estado, mudou }: Props) {
  const [ocupado, setOcupado] = useState(false);
  const rodar = async (acao: () => Promise<Resultado | Estado>) => {
    setOcupado(true);
    mudou({ estado, aviso: null });
    try {
      const r = await acao();
      mudou("estado" in r ? r : { estado: r, aviso: null });
    } catch {
      mudou({
        estado,
        aviso: { ok: false, codigo: "server_error", erro: "Não foi possível guardar os dados neste aparelho. Tente de novo." },
      });
    } finally {
      setOcupado(false);
    }
  };
  return { ocupado, rodar };
}

export function Entrar(props: Props) {
  const { sessao, estado, aviso } = props;
  const [email, setEmail] = useState(estado.email);
  const [senha, setSenha] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [espera, setEspera] = useState(aviso?.esperaS ?? 0);
  const campoSenha = useRef<ComponentRef<typeof TextInput>>(null);
  const { ocupado, rodar } = useAcao(props);

  useEffect(() => setEspera(aviso?.esperaS ?? 0), [aviso]);
  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera(espera - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  const pronto = email.trim() !== "" && senha !== "" && espera === 0;
  const enviar = () => {
    if (pronto && !ocupado) void rodar(() => sessao.entrar(email, senha));
  };

  return (
    <Tela titulo="PaviTrack.Studio Campo">
      <Text style={s.texto}>
        {estado.pacote
          ? "Entre de novo para continuar. Os dados do turno seguem guardados neste aparelho."
          : "Entre com o mesmo e-mail e senha do site. É preciso ter internet só nesta hora."}
      </Text>
      <View style={s.grupo}>
        <Text style={s.rotulo}>E-mail</Text>
        <TextInput
          accessibilityLabel="E-mail"
          style={s.campo}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          returnKeyType="next"
          onSubmitEditing={() => campoSenha.current?.focus()}
        />
      </View>
      <View style={s.grupo}>
        <Text style={s.rotulo}>Senha</Text>
        <TextInput
          ref={campoSenha}
          accessibilityLabel="Senha"
          style={s.campo}
          value={senha}
          onChangeText={setSenha}
          secureTextEntry={!mostrar}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          returnKeyType="go"
          onSubmitEditing={enviar}
        />
        <Botao secundario texto={mostrar ? "Esconder a senha" : "Mostrar a senha"} aoTocar={() => setMostrar(!mostrar)} />
      </View>
      <Aviso texto={aviso?.erro ?? null} />
      <Botao
        texto={ocupado ? "Entrando" : espera > 0 ? `Tente de novo em ${espera} s` : "Entrar"}
        aoTocar={enviar}
        ocupado={ocupado}
        desligado={!pronto}
      />
      <Text style={s.apoio}>Esqueceu a senha? Peça uma nova no site, na tela de entrada. Versão {VERSAO}.</Text>
    </Tela>
  );
}

export function PrepararTurno(props: Props) {
  const { sessao, estado, aviso } = props;
  const { ocupado, rodar } = useAcao(props);
  const concessoes = estado.pacote?.concessoes ?? [];
  const nenhuma = estado.pacote && !concessoes.some((c) => c.podeGravar);

  return (
    <Tela titulo="Preparar turno">
      <Aviso texto={aviso?.erro ?? null} />
      {!estado.pacote ? (
        <Text style={s.texto}>Baixe os dados do turno antes de ir para onde não há sinal.</Text>
      ) : nenhuma ? (
        <Text style={s.texto}>
          Seu usuário não grava em nenhuma concessão. Peça o acesso ao administrador e toque em Baixar de novo.
        </Text>
      ) : (
        <View style={s.grupo}>
          <Text style={s.texto}>Em qual concessão você trabalha neste turno?</Text>
          {concessoes.map((c) => (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              accessibilityState={{ disabled: !c.podeGravar }}
              disabled={!c.podeGravar || ocupado}
              onPress={() => void rodar(() => sessao.escolher(c.id))}
              style={({ pressed }) => [s.opcao, pressed ? { backgroundColor: COR.escolhido } : null]}
            >
              <Text style={[s.valor, c.podeGravar ? null : { color: COR.apoio }]}>{c.nome}</Text>
              <Text style={s.rotulo}>{c.podeGravar ? c.rodovias.join(", ") || "Sem rodovia no cadastro" : "Só consulta, pelo site"}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <Botao
        texto={ocupado ? "Baixando" : estado.pacote ? "Baixar de novo" : "Baixar dados do turno"}
        secundario={!!estado.pacote}
        ocupado={ocupado}
        aoTocar={() => void rodar(sessao.atualizar)}
      />
      <Botao secundario texto="Sair" desligado={ocupado} aoTocar={() => void rodar(sessao.sair)} />
    </Tela>
  );
}

export function Inicio(props: Props) {
  const { sessao, estado, aviso } = props;
  const { ocupado, rodar } = useAcao(props);
  const pacote = estado.pacote!;
  const concessao = pacote.concessoes.find((c) => c.id === estado.concessaoId)!;

  return (
    <Tela titulo={concessao.nome}>
      <View>
        <Dado rotulo="Rodovias" valor={concessao.rodovias.join(", ") || "Sem rodovia no cadastro"} />
        <Dado rotulo="Usuário" valor={pacote.usuario.nome} />
        <Dado rotulo="Cliente" valor={pacote.cliente.nome} />
        <Dado rotulo="Dados baixados em" valor={estado.baixadoEm ? dataHora(estado.baixadoEm) : "Sem data"} />
      </View>
      <Text style={s.texto}>Estes dados abrem sem sinal. O registro de janela e de testemunho entra na próxima versão.</Text>
      <Aviso texto={aviso?.erro ?? null} />
      <Botao texto={ocupado ? "Baixando" : "Atualizar dados"} ocupado={ocupado} aoTocar={() => void rodar(sessao.atualizar)} />
      {pacote.concessoes.filter((c) => c.podeGravar).length > 1 ? (
        <Botao secundario texto="Trocar concessão" desligado={ocupado} aoTocar={() => void rodar(() => sessao.escolher(null))} />
      ) : null}
      <Botao secundario texto="Sair" desligado={ocupado} aoTocar={() => void rodar(sessao.sair)} />
      <Text style={s.apoio}>Versão {VERSAO}.</Text>
    </Tela>
  );
}
