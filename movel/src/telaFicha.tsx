/** Fichas de ensaio na pista: a escolha da ficha, a página da ficha e a página de cada furo, caminhão ou ponto. As regras ficam em `ficha.ts`. */
import { useCallback, useMemo, useRef, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import type { ObraPacote, Pacote } from "@/lib/campo/acesso";
import type { FichaCampo } from "@/lib/campo/protocolo";
import {
  avisosDaFicha,
  comEnsaioDeCompactacao,
  comTraco,
  LINHA,
  maximoDeLinhas,
  opcoes,
  paraFicha,
  resultadoDaLinha,
  resultadoDoPonto,
  rotulo,
  temperatura,
  TITULO_FICHA,
  type FormFicha,
  type NovaFicha,
} from "./ficha";
import { useFormulario, useVoltar, type PropsFormulario } from "./formulario";
import NativeAparelho from "./nativo/NativeAparelho";
import { Aviso, Botao, Campo, Escolha, Resultado, s, Tela, type Rolagem } from "./pecas";
import { codigoProvisorio, type Erros } from "./registro";
import { COR, diaHoraBrasilia } from "./tema";
import { comBarras } from "./testemunho";

const ENSAIOS: { fe: FichaCampo; nome: string; apoio: string }[] = [
  { fe: "FE04", nome: "Frasco de areia", apoio: "Compactação do solo, até 10 furos" },
  { fe: "FE33", nome: "Densímetro não nuclear", apoio: "Compactação do asfalto, 5 leituras por ponto" },
  { fe: "FE21", nome: "Execução do asfalto", apoio: "Um cartão por caminhão" },
  { fe: "FE38", nome: "Textura", apoio: "Mancha de areia e pêndulo" },
];

export function NovaFichaTela(p: { obras: ObraPacote[]; ultimaObra?: string; abrir: (n: NovaFicha) => void; fechar: () => void }) {
  const [obraId, setObraId] = useState(p.obras.length === 1 ? p.obras[0]!.id : (p.ultimaObra ?? ""));
  const [fe, setFe] = useState<FichaCampo | null>(null);
  useVoltar(p.fechar);
  const obra = p.obras.find((o) => o.id === obraId);
  const ensaios = ENSAIOS.filter((e) => obra?.ensaios.includes(e.fe));
  const pronta = ensaios.some((e) => e.fe === fe);
  return (
    <Tela titulo="Nova ficha de ensaio">
      <Escolha rotulo="Obra" opcoes={p.obras.map((o) => ({ valor: o.id, rotulo: o.nome }))} marcados={[obraId]} aoTocar={setObraId} />
      {obra ? (
        <View style={s.grupo} accessibilityRole="radiogroup" accessibilityLabel="Ensaio">
          <Text style={s.rotulo}>Ensaio</Text>
          {ensaios.map((e) => (
            <Pressable
              key={e.fe}
              accessibilityRole="radio"
              accessibilityState={{ checked: fe === e.fe }}
              onPress={() => setFe(e.fe)}
              style={({ pressed }) => [s.opcao, fe === e.fe ? s.marcado : null, pressed ? { backgroundColor: COR.escolhido } : null]}
            >
              <Text style={[s.valor, fe === e.fe ? { fontWeight: "700", color: COR.acao } : null]}>{e.nome}</Text>
              <Text style={s.rotulo}>{e.apoio}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={s.apoio}>Escolha a obra para ver os ensaios.</Text>
      )}
      <Botao texto="Abrir ficha" desligado={!pronta} aoTocar={() => pronta && p.abrir({ obraId, fe: fe! })} />
      <Botao secundario texto="Voltar" aoTocar={p.fechar} />
    </Tela>
  );
}

type Tipo = Omit<Parameters<typeof Campo>[0], "rotulo" | "valor" | "mudou" | "erro">;
const NUMERO: Tipo = { decimal: true };
const LADOS = ["Esquerdo", "Eixo", "Direito"].map((l) => ({ valor: l, rotulo: l }));
const LEITURAS = "leituras";
/** O que o densímetro pede na página das leituras. */
const NAS_LEITURAS = /^(atributos\.estaca_referencia|valores\.(l\d|leitura_umidade_pct))$/;
const DIGITAR = "digitar";
const SEM_TRACO = "nenhum";

const diaMesAno = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** Página do que falta: a da ficha, a de uma linha ou a das leituras. */
function paginaDe(erros: Erros, f: FormFicha): string | null {
  const paginas = Object.keys(erros).map((k) => {
    if (f.fe === "FE33") return NAS_LEITURAS.test(k) ? LEITURAS : null;
    const i = /^linhas\.(\d+)\./.exec(k)?.[1];
    return i ? f.linhas[Number(i)]!.id : null;
  });
  return paginas.includes(null) ? null : (paginas[0] ?? null);
}

function Linha(p: { titulo: string; situacao: string; ruim: boolean; aoTocar: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={p.aoTocar} style={({ pressed }) => [s.opcao, pressed ? { backgroundColor: COR.escolhido } : null]}>
      <Text style={s.valor}>{p.titulo}</Text>
      <Text style={[s.apoio, p.ruim ? { color: COR.erro } : null]}>{p.situacao}</Text>
    </Pressable>
  );
}

export function TelaFicha(
  props: PropsFormulario<FormFicha> & {
    obra: ObraPacote;
    equipamentos: Pacote["equipamentos"];
    /** Abre outro ponto do densímetro com os mesmos dados. */
    outra: (f: FormFicha) => void;
  },
) {
  const { obra, equipamentos, responsavel, outra, hora } = props;
  const montar = useCallback((x: FormFicha) => paraFicha(x, responsavel), [responsavel]);
  const f = useFormulario(props, montar);
  const { form, mudar } = f;
  const { fe } = form;
  const linha = LINHA[fe];
  /** Página aberta: `null` é a da ficha. */
  const [aberta, setAberta] = useState<string | null>(null);
  const rolagem = useRef<Rolagem>(null);
  const sair = f.voltar;
  useVoltar(useCallback(() => (aberta ? setAberta(null) : sair()), [aberta, sair]));
  const avisos = useMemo(() => avisosDaFicha(form), [form]);

  const salvar = (depois?: () => void) => {
    if (f.salvar(depois)) return;
    setAberta(paginaDe(f.erros, form));
    // A lista do que falta fica no alto da página.
    rolagem.current?.scrollTo({ y: 0, animated: false });
  };
  const doCampo = (chave: string) => ({ erro: f.erro(chave), nota: avisos[chave] });
  const campo = (grupo: "atributos" | "valores", nome: string, tipo?: Tipo) => (
    <Campo
      key={nome}
      rotulo={rotulo(fe, nome)}
      valor={form[grupo][nome] ?? ""}
      mudou={(v) => mudar({ [grupo]: { ...form[grupo], [nome]: v } })}
      {...doCampo(`${grupo}.${nome}`)}
      {...tipo}
    />
  );
  const escolha = (nome: string) => (
    <Escolha
      rotulo={rotulo(fe, nome)}
      opcoes={opcoes(fe, nome).map((o) => ({ valor: o.value, rotulo: o.label }))}
      marcados={[form.atributos[nome] ?? ""]}
      aoTocar={(v) => mudar({ atributos: { ...form.atributos, [nome]: v } })}
      erro={f.erro(`atributos.${nome}`)}
    />
  );
  const adicionar = () => {
    const id = NativeAparelho.novoId();
    mudar({ linhas: [...form.linhas, { id, valores: {} }] });
    setAberta(id);
  };
  const cheia = form.linhas.length >= maximoDeLinhas(fe);

  const traco = obra.tracos.find((t) => t.id === form.projetoDosagemId);
  const escolhaDoTraco = () =>
    obra.tracos.length > 0 ? (
      <Escolha
        rotulo="Traço"
        opcoes={[...obra.tracos.map((t) => ({ valor: t.id, rotulo: t.rotulo })), { valor: SEM_TRACO, rotulo: "Sem traço" }]}
        marcados={[form.projetoDosagemId || SEM_TRACO]}
        aoTocar={(id) => mudar(comTraco(form, id === SEM_TRACO ? "" : id, obra))}
      />
    ) : null;

  const salvarFicha = (
    <>
      <Aviso texto={f.falha} />
      <Botao texto={f.ocupado ? "Guardando" : fe === "FE21" ? "Encerrar turno e salvar ficha" : "Salvar ficha"} ocupado={f.ocupado} aoTocar={() => salvar()} />
    </>
  );

  // ---------------------------------------------------------------- página das leituras do densímetro
  if (aberta === LEITURAS) {
    return (
      <Tela key={LEITURAS} rolagem={rolagem} titulo="Leituras do ponto">
        <Aviso texto={f.falta} />
        {campo("atributos", "estaca_referencia", { maximo: 40 })}
        {["l1", "l2", "l3", "l4", "l5", "leitura_umidade_pct"].map((n) => campo("valores", n, NUMERO))}
        <Resultado {...resultadoDoPonto(form, obra)} />
        {salvarFicha}
        <Botao secundario texto="Novo ponto com os mesmos dados" desligado={f.ocupado} aoTocar={() => salvar(() => outra(form))} />
        <Botao secundario texto="Voltar à ficha" aoTocar={() => setAberta(null)} />
      </Tela>
    );
  }

  // ---------------------------------------------------------------- página de um furo, caminhão ou ponto
  const i = form.linhas.findIndex((l) => l.id === aberta);
  if (i >= 0) {
    const { id, valores } = form.linhas[i]!;
    const gravar = (nome: string, v: string) => mudar({ linhas: form.linhas.map((l) => (l.id === id ? { id, valores: { ...valores, [nome]: v } } : l)) });
    const daLinha = (nome: string, tipo?: Tipo) => (
      <Campo key={nome} rotulo={rotulo(fe, nome)} valor={valores[nome] ?? ""} mudou={(v) => gravar(nome, v)} {...doCampo(`linhas.${i}.${nome}`)} {...tipo} />
    );
    const horario = (nome: string) => (
      <View key={nome} style={s.grupo}>
        <Text style={s.rotulo}>{rotulo(fe, nome)}</Text>
        <Botao
          secundario
          texto={valores[nome] ? `${valores[nome]}. Tocar para refazer` : "Marcar agora"}
          aoTocar={() => gravar(nome, diaHoraBrasilia(hora().toISOString()).slice(-5))}
        />
      </View>
    );
    const grau = (nome: string) => {
      const t = temperatura(form, i, nome, obra);
      return (
        <View key={nome} style={s.grupo}>
          {daLinha(nome, NUMERO)}
          <Text accessibilityLiveRegion="polite" style={t.ruim ? s.aviso : s.apoio}>
            {t.texto}
          </Text>
        </View>
      );
    };
    const remover = () =>
      Alert.alert(`Remover ${linha.um.toLowerCase()} ${i + 1}?`, "O que foi preenchido aqui some deste celular.", [
        { text: "Manter", style: "cancel" },
        {
          text: "Remover",
          style: "destructive",
          onPress: () => {
            mudar({ linhas: form.linhas.filter((l) => l.id !== id) });
            setAberta(null);
          },
        },
      ]);
    const seguinte = form.linhas[i + 1];
    const nome = linha.um.toLowerCase();
    return (
      <Tela key={id} rolagem={rolagem} titulo={`${linha.um} ${i + 1}`}>
        <Aviso texto={f.falta} />
        {fe === "FE04" ? (
          <>
            {daLinha("estaca", { maximo: 40 })}
            {daLinha("profundidade_cm", NUMERO)}
            <Escolha rotulo="Lado" opcoes={LADOS} marcados={[valores.lado ?? ""]} aoTocar={(v) => gravar("lado", v)} />
            {["frasco_antes_g", "frasco_depois_g", "solo_umido_g", "umidade_pct"].map((n) => daLinha(n, NUMERO))}
          </>
        ) : fe === "FE21" ? (
          <>
            {daLinha("caminhao_placa", { maiusculas: true, maximo: 10 })}
            {daLinha("ticket_numero", { maximo: 40 })}
            {daLinha("peso_toneladas", NUMERO)}
            {["hora_chegada", "hora_descarga", "hora_final"].map(horario)}
            {["temp_caminhao", "temp_acabadora", "temp_rolagem_inicial", "temp_rolagem_final", "temp_ambiente", "temp_superficie_pista"].map(grau)}
            {daLinha("estaca_inicio", { maximo: 40 })}
            {daLinha("estaca_final", { maximo: 40 })}
          </>
        ) : (
          <>
            {daLinha("ponto", { maximo: 40 })}
            {daLinha("faixa", { maximo: 40 })}
            <Text style={s.subtitulo} accessibilityRole="header">
              Mancha de areia
            </Text>
            {["d1", "d2", "d3", "d4"].map((n) => daLinha(n, NUMERO))}
            <Text style={s.subtitulo} accessibilityRole="header">
              Pêndulo
            </Text>
            {["p1", "p2", "p3", "p4", "p5"].map((n) => daLinha(n, NUMERO))}
          </>
        )}
        <Resultado {...resultadoDaLinha(form, i, obra)} />
        {fe === "FE21" ? null : (
          <Botao texto={`Próximo ${nome}`} desligado={!seguinte && cheia} aoTocar={() => (seguinte ? setAberta(seguinte.id) : adicionar())} />
        )}
        <Botao secundario texto={fe === "FE21" ? "Voltar aos caminhões" : "Voltar à ficha"} aoTocar={() => setAberta(null)} />
        <Botao secundario texto={`Remover este ${nome}`} aoTocar={remover} />
      </Tela>
    );
  }

  // ---------------------------------------------------------------- página da ficha
  const compactacao = obra.fe02.filter((o) => o.densSecaMax !== null && o.umidadeOtima !== null);
  const equipamento = equipamentos.find((e) => e.id === form.equipamentoId);
  const vencida = equipamento?.validade && equipamento.validade.slice(0, 10) < hora().toISOString().slice(0, 10);
  const titulo = (n: number) => {
    const v = form.linhas[n]!.valores;
    if (fe === "FE21") return `${n + 1}. ${v.caminhao_placa?.trim() ? `Placa ${v.caminhao_placa}` : "Sem placa"}`;
    if (fe === "FE04") return `Furo ${n + 1}${v.estaca?.trim() ? `, estaca ${v.estaca}` : ""}`;
    return `Ponto ${n + 1}${v.ponto?.trim() ? `, ${v.ponto}` : ""}`;
  };
  const situacao = (n: number) => {
    const r = resultadoDaLinha(form, n, obra);
    const gc = r.dados.find(([nome]) => nome === "Grau de compactação")?.[1];
    return { ruim: r.ruim, situacao: r.texto === "Aprovado" && gc ? `Aprovado, compactação de ${gc}` : r.texto };
  };

  return (
    <Tela key="ficha" rolagem={rolagem} titulo={`${TITULO_FICHA[fe]} ${codigoProvisorio("ficha", form.id)}`}>
      <Text style={s.apoio}>{obra.nome}. O que você preenche fica guardado neste celular. A ficha só é enviada depois de Salvar ficha.</Text>
      <Aviso texto={props.motivo ? `O sistema não aceitou: ${props.motivo}` : null} />
      <Aviso texto={f.falta} />

      {fe === "FE04" ? (
        <>
          {escolha("camada")}
          {compactacao.length > 0 ? (
            <Escolha
              rotulo="Ensaio de compactação de referência"
              opcoes={[...compactacao.map((o) => ({ valor: o.id, rotulo: o.codigo })), { valor: DIGITAR, rotulo: "Digitar os valores" }]}
              marcados={[form.atributos.fe02_ref_id || DIGITAR]}
              aoTocar={(id) => mudar(comEnsaioDeCompactacao(form, id === DIGITAR ? "" : id, obra))}
            />
          ) : null}
          {form.atributos.fe02_ref_id ? (
            <Text style={s.texto}>
              Densidade máxima {form.atributos.dens_seca_max_ref} g/cm³. Umidade ótima {`${form.atributos.umidade_otima_ref}\u00a0%`}.
            </Text>
          ) : (
            [campo("atributos", "dens_seca_max_ref", NUMERO), campo("atributos", "umidade_otima_ref", NUMERO)]
          )}
          {campo("atributos", "dens_areia_g_cm3", NUMERO)}
          {campo("atributos", "massa_areia_funil_g", NUMERO)}
        </>
      ) : null}

      {fe === "FE33" ? (
        <>
          {escolhaDoTraco()}
          {escolha("tipo_mistura")}
          {equipamentos.length > 0 ? (
            <Escolha
              rotulo="Densímetro"
              opcoes={equipamentos.map((e) => ({ valor: e.id, rotulo: `${e.codigo}, ${e.descricao}` }))}
              marcados={[form.equipamentoId]}
              aoTocar={(id) => mudar({ equipamentoId: id, atributos: { ...form.atributos, equipamento_id: equipamentos.find((e) => e.id === id)!.codigo } })}
              erro={f.erro("equipamentoId")}
            />
          ) : (
            <Aviso texto="Nenhum equipamento no cadastro. Cadastre o densímetro no site e toque em Atualizar dados." />
          )}
          {equipamento ? (
            <Text style={vencida ? s.aviso : s.apoio}>
              {equipamento.validade ? `Calibração ${vencida ? "vencida desde" : "válida até"} ${diaMesAno(equipamento.validade)}.` : "O celular não recebeu a validade da calibração. Confira no equipamento."}
            </Text>
          ) : null}
          {campo("valores", "gmb_projeto", NUMERO)}
          {campo("valores", "densidade_maxima_teorica_gmm", NUMERO)}
          {traco?.gmm != null ? <Text style={s.apoio}>O traço traz a densidade máxima do ensaio Rice validado.</Text> : null}
          <Text style={s.subtitulo} accessibilityRole="header">
            Calibração do traço
          </Text>
          <Campo
            rotulo={rotulo(fe, "calibracao_data")}
            numero
            maximo={10}
            valor={form.atributos.calibracao_data ?? ""}
            mudou={(v) => mudar({ atributos: { ...form.atributos, calibracao_data: comBarras(v) } })}
            erro={f.erro("atributos.calibracao_data")}
          />
          {campo("valores", "offset_calibracao_gcm3", { decimal: true, sinal: true })}
          {campo("valores", "desvio_padrao_calibracao_gcm3", NUMERO)}
          <Text style={s.subtitulo} accessibilityRole="header">
            Bloco padrão do fabricante
          </Text>
          {campo("valores", "massa_calibracao", NUMERO)}
          {campo("valores", "leitura_calibracao_diaria", NUMERO)}
          <Botao texto="Ir para as leituras" aoTocar={() => setAberta(LEITURAS)} />
        </>
      ) : null}

      {fe === "FE21" ? (
        <>
          {escolhaDoTraco()}
          {props.rodovias.length > 0 ? (
            <Escolha
              rotulo="Rodovia"
              opcoes={props.rodovias.map((r) => ({ valor: r, rotulo: r }))}
              marcados={[form.atributos.rodovia ?? ""]}
              aoTocar={(rodovia) => mudar({ atributos: { ...form.atributos, rodovia } })}
              erro={f.erro("atributos.rodovia")}
            />
          ) : (
            campo("atributos", "rodovia", { maximo: 40 })
          )}
          {campo("atributos", "pista", { maximo: 60 })}
          {campo("atributos", "camada", { maximo: 60 })}
          {campo("atributos", "espessura_camada_cm", NUMERO)}
          {traco?.temperaturaAlvo != null ? (
            <Text style={s.texto}>
              Temperatura de projeto {`${form.atributos.temp_projeto_c}\u00a0°C`}
              {obra.limites.FE21?.lim_temp_mistura_tol_c ? `, tolerância de ${String(obra.limites.FE21.lim_temp_mistura_tol_c).replace(".", ",")}\u00a0°C` : ""}.
            </Text>
          ) : (
            campo("atributos", "temp_projeto_c", NUMERO)
          )}
        </>
      ) : null}

      {fe === "FE38" ? campo("atributos", "volume_areia_mm3", NUMERO) : null}

      {fe === "FE33" ? null : (
        <>
          <Text style={s.subtitulo} accessibilityRole="header">
            {linha.varios}
          </Text>
          <Aviso texto={f.erro("linhas") ?? null} />
          <View style={s.grupo}>
            {form.linhas.map((l, n) => (
              <Linha key={l.id} titulo={titulo(n)} {...situacao(n)} aoTocar={() => setAberta(l.id)} />
            ))}
          </View>
          {cheia ? (
            <Text style={s.apoio}>
              Esta ficha chegou ao limite de {form.linhas.length} {linha.varios.toLowerCase()}. Salve e abra outra.
            </Text>
          ) : (
            <Botao secundario texto={fe === "FE21" ? "Chegou um caminhão" : `Adicionar ${linha.um.toLowerCase()}`} aoTocar={adicionar} />
          )}
          {salvarFicha}
        </>
      )}
      <Botao secundario texto="Voltar e terminar depois" desligado={f.ocupado} aoTocar={f.voltar} />
      <Botao secundario texto="Apagar esta ficha" desligado={f.ocupado} aoTocar={() => f.confirmarApagar("Apagar esta ficha?")} />
    </Tela>
  );
}
