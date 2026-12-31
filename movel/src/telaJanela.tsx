/** Registro da janela de pavimento numa página só. As regras ficam em `janela.ts`; aqui, o que se vê e quando se grava. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, BackHandler, PermissionsAndroid, Text, View } from "react-native";
import {
  DEFEITOS_SUPERFICIE,
  ESTADO_OUTRO,
  ESTADO_SEM_ALTERACAO,
  ESTADOS_VISUAIS,
  estadosDaCamada,
  FUNCAO_PAVIMENTO_ROTULO,
  MATERIAIS_PAVIMENTO,
  MATERIAL_OUTRO,
  nomeDoDefeito,
  SEM_DEFEITO,
  type GrupoDefeito,
} from "@/lib/domain/sondagem/janela_pavimento";
import { FAIXA_ROTULO, SENTIDO_ROTULO } from "@/lib/domain/testemunho/reserva";
import { SEGMENTO_TIPO_PISTA_LABEL } from "@/lib/segmento/schema";
import { TRECHO_PISTA_LABEL } from "@/lib/trecho/status";
import type { Envio } from "./api";
import { Corte, nomeDaCamada } from "./desenho";
import { linhasDaEstampa, type Marca } from "./foto";
import { Fotos } from "./fotos";
import { alternar, codigoProvisorio, comCamada, novaCamada, paraJanela, subir, type FormCamada, type FormJanela } from "./janela";
import NativeAparelho from "./nativo/NativeAparelho";
import NativeFoto from "./nativo/NativeFoto";
import { Aviso, Botao, Campo, Escolha, s, Tela, type Opcao, type Rolagem } from "./pecas";

const opcoes = (rotulos: Readonly<Record<string, string>>): Opcao[] => Object.entries(rotulos).map(([valor, rotulo]) => ({ valor, rotulo }));
const LADOS: Opcao[] = [
  { valor: "LD", rotulo: "Direito" },
  { valor: "LE", rotulo: "Esquerdo" },
];
const TIPOS_OUTRO: Opcao[] = [
  { valor: "asfaltica", rotulo: "Asfáltica" },
  { valor: "granular", rotulo: "Granular" },
  { valor: "cimentada", rotulo: "Cimentada" },
  { valor: "solo", rotulo: "Solo" },
];
const MATERIAIS: Opcao[] = MATERIAIS_PAVIMENTO.map((m) => ({ valor: m.codigo, rotulo: m.rotulo }));
const GRUPOS: { grupo: GrupoDefeito; titulo: string }[] = [
  { grupo: "fendas", titulo: "Fendas" },
  { grupo: "outros", titulo: "Outros defeitos" },
];
/** Pausa na digitação que grava o rascunho. */
const ESPERA_MS = 400;
const NAO_ESTAMPOU = "Não foi possível preparar as fotos. Confira se há espaço livre no celular e tente salvar de novo.";
const NAO_GUARDOU = "Não foi possível guardar neste celular. Não feche esta tela; tente salvar de novo.";

const grau = (n: number) => n.toFixed(6).replace(".", ",");

interface Props {
  inicial: FormJanela;
  rodovias: string[];
  marca: Marca;
  responsavel: string;
  hora: () => Date;
  /** Por que o sistema recusou o registro, quando ele voltou para correção. */
  motivo: string | null;
  guardar: (form: FormJanela, ops?: Envio[]) => Promise<void>;
  apagar: (id: string) => Promise<void>;
  fechar: () => void;
}

function Posicao({ form, mudar }: { form: FormJanela; mudar: (m: Partial<FormJanela>) => void }) {
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const ler = async () => {
    setLendo(true);
    setErro(null);
    try {
      // As duas juntas: o Android 12 ou mais novo ignora o pedido só da precisa.
      const { ACCESS_FINE_LOCATION: precisa, ACCESS_COARSE_LOCATION: aproximada } = PermissionsAndroid.PERMISSIONS;
      const r = await PermissionsAndroid.requestMultiple([aproximada, precisa]);
      if (r[precisa] !== PermissionsAndroid.RESULTS.GRANTED) {
        setErro("Sem permissão para a localização precisa. Libere nas configurações do celular ou siga sem a posição.");
        return;
      }
      const ponto = await NativeAparelho.posicao();
      if (ponto) mudar({ ponto });
      else setErro("O satélite não respondeu. Fique em lugar aberto e tente de novo.");
    } catch {
      setErro("Ligue a localização do celular e tente de novo.");
    } finally {
      setLendo(false);
    }
  };
  const p = form.ponto;
  return (
    <View style={s.grupo}>
      <Text style={s.rotulo}>Posição</Text>
      <Text style={s.apoio}>
        {p
          ? `Latitude ${grau(p.latitude)}, longitude ${grau(p.longitude)}. Erro de até ${Math.ceil(p.precisaoM)} m.`
          : "Sem a posição, o sistema só aceita um km que exista no cadastro da rodovia."}
      </Text>
      <Aviso texto={erro} />
      <Botao secundario texto={lendo ? "Lendo o satélite" : p ? "Ler a posição de novo" : "Ler a posição"} ocupado={lendo} aoTocar={() => void ler()} />
    </View>
  );
}

function Defeitos({ marcados, mudar, erro }: { marcados: string[]; mudar: (d: string[]) => void; erro?: string }) {
  const [aberta, setAberta] = useState(false);
  const tocar = (codigo: string) => mudar(alternar(marcados, codigo, SEM_DEFEITO));
  const lista = marcados.filter((c) => c !== SEM_DEFEITO);
  return (
    <View style={s.grupo}>
      <Escolha varias opcoes={[{ valor: SEM_DEFEITO, rotulo: "Sem defeito" }]} marcados={marcados} aoTocar={tocar} erro={erro} />
      {!aberta && lista.length > 0 ? <Text style={s.texto}>{lista.map((c) => `${c}: ${nomeDoDefeito(c)}`).join("\n")}</Text> : null}
      <Botao secundario texto={aberta ? "Fechar a lista" : lista.length ? "Mudar os defeitos" : "Marcar defeitos"} aoTocar={() => setAberta(!aberta)} />
      {aberta
        ? GRUPOS.map(({ grupo, titulo }) => (
            <Escolha
              key={grupo}
              varias
              rotulo={titulo}
              opcoes={DEFEITOS_SUPERFICIE.filter((x) => x.grupo === grupo).map((x) => ({ valor: x.codigo, rotulo: `${x.codigo}: ${x.nome}` }))}
              marcados={marcados}
              aoTocar={tocar}
            />
          ))
        : null}
    </View>
  );
}

function Camada(p: {
  camada: FormCamada;
  numero: number;
  aberta: boolean;
  completa: boolean;
  erro: (campo: string) => string | undefined;
  mudar: (m: Partial<FormCamada>) => void;
  abrir: (aberta: boolean) => void;
  subir: (() => void) | null;
  remover: () => void;
}) {
  const c = p.camada;
  if (!p.aberta) {
    return (
      <Botao
        secundario
        esquerda
        texto={`${p.numero}. ${nomeDaCamada(c)}${c.espessuraCm ? `, ${c.espessuraCm}\u00a0cm` : ""}${p.completa ? "" : " (falta preencher)"}`}
        aoTocar={() => p.abrir(true)}
      />
    );
  }
  const estados = [
    ...estadosDaCamada(c.funcao, c.materialCod, c.tipoCamadaOutro).map((e) => ({
      valor: e.codigo,
      rotulo: ESTADOS_VISUAIS.includes(e.codigo) ? `${e.rotulo} (visual, a confirmar)` : e.rotulo,
    })),
    { valor: ESTADO_OUTRO, rotulo: "Outro" },
  ];
  return (
    <View style={s.cartao}>
      <Text style={s.subtitulo} accessibilityRole="header">
        Camada {p.numero}
      </Text>
      <Escolha rotulo="Função" opcoes={opcoes(FUNCAO_PAVIMENTO_ROTULO)} marcados={[c.funcao]} aoTocar={(funcao) => p.mudar({ funcao })} erro={p.erro("funcao")} />
      <Escolha rotulo="Material" opcoes={MATERIAIS} marcados={[c.materialCod]} aoTocar={(materialCod) => p.mudar({ materialCod })} erro={p.erro("materialCod")} />
      {c.materialCod === MATERIAL_OUTRO ? (
        <>
          <Campo rotulo="Qual material" valor={c.materialTexto} mudou={(materialTexto) => p.mudar({ materialTexto })} maximo={60} erro={p.erro("materialTexto")} />
          <Escolha
            rotulo="Tipo da camada"
            opcoes={TIPOS_OUTRO}
            marcados={[c.tipoCamadaOutro]}
            aoTocar={(tipoCamadaOutro) => p.mudar({ tipoCamadaOutro })}
            erro={p.erro("tipoCamadaOutro")}
          />
        </>
      ) : null}
      <Campo
        rotulo={c.funcao === "subleito" ? "Espessura vista, em cm (não entra no total)" : "Espessura, em cm"}
        numero
        valor={c.espessuraCm}
        mudou={(espessuraCm) => p.mudar({ espessuraCm })}
        erro={p.erro("espessuraCm")}
      />
      <Escolha
        varias
        rotulo="Estado da camada"
        opcoes={estados}
        marcados={c.estados}
        aoTocar={(e) => p.mudar({ estados: alternar(c.estados, e, ESTADO_SEM_ALTERACAO) })}
        erro={p.erro("estados")}
      />
      {c.estados.includes(ESTADO_OUTRO) ? (
        <Campo rotulo="Descreva o outro estado" valor={c.estadoOutroTexto} mudou={(estadoOutroTexto) => p.mudar({ estadoOutroTexto })} maximo={200} />
      ) : null}
      <Campo rotulo="Descrição (opcional)" longo valor={c.descricao} mudou={(descricao) => p.mudar({ descricao })} maximo={500} />
      <Botao secundario texto="Fechar esta camada" aoTocar={() => p.abrir(false)} />
      {p.subir ? <Botao secundario texto="Subir uma posição" aoTocar={p.subir} /> : null}
      <Botao secundario texto="Remover esta camada" aoTocar={p.remover} />
    </View>
  );
}

export function TelaJanela({ inicial, rodovias, marca, responsavel, hora, motivo, guardar, apagar, fechar }: Props) {
  const [form, setForm] = useState(inicial);
  const [camadaAberta, setCamadaAberta] = useState<string | null>(null);
  const [tentou, setTentou] = useState(false);
  const rolagem = useRef<Rolagem>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // O que está na tela e ainda não foi para o cofre. A gravação lê daqui, para valer também ao sair no meio da pausa.
  const pendente = useRef<FormJanela | null>(null);
  const gravar = useCallback(async () => {
    const f = pendente.current;
    if (!f) return;
    pendente.current = null;
    try {
      await guardar(f);
      setFalha(null);
    } catch (e) {
      pendente.current ??= f;
      setFalha(NAO_GUARDOU);
      throw e;
    }
  }, [guardar]);
  useEffect(() => {
    if (form === inicial) return;
    pendente.current = form;
    const t = setTimeout(() => void gravar().catch(() => undefined), ESPERA_MS);
    return () => clearTimeout(t);
  }, [form, inicial, gravar]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (a) => {
      if (a !== "active") void gravar().catch(() => undefined);
    });
    return () => sub.remove();
  }, [gravar]);

  const voltar = useCallback(() => {
    void gravar().then(fechar, () => undefined);
  }, [gravar, fechar]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      voltar();
      return true;
    });
    return () => sub.remove();
  }, [voltar]);

  const pronta = useMemo(() => paraJanela(form), [form]);
  const erros = pronta.ok ? {} : pronta.erros;
  const erro = (campo: string) => (tentou ? erros[campo] : undefined);
  const mudar = (m: Partial<FormJanela>) => setForm((f) => ({ ...f, ...m }));
  const naCamada = (i: number, m: Partial<FormCamada>) =>
    setForm((f) => ({ ...f, camadas: f.camadas.map((c, k) => (k === i ? comCamada(c, m) : c)) }));

  const salvar = async () => {
    if (!pronta.ok) {
      setTentou(true);
      // A lista do que falta fica no alto da página.
      rolagem.current?.scrollTo({ y: 0, animated: false });
      return;
    }
    setOcupado(true);
    const ops: Envio[] = [pronta.op];
    try {
      for (const f of form.fotos) {
        const uri = await NativeFoto.estampar(f.id, linhasDaEstampa(form, f, responsavel), marca.nome, marca.logo, form.ponto);
        ops.push({ kind: "foto", id: f.id, sondagemId: form.id, tipo: "foto", uri });
      }
    } catch {
      setFalha(NAO_ESTAMPOU);
      setOcupado(false);
      return;
    }
    pendente.current = null;
    try {
      await guardar(form, ops);
      fechar();
    } catch {
      pendente.current = form;
      setFalha(NAO_GUARDOU);
      setOcupado(false);
    }
  };
  const confirmarApagar = () =>
    Alert.alert("Apagar esta janela?", "O que foi preenchido some deste celular e não pode ser recuperado.", [
      { text: "Manter", style: "cancel" },
      {
        text: "Apagar",
        style: "destructive",
        onPress: () => {
          pendente.current = null;
          void apagar(form.id).then(fechar, () => setFalha("Não foi possível apagar. Tente de novo."));
        },
      },
    ]);
  const removerCamada = (c: FormCamada) =>
    Alert.alert("Remover esta camada?", nomeDaCamada(c), [
      { text: "Manter", style: "cancel" },
      { text: "Remover", style: "destructive", onPress: () => setForm((f) => ({ ...f, camadas: f.camadas.filter((x) => x.id !== c.id) })) },
    ]);
  const adicionar = () => {
    const c = novaCamada(NativeAparelho.novoId());
    mudar({ camadas: [...form.camadas, c] });
    setCamadaAberta(c.id);
  };

  return (
    <View style={s.fundo}>
      {form.camadas.length > 0 ? <Corte camadas={form.camadas} /> : null}
      <Tela rolagem={rolagem} titulo={`Janela ${codigoProvisorio("janela", form.id)}`}>
        <Text style={s.apoio}>O que você preenche fica guardado neste celular. O registro só é enviado depois de Salvar janela.</Text>
        <Aviso texto={motivo ? `O sistema não aceitou: ${motivo}` : null} />
        <Aviso texto={tentou && !pronta.ok ? `Falta conferir:\n${[...new Set(Object.values(erros))].join("\n")}` : null} />

        <Text style={s.subtitulo} accessibilityRole="header">
          Local
        </Text>
        {rodovias.length > 0 ? (
          <Escolha
            rotulo="Rodovia"
            opcoes={rodovias.map((r) => ({ valor: r, rotulo: r }))}
            marcados={[form.rodovia]}
            aoTocar={(rodovia) => mudar({ rodovia })}
            erro={erro("rodovia")}
          />
        ) : (
          <Campo rotulo="Rodovia" valor={form.rodovia} mudou={(rodovia) => mudar({ rodovia })} maximo={40} erro={erro("rodovia")} />
        )}
        <Campo rotulo="Km, por exemplo 12+300" telefone valor={form.km} mudou={(km) => mudar({ km })} maximo={12} erro={erro("km")} />
        <Posicao form={form} mudar={mudar} />
        <Escolha rotulo="Sentido" opcoes={opcoes(SENTIDO_ROTULO)} marcados={[form.pavSentido]} aoTocar={(pavSentido) => mudar({ pavSentido })} erro={erro("pavSentido")} />
        <Escolha
          rotulo="Faixa (a faixa 1 fica junto ao eixo)"
          opcoes={opcoes(FAIXA_ROTULO)}
          marcados={[form.pavFaixa]}
          aoTocar={(pavFaixa) => mudar({ pavFaixa })}
          erro={erro("pavFaixa")}
        />
        {form.pavFaixa === "acostamento" ? (
          <Escolha rotulo="Lado do acostamento" opcoes={LADOS} marcados={[form.lado]} aoTocar={(lado) => mudar({ lado })} erro={erro("lado")} />
        ) : null}
        <Escolha rotulo="Via" opcoes={opcoes(TRECHO_PISTA_LABEL)} marcados={[form.pavPista]} aoTocar={(pavPista) => mudar({ pavPista })} erro={erro("pavPista")} />
        <Escolha
          rotulo="Pista"
          opcoes={opcoes(SEGMENTO_TIPO_PISTA_LABEL)}
          marcados={[form.pavTipoPista]}
          aoTocar={(pavTipoPista) => mudar({ pavTipoPista })}
          erro={erro("pavTipoPista")}
        />

        <Text style={s.subtitulo} accessibilityRole="header">
          Tamanho da janela
        </Text>
        <Campo rotulo="Comprimento, em cm" numero valor={form.comprimentoCm} mudou={(comprimentoCm) => mudar({ comprimentoCm })} erro={erro("comprimentoCm")} />
        <Campo rotulo="Largura, em cm" numero valor={form.larguraCm} mudou={(larguraCm) => mudar({ larguraCm })} erro={erro("larguraCm")} />

        <Text style={s.subtitulo} accessibilityRole="header">
          Defeitos da superfície
        </Text>
        <Defeitos marcados={form.defeitos} mudar={(defeitos) => mudar({ defeitos })} erro={erro("defeitos")} />

        <Text style={s.subtitulo} accessibilityRole="header">
          Camadas, de cima para baixo
        </Text>
        <Aviso texto={erro("camadas") ?? null} />
        {form.camadas.map((c, i) => (
          <Camada
            key={c.id}
            camada={c}
            numero={i + 1}
            aberta={camadaAberta === c.id}
            completa={!Object.keys(erros).some((k) => k.startsWith(`camadas.${i}.`))}
            erro={(campo) => erro(`camadas.${i}.${campo}`)}
            mudar={(m) => naCamada(i, m)}
            abrir={(a) => setCamadaAberta(a ? c.id : null)}
            subir={i === 0 ? null : () => setForm((f) => ({ ...f, camadas: subir(f.camadas, i) }))}
            remover={() => removerCamada(c)}
          />
        ))}
        <Botao secundario texto="Adicionar camada" aoTocar={adicionar} />

        <Text style={s.subtitulo} accessibilityRole="header">
          Fotos
        </Text>
        <Fotos fotos={form.fotos} linhas={(f) => linhasDaEstampa(form, f, responsavel)} hora={hora} mudar={(fotos) => mudar({ fotos })} />

        <Campo rotulo="Observação (opcional)" longo valor={form.observacao} mudou={(observacao) => mudar({ observacao })} maximo={2000} />

        <Aviso texto={falha} />
        <Botao texto={ocupado ? "Salvando" : "Salvar janela"} ocupado={ocupado} aoTocar={() => void salvar()} />
        <Botao secundario texto="Voltar e terminar depois" desligado={ocupado} aoTocar={voltar} />
        <Botao secundario texto="Apagar esta janela" desligado={ocupado} aoTocar={confirmarApagar} />
      </Tela>
    </View>
  );
}
