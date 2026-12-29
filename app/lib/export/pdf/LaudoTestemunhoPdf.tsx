/**
 * Laudo do testemunho em PDF (0246): da extração aos ensaios, com o campo de assinatura em branco. Só mostra o que está
 * gravado; quem decide se o laudo pode sair é `faltasDoTestemunho`, na rota.
 */
import React from "react";
import { Document, Image, Page, Text, View } from "@react-pdf/renderer";
import { ENDOSSO_FABRICANTE, NOME_PRODUTO } from "@/lib/brand";
import { findEntryByTipo } from "@/lib/domain/ensaio_catalogo";
import { formatDate } from "@/lib/domain/format";
import { codigoCamadaTestemunho, ESTADO_OUTRO, ESTADOS_CAMADA, FUNCAO_PAVIMENTO_ROTULO, MATERIAIS_PAVIMENTO, MATERIAL_OUTRO } from "@/lib/domain/sondagem/janela_pavimento";
import { localDoTestemunho } from "@/lib/domain/testemunho/envio";
import { dataHora } from "@/lib/domain/testemunho/extracao";
import { DECISAO_PECA_ROTULO, ensaioConcluido, intervaloM } from "@/lib/domain/testemunho/laudo";
import { SITUACAO_PECA_ROTULO } from "@/lib/domain/testemunho/recebimento";
import { formatResultado, type EnsaioListRow } from "@/lib/ensaio/schema";
import { ENSAIO_PARECER_LABEL } from "@/lib/ensaio/status";
import type { SondagemDetalhe } from "@/lib/sondagem/schema";
import type { HistoricoTestemunho } from "@/lib/testemunho/historico";
import { styles, tintaDoCliente } from "./FichaPdfDocument";

export interface LaudoTestemunhoProps {
  sondagem: Pick<SondagemDetalhe, "codigo" | "status" | "rodovia" | "km" | "executora" | "dados" | "camadas">;
  historico: Omit<HistoricoTestemunho, "linha">;
  ensaios: ReadonlyMap<string, readonly EnsaioListRow[]>;
  /** Instante ISO da geração. */
  geradoEm: string;
  tenantNome?: string;
  /** Sempre data URI: ver `resolveLogoDataUri`. */
  tenantLogoUrl?: string;
  corAcento?: string | null;
}

const VAZIO = "—";
const txt = (v: unknown): string | null => (v === null || v === undefined || String(v).trim() === "" ? null : String(v));
const lista = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

function materialDaCamada(c: Record<string, unknown>): string {
  const cod = txt(c.material_pavimento_cod);
  if (!cod || cod === MATERIAL_OUTRO) return txt(c.material_pavimento) ?? VAZIO;
  return MATERIAIS_PAVIMENTO.find((m) => m.codigo === cod)?.rotulo ?? cod;
}

function estadoDaCamada(c: Record<string, unknown>): string {
  const visuais = lista(c.estados_visuais);
  const nomes = lista(c.estados_pavimento).map((e) => {
    const nome = e === ESTADO_OUTRO ? (txt(c.estado_outro_texto) ?? "Outro") : (ESTADOS_CAMADA.find((x) => x.codigo === e)?.rotulo ?? e);
    return visuais.includes(e) ? `${nome} (visual, a confirmar)` : nome;
  });
  return nomes.join("; ") || VAZIO;
}

const COLUNAS_CAMADA = [
  { titulo: "Camada", flex: 1.3 },
  { titulo: "Profundidade", flex: 1.3 },
  { titulo: "Função", flex: 1.1 },
  { titulo: "Material", flex: 1.4 },
  { titulo: "Estado", flex: 2 },
  { titulo: "Descrição", flex: 2 },
];
const COLUNAS_ENSAIO = [
  { titulo: "Camada", flex: 1.1 },
  { titulo: "Ensaio", flex: 2 },
  { titulo: "Norma", flex: 1.4 },
  { titulo: "Data", flex: 1 },
  { titulo: "Resultado", flex: 1.2 },
  { titulo: "Parecer", flex: 1 },
  { titulo: "Laboratório e responsável", flex: 2 },
];
type Coluna = (typeof COLUNAS_CAMADA)[number];

function Cabecalho({ colunas }: { colunas: readonly Coluna[] }) {
  return (
    <View style={styles.tabelaCabecalho} wrap={false} minPresenceAhead={24}>
      {colunas.map((c) => (
        <Text key={c.titulo} style={[styles.tabelaTh, { flex: c.flex }]}>
          {c.titulo}
        </Text>
      ))}
    </View>
  );
}

function Linha({ colunas, valores, reprovado = false }: { colunas: readonly Coluna[]; valores: readonly string[]; reprovado?: boolean }) {
  return (
    <View style={styles.tabelaLinha} wrap={false}>
      {valores.map((v, i) => (
        <Text key={i} style={[styles.tabelaTd, { flex: colunas[i].flex }, ...(reprovado && colunas[i].titulo === "Parecer" ? [styles.tabelaTdReprovado] : [])]}>
          {v}
        </Text>
      ))}
    </View>
  );
}

function Campo({ rotulo, valor }: { rotulo: string; valor: string | null }) {
  return (
    <View style={styles.row} wrap={false}>
      <Text style={styles.label}>{rotulo}</Text>
      <Text style={[styles.value, { flex: 2 }]}>{valor ?? VAZIO}</Text>
    </View>
  );
}

const comNome = (em: string, por: string | null) => `${dataHora(em)}${por ? `, por ${por}` : ""}`;

export function LaudoTestemunhoPdf({ sondagem: s, historico: h, ensaios, geradoEm, tenantNome, tenantLogoUrl, corAcento }: LaudoTestemunhoProps) {
  const tinta = tintaDoCliente(corAcento);
  const { extracao, envio, recebimento, correcoes } = h;
  const lab = envio?.laboratorio;
  const camadas = s.camadas.map((c) => ({ id: String(c.id), codigo: codigoCamadaTestemunho(s.codigo, txt(c.sufixo) ?? ""), c }));

  // Títulos e linhas ficam soltos na página: dentro de um bloco em volta, o react-pdf escreve por cima o que não cabe na folha.
  const Titulo = ({ children }: { children: string }) => (
    <Text style={[styles.sectionTitle, { marginTop: 12 }, tinta.texto, tinta.regua]} minPresenceAhead={48}>
      {children}
    </Text>
  );

  return (
    <Document title={`Laudo do testemunho ${s.codigo}`}>
      <Page size="A4" style={[styles.page, { paddingBottom: 48 }]}>
        <View style={[styles.headerRow, tinta.regua]}>
          <View style={styles.headerLeft}>
            {tenantLogoUrl && <Image src={tenantLogoUrl} style={styles.logo} />}
            {tenantNome && <Text style={[styles.brand, tinta.texto]}>{tenantNome}</Text>}
            <Text style={styles.subtitle}>{ENDOSSO_FABRICANTE}</Text>
          </View>
          <View style={styles.headerRight}>
            <Text style={styles.uniqueId}>{s.codigo}</Text>
            <Text style={styles.subtitle}>Gerado em {dataHora(geradoEm)}</Text>
          </View>
        </View>

        <Text style={[styles.title, tinta.texto]}>Laudo do testemunho {s.codigo}</Text>
        <Text style={styles.subtitle}>
          {s.status === "conferida" ? "Boletim conferido." : "Boletim em rascunho: os dados de campo ainda não foram conferidos."}
        </Text>

        <Titulo>Identificação e extração</Titulo>
        <Campo rotulo="Local" valor={localDoTestemunho({ rodovia: s.rodovia, km: s.km, sentido: txt(s.dados.pav_sentido), faixa: txt(s.dados.pav_faixa) })} />
        <Campo rotulo="Executora" valor={s.executora} />
        <Campo rotulo="Extraído em" valor={extracao && comNome(extracao.em, extracao.por)} />
        <Campo rotulo="Furo fechado em" valor={extracao?.fechadoEm ? `${dataHora(extracao.fechadoEm)}${extracao.material ? `, com ${extracao.material}` : ""}` : "Sem registro de fechamento"} />

        <Titulo>Envio e recebimento</Titulo>
        <Campo rotulo="Envio" valor={envio && `${envio.codigo}, em ${formatDate(envio.dataEnvio)}, levado por ${envio.transportadoPor}`} />
        <Campo rotulo="Laboratório" valor={lab ? [lab.nome, lab.endereco, [lab.municipio, lab.uf].filter(Boolean).join("/")].filter(Boolean).join(", ") : null} />
        <Campo rotulo="Recebido em" valor={recebimento && comNome(recebimento.em, recebimento.por)} />
        <Campo rotulo="Estado da peça" valor={recebimento && [SITUACAO_PECA_ROTULO[recebimento.situacao], recebimento.observacao].filter(Boolean).join(". ")} />
        {recebimento?.decisao && (
          <>
            <Campo rotulo="Decisão do gestor" valor={DECISAO_PECA_ROTULO[recebimento.decisao.tipo]} />
            <Campo rotulo="Motivo da decisão" valor={recebimento.decisao.motivo} />
            <Campo rotulo="Decidido em" valor={comNome(recebimento.decisao.em, recebimento.decisao.por)} />
          </>
        )}

        <Titulo>Camadas</Titulo>
        <Cabecalho colunas={COLUNAS_CAMADA} />
        {camadas.map(({ id, codigo, c }) => (
          <Linha
            key={id}
            colunas={COLUNAS_CAMADA}
            valores={[
              codigo,
              intervaloM(Number(c.prof_de_m), Number(c.prof_ate_m)),
              FUNCAO_PAVIMENTO_ROTULO[txt(c.funcao_pavimento) ?? ""] ?? VAZIO,
              materialDaCamada(c),
              estadoDaCamada(c),
              txt(c.descricao) ?? VAZIO,
            ]}
          />
        ))}

        <Titulo>Ensaios</Titulo>
        <Cabecalho colunas={COLUNAS_ENSAIO} />
        {camadas.flatMap(({ id, codigo }) => {
          const doLab = ensaios.get(id) ?? [];
          const marca = doLab.some(ensaioConcluido) ? undefined : h.naoEnsaiar.get(id);
          const linhas = doLab.map((e) => (
            <Linha
              key={e.id}
              colunas={COLUNAS_ENSAIO}
              reprovado={e.parecer === "reprovado"}
              valores={[
                codigo,
                findEntryByTipo(e.tipo)?.label ?? e.tipo,
                e.norma ?? VAZIO,
                formatDate(e.data) ?? VAZIO,
                formatResultado(e.resultado_valor, e.resultado_unidade),
                e.parecer ? ENSAIO_PARECER_LABEL[e.parecer] : "Sem parecer",
                [e.laboratorio, e.responsavel].filter(Boolean).join(", ") || VAZIO,
              ]}
            />
          ));
          if (!marca) return linhas;
          return [
            ...linhas,
            <View key={`marca-${id}`} style={styles.tabelaLinha} wrap={false}>
              <Text style={[styles.tabelaTd, { flex: COLUNAS_ENSAIO[0].flex }]}>{codigo}</Text>
              <Text style={[styles.tabelaTd, { flex: COLUNAS_ENSAIO.slice(1).reduce((t, c) => t + c.flex, 0) }]}>
                Não ensaiada. Motivo: {marca.motivo} ({comNome(marca.em, marca.por)})
              </Text>
            </View>,
          ];
        })}

        {correcoes.length > 0 && <Titulo>Correções de profundidade depois do envio</Titulo>}
        {correcoes.map((e) => (
          <Campo
            key={e.id}
            rotulo={`Camada ${e.sufixo}, ${comNome(e.em, e.por)}`}
            valor={e.antes && e.depois && `De ${intervaloM(e.antes.de, e.antes.ate)} para ${intervaloM(e.depois.de, e.depois.ate)}`}
          />
        ))}

        <View style={{ marginTop: 48, flexDirection: "row", gap: 24 }} wrap={false}>
          {["Responsável técnico", "Registro profissional", "Data"].map((r, i) => (
            <View key={r} style={{ flex: i === 0 ? 2 : 1, borderTopWidth: 0.5, paddingTop: 4 }}>
              <Text style={styles.subtitle}>{r}</Text>
            </View>
          ))}
        </View>

        <View style={styles.footer} fixed>
          <Text>
            {NOME_PRODUTO}, laudo do testemunho {s.codigo}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
