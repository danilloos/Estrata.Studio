/** O que os formulários da janela e do testemunho têm em comum: gravação do rascunho, salvar, local e camadas. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, BackHandler, PermissionsAndroid, Text, View } from "react-native";
import {
  ESTADO_OUTRO,
  ESTADO_SEM_ALTERACAO,
  ESTADOS_VISUAIS,
  estadosDaCamada,
  FUNCAO_PAVIMENTO_ROTULO,
  MATERIAIS_PAVIMENTO,
  MATERIAL_OUTRO,
} from "@/lib/domain/sondagem/janela_pavimento";
import { FAIXA_ROTULO, SENTIDO_ROTULO } from "@/lib/domain/testemunho/reserva";
import { SEGMENTO_TIPO_PISTA_LABEL } from "@/lib/segmento/schema";
import { TRECHO_PISTA_LABEL } from "@/lib/trecho/status";
import type { Envio } from "./api";
import { fotosDe, linhasDaEstampa, type Foto, type FormRegistro, type Marca } from "./foto";
import NativeAparelho from "./nativo/NativeAparelho";
import NativeFoto from "./nativo/NativeFoto";
import { Aviso, Botao, Campo, Escolha, s, type Opcao } from "./pecas";
import { alternar, comCamada, nomeDaCamada, novaCamada, subir, type Erros, type FormCamada, type FormComum, type Pronto } from "./registro";

/** Pausa na digitação que grava o rascunho. */
const ESPERA_MS = 400;
const NAO_ESTAMPOU = "Não foi possível preparar as fotos. Confira se há espaço livre no celular e tente salvar de novo.";
const NAO_GUARDOU = "Não foi possível guardar neste celular. Não feche esta tela; tente salvar de novo.";

export interface PropsFormulario<F extends FormRegistro> {
  inicial: F;
  rodovias: string[];
  marca: Marca;
  responsavel: string;
  hora: () => Date;
  /** Por que o sistema recusou o registro, quando ele voltou para correção. */
  motivo: string | null;
  guardar: (form: FormRegistro, ops?: Envio[]) => Promise<void>;
  apagar: (id: string) => Promise<void>;
  fechar: () => void;
}

export function useFormulario<F extends FormRegistro>(
  { inicial, marca, responsavel, guardar, apagar, fechar }: PropsFormulario<F>,
  montar: (f: F) => Pronto,
) {
  const [form, setForm] = useState(inicial);
  const [tentou, setTentou] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // O que está na tela e ainda não foi para o cofre. A gravação lê daqui, para valer também ao sair no meio da pausa.
  const pendente = useRef<F | null>(null);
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

  const pronta = useMemo(() => montar(form), [montar, form]);
  const erros: Erros = pronta.ok ? {} : pronta.erros;

  /** Devolve `false` quando falta preencher: a tela leva a pessoa até o que falta. */
  const salvar = (depois: () => void = fechar): boolean => {
    if (!pronta.ok) {
      setTentou(true);
      return false;
    }
    void (async () => {
      setOcupado(true);
      const ops: Envio[] = [pronta.op];
      try {
        const f: FormRegistro = form;
        if (f.tipo !== "ficha") {
          for (const { foto, tipo } of fotosDe(f)) {
            const uri = await NativeFoto.estampar(foto.id, linhasDaEstampa(f, foto, responsavel), marca.nome, marca.logo, f.ponto);
            ops.push({ kind: "foto", id: foto.id, sondagemId: f.id, tipo, uri });
          }
        }
      } catch {
        setFalha(NAO_ESTAMPOU);
        setOcupado(false);
        return;
      }
      if (pronta.conclusao) ops.push(pronta.conclusao);
      pendente.current = null;
      try {
        await guardar(form, ops);
        depois();
      } catch {
        pendente.current = form;
        setFalha(NAO_GUARDOU);
        setOcupado(false);
      }
    })();
    return true;
  };
  const confirmarApagar = (pergunta: string) =>
    Alert.alert(pergunta, "O que foi preenchido some deste celular e não pode ser recuperado.", [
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

  return {
    form,
    mudar: (m: Partial<F>) => setForm((f) => ({ ...f, ...m })),
    mudarCamadas: (fazer: (c: FormCamada[]) => FormCamada[]) => setForm((f) => ("camadas" in f ? { ...f, camadas: fazer(f.camadas) } : f)),
    erros,
    /** A frase só aparece depois da primeira tentativa de salvar. */
    erro: (campo: string) => (tentou ? erros[campo] : undefined),
    falta: tentou && !pronta.ok ? `Falta conferir:\n${[...new Set(Object.values(erros))].join("\n")}` : null,
    falha,
    ocupado,
    salvar,
    voltar,
    confirmarApagar,
    linhas: (foto: Foto) => {
      const f: FormRegistro = form;
      return f.tipo === "ficha" ? [] : linhasDaEstampa(f, foto, responsavel);
    },
  };
}

/** Botão de voltar do Android. */
export function useVoltar(voltar: () => void) {
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      voltar();
      return true;
    });
    return () => sub.remove();
  }, [voltar]);
}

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

const grau = (n: number) => n.toFixed(6).replace(".", ",");

interface PropsLocal {
  form: FormComum;
  mudar: (m: Partial<FormComum>) => void;
  erro: (campo: string) => string | undefined;
}

function Posicao({ form, mudar }: PropsLocal) {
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

export function Local(p: PropsLocal & { rodovias: string[] }) {
  const { form, mudar, erro } = p;
  return (
    <>
      {p.rodovias.length > 0 ? (
        <Escolha
          rotulo="Rodovia"
          opcoes={p.rodovias.map((r) => ({ valor: r, rotulo: r }))}
          marcados={[form.rodovia]}
          aoTocar={(rodovia) => mudar({ rodovia })}
          erro={erro("rodovia")}
        />
      ) : (
        <Campo rotulo="Rodovia" valor={form.rodovia} mudou={(rodovia) => mudar({ rodovia })} maximo={40} erro={erro("rodovia")} />
      )}
      <Campo rotulo="Km, por exemplo 12+300" telefone valor={form.km} mudou={(km) => mudar({ km })} maximo={12} erro={erro("km")} />
      <Posicao form={form} mudar={mudar} erro={erro} />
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
    </>
  );
}

function Camada(p: {
  camada: FormCamada;
  /** "1" na janela, "A" no testemunho. */
  marca: string;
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
        texto={`${p.marca}. ${nomeDaCamada(c)}${c.espessuraCm ? `, ${c.espessuraCm} cm` : ""}${p.completa ? "" : " (falta preencher)"}`}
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
        Camada {p.marca}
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

export function Camadas(p: {
  camadas: FormCamada[];
  marca: (i: number) => string;
  erros: Erros;
  erro: (campo: string) => string | undefined;
  mudar: (fazer: (c: FormCamada[]) => FormCamada[]) => void;
}) {
  const [aberta, setAberta] = useState<string | null>(null);
  const remover = (c: FormCamada) =>
    Alert.alert("Remover esta camada?", nomeDaCamada(c), [
      { text: "Manter", style: "cancel" },
      { text: "Remover", style: "destructive", onPress: () => p.mudar((cs) => cs.filter((x) => x.id !== c.id)) },
    ]);
  const adicionar = () => {
    const c = novaCamada(NativeAparelho.novoId());
    p.mudar((cs) => [...cs, c]);
    setAberta(c.id);
  };
  return (
    <>
      <Aviso texto={p.erro("camadas") ?? null} />
      {p.camadas.map((c, i) => (
        <Camada
          key={c.id}
          camada={c}
          marca={p.marca(i)}
          aberta={aberta === c.id}
          completa={!Object.keys(p.erros).some((k) => k.startsWith(`camadas.${i}.`))}
          erro={(campo) => p.erro(`camadas.${i}.${campo}`)}
          mudar={(m) => p.mudar((cs) => cs.map((x) => (x.id === c.id ? comCamada(x, m) : x)))}
          abrir={(a) => setAberta(a ? c.id : null)}
          subir={i === 0 ? null : () => p.mudar((cs) => subir(cs, i))}
          remover={() => remover(c)}
        />
      ))}
      <Botao secundario texto="Adicionar camada" aoTocar={adicionar} />
    </>
  );
}
