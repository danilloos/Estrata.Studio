/** Registro do testemunho em cinco passos. As regras ficam em `testemunho.ts`; aqui, o que se vê em cada passo. */
import { useCallback, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Corte } from "./desenho";
import { etiquetaDoTestemunho } from "./etiqueta";
import { Camadas, Local, useFormulario, useVoltar, type PropsFormulario } from "./formulario";
import { Fotos } from "./fotos";
import NativeFoto from "./nativo/NativeFoto";
import { Aviso, Botao, Campo, Escolha, s, Tela, type Opcao, type Rolagem } from "./pecas";
import { codigoProvisorio } from "./registro";
import { TelaEtiqueta } from "./telaEtiqueta";
import { COR, diaHoraBrasilia } from "./tema";
import { codigoDaPeca, codigoDoQr, comBarras, letraDaCamada, paraTestemunho, PASSOS, primeiroPassoComErro, type FormTestemunho } from "./testemunho";

const ETIQUETAS: Opcao[] = [
  { valor: "reservada", rotulo: "Etiqueta do escritório" },
  { valor: "mao", rotulo: "Código do celular" },
];
const FUROS: Opcao[] = [
  { valor: "fechado", rotulo: "Já fechei" },
  { valor: "aberto", rotulo: "Ainda está aberto" },
];

/** Hora marcada com um toque, e não digitada. */
function Hora(p: { rotulo: string; marcar: string; valor: string; hora: () => Date; mudar: (iso: string) => void; erro?: string }) {
  return (
    <View style={s.grupo}>
      <Text style={s.rotulo}>{p.rotulo}</Text>
      {p.valor ? <Text style={s.valor}>{diaHoraBrasilia(p.valor)} (Brasília)</Text> : null}
      <Botao secundario texto={p.valor ? "Marcar a hora de novo" : p.marcar} aoTocar={() => p.mudar(p.hora().toISOString())} />
      {p.erro ? <Text style={s.aviso}>{p.erro}</Text> : null}
    </View>
  );
}

/** Lê o código da etiqueta por uma foto. Digitar continua valendo: etiqueta suja ou rasgada não para o registro. */
function Etiqueta(p: { codigo: string; mudar: (codigo: string) => void; erro?: string }) {
  const [lendo, setLendo] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const ler = async () => {
    setLendo(true);
    setFalha(null);
    try {
      const texto = await NativeFoto.lerQr();
      if (texto === null) return;
      const codigo = codigoDoQr(texto);
      if (codigo) p.mudar(codigo);
      else if (texto) setFalha("Este QR não é de uma etiqueta de testemunho do escritório. Leia a etiqueta da peça ou digite o código.");
      else setFalha("Não achei o QR na foto. Tire outra mais de perto, de frente para a etiqueta e em foco, ou digite o código.");
    } catch {
      setFalha("Não foi possível ler a etiqueta com a câmera deste celular. Digite o código.");
    } finally {
      setLendo(false);
    }
  };
  return (
    <View style={s.grupo}>
      <Botao secundario texto={p.codigo ? "Ler o QR de novo" : "Ler o QR da etiqueta"} ocupado={lendo} aoTocar={() => void ler()} />
      <Aviso texto={falha} />
      <Campo rotulo="Código da etiqueta, por exemplo CPA-0001" maiusculas valor={p.codigo} mudou={p.mudar} maximo={40} erro={p.erro} />
    </View>
  );
}

export function TelaTestemunho(props: PropsFormulario<FormTestemunho> & { concessionaria: string }) {
  const { rodovias, hora, motivo } = props;
  const [imprimindo, setImprimindo] = useState(false);
  const fecharEtiqueta = useCallback(() => setImprimindo(false), []);
  const f = useFormulario(props, paraTestemunho);
  const { form, mudar, erro } = f;
  // Volta aonde a pessoa parou. O que o sistema recusou começa do início, com o motivo à vista.
  const [passo, setPasso] = useState(() => (motivo ? 0 : primeiroPassoComErro(f.erros)));
  const rolagem = useRef<Rolagem>(null);
  const { voltar } = f;
  useVoltar(useCallback(() => (passo > 0 ? setPasso(passo - 1) : voltar()), [passo, voltar]));

  const ultimo = passo === PASSOS.length - 1;
  const avancar = () => {
    if (!ultimo) setPasso(passo + 1);
    else if (!f.salvar()) {
      setPasso(primeiroPassoComErro(f.erros));
      // Se o que falta está neste mesmo passo, a página não troca, e a lista fica no alto dela.
      rolagem.current?.scrollTo({ y: 0, animated: false });
    }
  };

  if (imprimindo) {
    return <TelaEtiqueta titulo="Etiqueta da peça" etiqueta={etiquetaDoTestemunho(form, null, props.concessionaria)} fechar={fecharEtiqueta} />;
  }
  return (
    <View style={s.fundo}>
      {passo === 2 && form.camadas.length > 0 ? <Corte camadas={form.camadas} /> : null}
      <Tela key={passo} rolagem={rolagem} titulo={`Testemunho ${codigoDaPeca(form)}`}>
        <View style={s.grupo}>
          <Text style={s.subtitulo} accessibilityRole="header">
            Passo {passo + 1} de {PASSOS.length}: {PASSOS[passo]}
          </Text>
          <View style={t.trilha}>
            {PASSOS.map((nome, i) => (
              <View key={nome} style={[t.trecho, i <= passo ? { backgroundColor: COR.acao } : null]} />
            ))}
          </View>
        </View>
        <Aviso texto={motivo ? `O sistema não aceitou: ${motivo}` : null} />
        <Aviso texto={f.falta} />

        {passo === 0 ? (
          <>
            <Text style={s.apoio}>O que você preenche fica guardado neste celular. O registro só é enviado depois de Salvar testemunho, no último passo.</Text>
            <Local form={form} mudar={mudar} erro={erro} rodovias={rodovias} />
          </>
        ) : null}

        {passo === 1 ? (
          <>
            <Hora
              rotulo="Hora da extração"
              marcar="A peça saiu agora"
              valor={form.extraidoEm}
              hora={hora}
              mudar={(extraidoEm) => mudar({ extraidoEm })}
              erro={erro("extraidoEm")}
            />
            <Escolha
              rotulo="Como a peça foi marcada"
              opcoes={ETIQUETAS}
              marcados={[form.etiqueta]}
              aoTocar={(v) => mudar({ etiqueta: v as FormTestemunho["etiqueta"] })}
              erro={erro("etiqueta")}
            />
            {form.etiqueta === "reservada" ? (
              <Etiqueta codigo={form.codigoReservado} mudar={(codigoReservado) => mudar({ codigoReservado })} erro={erro("codigoReservado")} />
            ) : null}
            {form.etiqueta === "mao" ? (
              <View style={s.grupo}>
                <Text style={s.texto}>Imprima a etiqueta ou escreva este código na peça:</Text>
                <Text style={t.codigo} selectable>
                  {codigoProvisorio("testemunho", form.id)}
                </Text>
                <Botao secundario texto="Imprimir a etiqueta" aoTocar={() => setImprimindo(true)} />
                <Text style={s.apoio}>O código definitivo nasce quando o registro chega ao sistema. O laboratório aceita os dois.</Text>
              </View>
            ) : null}
          </>
        ) : null}

        {passo === 2 ? (
          <>
            <Text style={s.apoio}>De cima para baixo. A letra é a da peça depois de serrada.</Text>
            <Camadas camadas={form.camadas} marca={letraDaCamada} erros={f.erros} erro={erro} mudar={f.mudarCamadas} />
            <Text style={s.subtitulo} accessibilityRole="header">
              Produção da camada (opcional)
            </Text>
            <Campo rotulo="Data de aplicação, por exemplo 12/03/2026" numero valor={form.dataCamada} mudou={(d) => mudar({ dataCamada: comBarras(d) })} maximo={10} erro={erro("dataCamada")} />
            <Campo rotulo="Carga ou nota da usina" valor={form.cargaNotaFiscal} mudou={(cargaNotaFiscal) => mudar({ cargaNotaFiscal })} maximo={200} />
            <Campo rotulo="Traço" valor={form.tracoDosagem} mudou={(tracoDosagem) => mudar({ tracoDosagem })} maximo={200} />
          </>
        ) : null}

        {passo === 3 ? (
          <Fotos
            fotos={form.fotos}
            vazio="Ponha a trena ao lado da peça, ainda na pista. Sem esta foto, o sistema não aceita a extração."
            linhas={f.linhas}
            hora={hora}
            mudar={(fotos) => mudar({ fotos })}
          />
        ) : null}

        {ultimo ? (
          <>
            <Escolha
              rotulo="Situação do furo"
              opcoes={FUROS}
              marcados={[form.furo]}
              aoTocar={(v) => mudar({ furo: v as FormTestemunho["furo"] })}
              erro={erro("furo")}
            />
            {form.furo === "aberto" ? (
              <Text style={s.apoio}>
                Se você vai fechar o furo ainda hoje, toque em Terminar depois e volte aqui. Se salvar agora, o fechamento é registrado no site.
              </Text>
            ) : null}
            {form.furo === "fechado" ? (
              <>
                <Hora
                  rotulo="Hora do fechamento"
                  marcar="O furo foi fechado agora"
                  valor={form.tapadoEm}
                  hora={hora}
                  mudar={(tapadoEm) => mudar({ tapadoEm })}
                  erro={erro("tapadoEm")}
                />
                <Campo
                  rotulo="Material usado para fechar"
                  valor={form.tapamentoMaterial}
                  mudou={(tapamentoMaterial) => mudar({ tapamentoMaterial })}
                  maximo={200}
                  erro={erro("tapamentoMaterial")}
                />
                <Fotos
                  fotos={form.fotosFuro}
                  vazio="Falta a foto do furo fechado. Você pode salvar sem ela."
                  linhas={f.linhas}
                  hora={hora}
                  mudar={(fotosFuro) => mudar({ fotosFuro })}
                />
              </>
            ) : null}
            <Campo rotulo="Observação (opcional)" longo valor={form.observacao} mudou={(observacao) => mudar({ observacao })} maximo={2000} />
          </>
        ) : null}

        <Botao secundario texto="Terminar depois" desligado={f.ocupado} aoTocar={voltar} />
        {passo === 0 ? (
          <Botao secundario texto="Apagar este testemunho" desligado={f.ocupado} aoTocar={() => f.confirmarApagar("Apagar este testemunho?")} />
        ) : null}
      </Tela>
      <View style={t.barra}>
        <View style={t.falha}>
          <Aviso texto={f.falha} />
        </View>
        {passo > 0 ? (
          <View style={t.lado}>
            <Botao secundario texto="Anterior" desligado={f.ocupado} aoTocar={() => setPasso(passo - 1)} />
          </View>
        ) : null}
        <View style={t.principal}>
          <Botao texto={f.ocupado ? "Salvando" : ultimo ? "Salvar testemunho" : "Próximo"} ocupado={f.ocupado} aoTocar={avancar} />
        </View>
      </View>
    </View>
  );
}

const t = StyleSheet.create({
  trilha: { flexDirection: "row", gap: 4 },
  trecho: { flex: 1, height: 6, borderRadius: 2, backgroundColor: COR.linha },
  codigo: { fontSize: 40, lineHeight: 52, fontWeight: "700", color: COR.texto, letterSpacing: 2 },
  barra: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: COR.papel,
    borderTopWidth: 1,
    borderTopColor: COR.linha,
  },
  falha: { width: "100%" },
  lado: { flex: 2 },
  principal: { flex: 3 },
});
