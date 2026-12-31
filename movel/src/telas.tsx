/** Telas da entrada: Entrar, Preparar turno e Início. A lógica fica em `sessao.ts`; aqui só o que se vê. */
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { Falha } from "./api";
import { esperando } from "./envio";
import { etiquetaDeTeste, etiquetaDoTestemunho } from "./etiqueta";
import { exportar } from "./exportar";
import { resumoDaFicha, type NovaFicha } from "./ficha";
import { frase, podeEditar, situacaoDe, type Fila, type Registro } from "./fila";
import { Aviso, Botao, Dado, s, Tela } from "./pecas";
import { codigoEmCampo, nomeDoRegistro } from "./foto";
import type { TipoRegistro } from "./registro";
import type { EtiquetaImpressa } from "./nativo/NativeImpressora";
import { obrasDoTurno, type Estado, type Resultado, type Sessao } from "./sessao";
import { TelaEtiqueta } from "./telaEtiqueta";
import { NovaFichaTela } from "./telaFicha";
import { COR, dataHora } from "./tema";
import { VERSAO } from "./versao";

interface Props {
  sessao: Sessao;
  fila: Fila;
  enviar: () => Promise<Resultado>;
  estado: Estado;
  /** Abre o formulário: um registro da lista, ou um novo. */
  abrir: (r: Registro | Exclude<TipoRegistro, "ficha"> | NovaFicha) => void;
  /** Obra da última ficha feita neste celular. */
  ultimaObra?: string;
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

/** Saída para quem perdeu o acesso: o que falta enviar vira um arquivo. Não apaga nem envia nada. */
function Arquivo({ fila, estado }: Props) {
  const [ocupado, setOcupado] = useState(false);
  const [fim, setFim] = useState<{ erro: boolean; texto: string } | null>(null);
  const registros = fila.naoEnviados();
  if (registros.length === 0) return null;
  const gerar = async () => {
    setOcupado(true);
    setFim(null);
    try {
      const fora = await exportar(registros, estado);
      if (fora !== null)
        setFim({
          erro: fora > 0,
          texto: `Arquivo salvo. Entregue ao escritório. Os registros continuam neste celular.${fora ? ` Fotos que não puderam entrar: ${fora}.` : ""}`,
        });
    } catch {
      setFim({ erro: true, texto: "Não foi possível salvar o arquivo. Confira se há espaço livre e tente de novo." });
    } finally {
      setOcupado(false);
    }
  };
  return (
    <View style={s.grupo}>
      <Botao secundario texto={ocupado ? "Gerando o arquivo" : "Salvar em arquivo o que falta enviar"} ocupado={ocupado} aoTocar={() => void gerar()} />
      <Text accessibilityLiveRegion="polite" style={fim?.erro ? s.aviso : s.apoio}>
        {fim?.texto ?? "Use só se este usuário perdeu o acesso ao sistema."}
      </Text>
    </View>
  );
}

export function Entrar(props: Props) {
  const { sessao, fila, estado, aviso } = props;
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
      <Registros abrir={props.abrir} registros={fila.lista(estado.pacote?.usuario.id ?? "").filter((r) => situacaoDe(r) !== "enviado")} ocupado={ocupado} />
      <Arquivo {...props} />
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
      <Arquivo {...props} />
      <Botao secundario texto="Sair" desligado={ocupado} aoTocar={() => void rodar(sessao.sair)} />
    </Tela>
  );
}

function Registros(p: { registros: Registro[]; ocupado: boolean; reenviar?: (id: string) => void; abrir: (r: Registro) => void; etiqueta?: (r: Registro) => void }) {
  const { registros, ocupado, reenviar, etiqueta } = p;
  if (registros.length === 0) return null;
  return (
    <View>
      <Text style={s.subtitulo} accessibilityRole="header">
        Registros
      </Text>
      {[...registros].reverse().map((r) => {
        const emCampo = codigoEmCampo(r.form);
        return (
          <View key={r.id} style={s.dado}>
            <Text style={s.valor}>
              {nomeDoRegistro(r.form)} {r.codigo ?? emCampo}
            </Text>
            {r.codigo && r.codigo !== emCampo ? <Text style={s.rotulo}>Em campo: {emCampo}</Text> : null}
            {r.form.tipo === "ficha" ? <Text style={s.rotulo}>{resumoDaFicha(r.form)}</Text> : null}
            <Text style={s.rotulo}>{dataHora(r.criadoEm)}</Text>
            <Text style={[s.apoio, r.recusa ? { color: COR.erro } : null]}>{frase(r)}</Text>
            {r.avisos.map((a) => (
              <Text key={a} style={s.apoio}>
                {a}
              </Text>
            ))}
            <View style={s.grupo}>
              {podeEditar(r) ? (
                <Botao secundario texto={situacaoDe(r) === "rascunho" ? "Continuar" : "Corrigir"} desligado={ocupado} aoTocar={() => p.abrir(r)} />
              ) : null}
              {r.form.tipo === "testemunho" && etiqueta ? <Botao secundario texto="Etiqueta" desligado={ocupado} aoTocar={() => etiqueta(r)} /> : null}
              {r.recusa && reenviar ? <Botao secundario texto="Enviar de novo" desligado={ocupado} aoTocar={() => reenviar(r.id)} /> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function Inicio(props: Props) {
  const { sessao, fila, enviar, abrir, estado, aviso } = props;
  const { ocupado, rodar } = useAcao(props);
  const pacote = estado.pacote!;
  const concessao = pacote.concessoes.find((c) => c.id === estado.concessaoId);
  const obras = obrasDoTurno(estado);
  const espera = esperando(fila, estado);
  const [etiqueta, setEtiqueta] = useState<{ titulo: string; etiqueta: EtiquetaImpressa } | null>(null);
  const fecharEtiqueta = useCallback(() => setEtiqueta(null), []);
  const [novaFicha, setNovaFicha] = useState(false);
  const fecharNova = useCallback(() => setNovaFicha(false), []);
  if (etiqueta) return <TelaEtiqueta {...etiqueta} fechar={fecharEtiqueta} />;
  if (novaFicha) return <NovaFichaTela obras={obras} ultimaObra={props.ultimaObra} abrir={abrir} fechar={fecharNova} />;

  return (
    <Tela titulo={concessao?.nome ?? pacote.cliente.nome}>
      <View>
        {concessao ? <Dado rotulo="Rodovias" valor={concessao.rodovias.join(", ") || "Sem rodovia no cadastro"} /> : null}
        <Dado rotulo="Usuário" valor={pacote.usuario.nome} />
        <Dado rotulo="Cliente" valor={pacote.cliente.nome} />
        <Dado rotulo="Dados baixados em" valor={estado.baixadoEm ? dataHora(estado.baixadoEm) : "Sem data"} />
      </View>
      <Text style={s.texto}>Estes dados abrem sem sinal, e os registros também.</Text>
      <Aviso texto={aviso?.erro ?? null} />
      {obras.length > 0 ? <Botao texto="Nova ficha de ensaio" desligado={ocupado} aoTocar={() => setNovaFicha(true)} /> : null}
      {concessao ? (
        <>
          <Botao texto="Nova janela" desligado={ocupado} aoTocar={() => abrir("janela")} />
          <Botao texto="Novo testemunho" desligado={ocupado} aoTocar={() => abrir("testemunho")} />
        </>
      ) : null}
      <Registros
        abrir={abrir}
        registros={fila.lista(pacote.usuario.id)}
        etiqueta={({ form, codigo }) =>
          form.tipo === "testemunho" && setEtiqueta({ titulo: "Etiqueta da peça", etiqueta: etiquetaDoTestemunho(form, codigo, pacote.cliente.nome) })
        }
        ocupado={ocupado}
        reenviar={(id) => void rodar(() => fila.tentarDeNovo(id).then(enviar))}
      />
      {espera ? (
        <Botao
          secundario
          texto={ocupado ? "Enviando" : espera === 1 ? "Enviar 1 registro" : `Enviar ${espera} registros`}
          ocupado={ocupado}
          aoTocar={() => void rodar(enviar)}
        />
      ) : null}
      <Botao
        secundario
        texto={ocupado && !espera ? "Baixando" : "Atualizar dados"}
        ocupado={ocupado && !espera}
        desligado={ocupado && espera > 0}
        aoTocar={() => void rodar(sessao.atualizar)}
      />
      {pacote.concessoes.filter((c) => c.podeGravar).length > 1 ? (
        <Botao secundario texto="Trocar concessão" desligado={ocupado} aoTocar={() => void rodar(() => sessao.escolher(null))} />
      ) : null}
      <Botao
        secundario
        texto="Impressora de etiquetas"
        desligado={ocupado}
        aoTocar={() => setEtiqueta({ titulo: "Impressora de etiquetas", etiqueta: etiquetaDeTeste(pacote.cliente.nome) })}
      />
      <Arquivo {...props} />
      <Botao secundario texto="Sair" desligado={ocupado} aoTocar={() => void rodar(sessao.sair)} />
      <Text style={s.apoio}>
        {espera ? "Se você sair, os registros que faltam enviar ficam guardados até você entrar de novo neste celular. " : ""}Versão {VERSAO}.
      </Text>
    </Tela>
  );
}
