/**
 * Gera o manual em PDF da planilha de monitoração do pavimento, para a empresa que mede e preenche (sem conta no sistema).
 * As colunas, as unidades e as frases de erro vêm de lib/pavimento/monitoracao/colunas.ts, a mesma fonte da planilha-modelo.
 *
 * ONE-SHOT: rodar à mão, de dentro de app/, com o vite-node:
 *   npx vite-node -c vitest.config.ts scripts/gerar-manual-monitoracao.tsx
 * e COMMITAR public/modelos/manual-monitoracao-pavimento.pdf. O teste modelo.test.ts confere que o PDF existe e traz a versão.
 * Fonte e cores: DESIGN.md (Overpass, tinta de asfalto, azul da placa de km).
 */
import React from "react";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Document, Page, StyleSheet, Text, View, renderToBuffer, type DocumentProps, type Styles } from "@react-pdf/renderer";
import { FONTE_LAUDO } from "../lib/export/pdf/fontes";
import { NOME_PRODUTO } from "../lib/brand";
import { CHART_COLORS as C } from "../lib/theme/chart-colors";
import {
  ABA_LEITURAS,
  COLUNAS_MONITORACAO,
  DATA_MANUAL,
  ERROS_COMUNS,
  UNIDADES_PARAMETRO,
  VERSAO_MANUAL,
  cabecalhoDaColuna,
  type ColunaMonitoracao,
} from "../lib/pavimento/monitoracao/colunas";
import { PARAMETROS } from "../lib/pavimento/monitoracao/schema";

const SAIDA = path.resolve("public/modelos/manual-monitoracao-pavimento.pdf");
const TITULO = "Preenchimento da planilha de monitoração do pavimento";
const AZUL = "#0b4f86";

const s = StyleSheet.create({
  pagina: { paddingTop: 44, paddingHorizontal: 44, paddingBottom: 62, fontFamily: FONTE_LAUDO, fontSize: 10, lineHeight: 1.4, color: C.forestInk },
  capa: { borderBottomWidth: 3, borderBottomColor: AZUL, paddingBottom: 14, marginBottom: 18 },
  marca: { fontSize: 9, color: C.lichen, marginBottom: 6 },
  h1: { fontSize: 22, fontWeight: 700, lineHeight: 1.2, marginBottom: 6 },
  versao: { fontSize: 10, color: C.lichen },
  h2: { fontSize: 14, fontWeight: 700, color: AZUL, marginTop: 16, marginBottom: 6 },
  p: { marginBottom: 5 },
  negrito: { fontWeight: 700 },
  item: { flexDirection: "row", marginBottom: 4 },
  marcador: { width: 18, fontWeight: 700, color: AZUL },
  itemTexto: { flex: 1 },
  caixa: { width: 10, height: 10, borderWidth: 1, borderColor: C.forestInk, marginRight: 8, marginTop: 2 },
  aviso: { borderLeftWidth: 3, borderLeftColor: C.warnDot, backgroundColor: C.parchment, paddingVertical: 6, paddingHorizontal: 9, marginVertical: 6 },
  th: { backgroundColor: "#d8dddd", fontWeight: 700, fontSize: 8.5, paddingVertical: 4, paddingHorizontal: 4 },
  td: { fontSize: 8.5, paddingVertical: 2.5, paddingHorizontal: 4, lineHeight: 1.3 },
  linha: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: C.dataBorder },
  tabela: { marginTop: 4, marginBottom: 8, borderTopWidth: 0.5, borderTopColor: C.dataBorder },
  tituloTabela: { fontWeight: 700, fontSize: 10, marginTop: 8 },
  rodape: { position: "absolute", top: 800, left: 44, right: 44, flexDirection: "row", justifyContent: "space-between", fontSize: 8.5, color: C.lichen, borderTopWidth: 0.5, borderTopColor: C.dataBorder, paddingTop: 6 },
});

type Estilo = Styles[string];

interface Col {
  titulo: string;
  flex: number;
  direita?: boolean;
}

function Tabela({ colunas, linhas }: { colunas: readonly Col[]; linhas: readonly (readonly string[])[] }) {
  const celula = (base: Estilo, c: Col): Estilo[] => [base, { flex: c.flex }, ...(c.direita ? [{ textAlign: "right" as const }] : [])];
  return (
    <View style={s.tabela}>
      <View style={s.linha} wrap={false}>
        {colunas.map((c) => (
          <Text key={c.titulo} style={celula(s.th, c)}>
            {c.titulo}
          </Text>
        ))}
      </View>
      {linhas.map((l, i) => (
        <View key={i} style={s.linha} wrap={false}>
          {l.map((v, j) => (
            <Text key={j} style={celula(s.td, colunas[j])}>
              {v}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

/** `quebra`: começa em folha nova. Tabela não atravessa folha: cada uma tem a sua, com o cabeçalho no alto. */
const Titulo = ({ children, quebra = false }: { children: string; quebra?: boolean }) => (
  <Text style={s.h2} minPresenceAhead={60} break={quebra}>
    {children}
  </Text>
);
const P = ({ children }: { children: React.ReactNode }) => <Text style={s.p}>{children}</Text>;
const B = ({ children }: { children: React.ReactNode }) => <Text style={s.negrito}>{children}</Text>;

function Lista({ itens, numerada = false }: { itens: readonly React.ReactNode[]; numerada?: boolean }) {
  return (
    <View>
      {itens.map((t, i) => (
        <View key={i} style={s.item} wrap={false}>
          <Text style={s.marcador}>{numerada ? `${i + 1}.` : "•"}</Text>
          <Text style={s.itemTexto}>{t}</Text>
        </View>
      ))}
    </View>
  );
}

function Conferencia({ itens }: { itens: readonly string[] }) {
  return (
    <View>
      {itens.map((t) => (
        <View key={t} style={s.item} wrap={false}>
          <View style={s.caixa} />
          <Text style={s.itemTexto}>{t}</Text>
        </View>
      ))}
    </View>
  );
}

const sim = (b: boolean) => (b ? "Sim" : "Não");
const FORMATO: Record<ColunaMonitoracao["formato"], string> = { texto: "texto", numero: "número", data: "data", lista: "lista" };
const linhaDaColuna = (c: ColunaMonitoracao): string[] => [cabecalhoDaColuna(c), sim(c.obrigatoria), FORMATO[c.formato], c.unidade ?? "", c.exemplo, c.explicacao];
const COLS_COLUNAS: Col[] = [
  { titulo: "Coluna (código)", flex: 2.3 },
  { titulo: "Obrigatória", flex: 1.15 },
  { titulo: "Formato", flex: 1 },
  { titulo: "Unidade", flex: 1.2 },
  { titulo: "Exemplo", flex: 1.4 },
  { titulo: "Explicação", flex: 3.6 },
];
const principais = COLUNAS_MONITORACAO.filter((c) => c.campo !== "esquerda" && !["direita", "carga_kn", "d20", "d30", "d45", "d60", "d90", "d120", "temp_ar", "temp_pav"].includes(c.campo));
const detalhe = COLUNAS_MONITORACAO.filter((c) => !principais.includes(c));

const CONFERENCIA = [
  "O cabeçalho da aba Leituras está intacto: nenhum código entre parênteses foi apagado ou trocado.",
  "Toda linha tem as colunas obrigatórias preenchidas.",
  "Sentido, pista e parâmetro estão escritos como na lista.",
  "As datas estão em dia/mês/ano e existem no calendário.",
  "IRI e ATR têm segmentos de 200 m. A deflexão tem km final igual ao km inicial. Nenhum segmento passa de 1,1 km.",
  "O arquivo usa um só tipo de quilometragem, SNV ou PER, e você já avisou a concessionária qual é.",
  "Latitude e longitude estão juntas e cada uma na sua coluna.",
  "As colunas de número têm só número. Não há #N/A, traço (-) nem texto.",
  "Segmento sem medição tem o valor vazio e o motivo na observação. Nenhum zero no lugar de uma medição que faltou.",
  "O arquivo está salvo como .xlsx.",
];

function Manual() {
  return (
    <Document title={`Manual de preenchimento, versão ${VERSAO_MANUAL}`} subject={TITULO} author={NOME_PRODUTO} creator={NOME_PRODUTO} language="pt-BR">
      <Page size="A4" style={s.pagina}>
        {/* `top` e não `bottom`: com `bottom` o react-pdf não desenhou o rodapé fixo (A4 = 841,89 pt). */}
        <View style={s.rodape} fixed>
          <Text>
            {TITULO} · versão {VERSAO_MANUAL} · {DATA_MANUAL}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
        <View style={s.capa}>
          <Text style={s.marca}>{NOME_PRODUTO}</Text>
          <Text style={s.h1}>{TITULO}</Text>
          <Text style={s.versao}>
            Manual de preenchimento · versão {VERSAO_MANUAL} · {DATA_MANUAL}
          </Text>
        </View>

        <Titulo>1. Para que serve</Titulo>
        <P>Este manual ensina a preencher a planilha de monitoração do pavimento.</P>
        <P>Você mede o pavimento e preenche a planilha. A concessionária importa o arquivo no sistema. Você não precisa de conta no sistema.</P>
        <P>Cada linha da planilha é uma leitura: um parâmetro, medido em um segmento da rodovia, em um dia.</P>

        <Titulo>2. Antes de começar</Titulo>
        <Lista
          itens={[
            "Peça à concessionária o arquivo modelo-monitoracao-pavimento.xlsx. Ele traz as abas Leituras, Exemplo e Instruções.",
            "Abra o arquivo no Excel ou em outro programa que salve .xlsx.",
            "Tenha à mão as medições, a rodovia, a UF, o sentido, a faixa e a data de cada medição.",
            "Defina o tipo de quilometragem do arquivo: SNV ou PER. Veja a seção 7.",
            "Se puder, tenha a coordenada de cada segmento.",
          ]}
        />

        <Titulo>3. Passo a passo</Titulo>
        <Lista
          numerada
          itens={[
            `Vá para a aba ${ABA_LEITURAS}. Preencha só essa aba.`,
            "Não apague nem troque o código entre parênteses no cabeçalho de cada coluna. Você pode mudar o texto antes dele.",
            "Escreva uma linha para cada parâmetro medido em cada segmento.",
            "Preencha as colunas obrigatórias. Elas têm fundo verde no cabeçalho.",
            "Para sentido, pista e parâmetro, escolha o valor na lista que abre na célula.",
            "Em segmento sem medição, deixe o valor vazio e escreva o motivo na observação.",
            "Confira o arquivo com a lista da última página.",
            "Salve como .xlsx e envie à concessionária.",
          ]}
        />
        <P>A aba Exemplo mostra uma linha para cada parâmetro, com dados inventados. O sistema não lê essa aba como dado.</P>
        <P>Passe o mouse sobre o cabeçalho de uma coluna da aba Leituras. Um comentário explica a coluna.</P>

        <Titulo quebra>4. Colunas da planilha</Titulo>
        <P>A ordem das colunas pode mudar. O código entre parênteses não pode.</P>
        <Text style={s.tituloTabela}>Colunas principais</Text>
        <Tabela colunas={COLS_COLUNAS} linhas={principais.map(linhaDaColuna)} />
        <Text style={s.tituloTabela} break>Colunas de detalhe</Text>
        <P>Todas são opcionais. Use quando o ensaio fornecer o dado.</P>
        <Tabela colunas={COLS_COLUNAS} linhas={detalhe.map(linhaDaColuna)} />

        <Titulo>5. Parâmetros e unidades</Titulo>
        <P>Escreva o valor na unidade da tabela, sem a unidade dentro da célula.</P>
        <Tabela
          colunas={[
            { titulo: "Parâmetro", flex: 1.1 },
            { titulo: "Nome", flex: 3 },
            { titulo: "Unidade", flex: 2.3 },
            { titulo: "Como registrar", flex: 3.2 },
          ]}
          linhas={PARAMETROS.map((p) => [p, UNIDADES_PARAMETRO[p].nome, UNIDADES_PARAMETRO[p].unidade, UNIDADES_PARAMETRO[p].registro])}
        />
        <P>A deflexão (D0) vem do ensaio com o deflectômetro de impacto, conhecido pela sigla FWD.</P>

        <Titulo quebra>6. Como dividir em segmentos</Titulo>
        <Lista
          itens={[
            <Text key="a"><B>IRI e ATR:</B> um segmento a cada 200 m. Exemplo: do km 24,8 ao km 25,0, depois do km 25,0 ao km 25,2.</Text>,
            <Text key="b"><B>Deflexão (D0):</B> um ponto por linha. O km final é igual ao km inicial.</Text>,
            <Text key="c"><B>Os demais parâmetros:</B> um valor por segmento, como na tabela da seção 5.</Text>,
            <Text key="d"><B>Limite de extensão:</B> nenhum segmento passa de 1,1 km. Se passar, o sistema recusa a linha.</Text>,
          ]}
        />

        <Titulo>7. Qual quilometragem escrever</Titulo>
        <P>Escreva o km como número, com vírgula (24,8), ou como estaca (24+800, que vale 24,8). Use três algarismos depois do sinal de mais.</P>
        <P>Existem dois tipos de quilometragem:</P>
        <Lista
          itens={[
            <Text key="a"><B>SNV:</B> a quilometragem do Sistema Nacional de Viação.</Text>,
            <Text key="b"><B>PER:</B> a quilometragem do programa de exploração da rodovia, a do contrato da concessão.</Text>,
          ]}
        />
        <View style={s.aviso}>
          <Text><B>Use um só tipo por arquivo.</B> Não misture SNV e PER. Avise a concessionária qual tipo você usou.</Text>
        </View>
        <P>Os dois tipos podem não coincidir no mesmo ponto da rodovia. Por isso o sistema pede a coordenada: ela mostra o ponto real e permite conferir o km. Preencha latitude e longitude juntas.</P>

        <Titulo>8. Segmento sem medição</Titulo>
        <P>Se não houve medição, deixe a coluna Valor vazia. Escreva o motivo na coluna Observação. Exemplo: pista interditada.</P>
        <View style={s.aviso}>
          <Text><B>Nunca escreva zero.</B> Zero é uma medição: significa que o valor medido foi zero.</Text>
        </View>
        <P>Não escreva #N/A nem traço (-) no lugar do valor. O sistema conta os dois como valor inválido e recusa a linha. Deixe a célula vazia.</P>

        <Titulo quebra>9. Erros comuns</Titulo>
        <P>Na importação, o sistema mostra a frase do erro e o número da linha. A tabela traz cada frase exatamente como ela aparece.</P>
        <Tabela
          colunas={[
            { titulo: "Frase do sistema", flex: 3.3 },
            { titulo: "O que significa", flex: 2.6 },
            { titulo: "Como corrigir", flex: 3 },
          ]}
          linhas={ERROS_COMUNS.map((e) => [e.frase, e.significado, e.correcao])}
        />

        <Titulo quebra>10. Lista de conferência antes de entregar</Titulo>
        <Conferencia itens={CONFERENCIA} />
      </Page>
    </Document>
  );
}

const buffer = await renderToBuffer(<Manual /> as unknown as React.ReactElement<DocumentProps>);
await mkdir(path.dirname(SAIDA), { recursive: true });
await writeFile(SAIDA, buffer);
console.log(`Manual gravado em ${SAIDA} (${buffer.length} bytes)`);
