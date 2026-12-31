/** Registro da janela de pavimento numa página só. As regras ficam em `janela.ts`; aqui, o que se vê. */
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { DEFEITOS_SUPERFICIE, nomeDoDefeito, SEM_DEFEITO, type GrupoDefeito } from "@/lib/domain/sondagem/janela_pavimento";
import { Corte } from "./desenho";
import { Camadas, Local, useFormulario, useVoltar, type PropsFormulario } from "./formulario";
import { Fotos } from "./fotos";
import { paraJanela, type FormJanela } from "./janela";
import { Aviso, Botao, Campo, Escolha, s, Tela, type Rolagem } from "./pecas";
import { alternar, codigoProvisorio } from "./registro";

const GRUPOS: { grupo: GrupoDefeito; titulo: string }[] = [
  { grupo: "fendas", titulo: "Fendas" },
  { grupo: "outros", titulo: "Outros defeitos" },
];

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

export function TelaJanela(props: PropsFormulario<FormJanela>) {
  const f = useFormulario(props, paraJanela);
  const { form, mudar, erro } = f;
  const rolagem = useRef<Rolagem>(null);
  useVoltar(f.voltar);
  const salvar = () => {
    // A lista do que falta fica no alto da página.
    if (!f.salvar()) rolagem.current?.scrollTo({ y: 0, animated: false });
  };

  return (
    <View style={s.fundo}>
      {form.camadas.length > 0 ? <Corte camadas={form.camadas} /> : null}
      <Tela rolagem={rolagem} titulo={`Janela ${codigoProvisorio("janela", form.id)}`}>
        <Text style={s.apoio}>O que você preenche fica guardado neste celular. O registro só é enviado depois de Salvar janela.</Text>
        <Aviso texto={props.motivo ? `O sistema não aceitou: ${props.motivo}` : null} />
        <Aviso texto={f.falta} />

        <Text style={s.subtitulo} accessibilityRole="header">
          Local
        </Text>
        <Local form={form} mudar={mudar} erro={erro} rodovias={props.rodovias} />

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
        <Camadas camadas={form.camadas} marca={(i) => String(i + 1)} erros={f.erros} erro={erro} mudar={f.mudarCamadas} />

        <Text style={s.subtitulo} accessibilityRole="header">
          Fotos
        </Text>
        <Fotos
          fotos={form.fotos}
          vazio="Sem foto, o escritório não consegue conferir a janela."
          linhas={f.linhas}
          hora={props.hora}
          mudar={(fotos) => mudar({ fotos })}
        />

        <Campo rotulo="Observação (opcional)" longo valor={form.observacao} mudou={(observacao) => mudar({ observacao })} maximo={2000} />

        <Aviso texto={f.falha} />
        <Botao texto={f.ocupado ? "Salvando" : "Salvar janela"} ocupado={f.ocupado} aoTocar={salvar} />
        <Botao secundario texto="Voltar e terminar depois" desligado={f.ocupado} aoTocar={f.voltar} />
        <Botao secundario texto="Apagar esta janela" desligado={f.ocupado} aoTocar={() => f.confirmarApagar("Apagar esta janela?")} />
      </Tela>
    </View>
  );
}
