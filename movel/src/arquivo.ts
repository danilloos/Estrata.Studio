/**
 * Arquivo com os registros que não chegaram ao sistema, para quem perdeu o acesso (DECISÃO-506). O texto é para gente ler
 * e digitar no site; o JSON leva os mesmos dados completos. As fotos vão sempre com a estampa.
 */
import { formatKm } from "@/lib/domain/format";
import { lerKm } from "@/lib/domain/malha/numeros";
import { ESTADOS_VISUAIS, nomeDoDefeito, rotuloEstados } from "@/lib/domain/sondagem/janela_pavimento";
import { FAIXA_ROTULO, SENTIDO_ROTULO } from "@/lib/domain/testemunho/reserva";
import { SEGMENTO_TIPO_PISTA_LABEL } from "@/lib/segmento/schema";
import { TRECHO_PISTA_LABEL } from "@/lib/trecho/status";
import { fichaPorExtenso } from "./ficha";
import { frase, type Registro } from "./fila";
import { codigoEmCampo, fotosGuardadas, linhasDaEstampa, nomeDoRegistro, type FormSondagem } from "./foto";
import { nomeDaCamada, type Ponto } from "./registro";
import { diaHoraBrasilia } from "./tema";
import { letraDaCamada } from "./testemunho";

export interface FotoDoArquivo {
  id: string;
  nome: string;
  /** Foto de rascunho ainda não tem estampa: é feita na hora, com o que já foi preenchido. */
  estampar: { linhas: string[]; ponto: Ponto | null; projetoId: string } | null;
}

const hora = (iso: string) => iso && `${diaHoraBrasilia(iso)} (Brasília)`;
const rotulo = (rotulos: Readonly<Record<string, string>>, valor: string) => rotulos[valor] ?? valor;

function camposDe(f: FormSondagem): [string, string][] {
  const km = lerKm(f.km);
  const p = f.ponto;
  return [
    ["Começou em", hora(f.iniciadaEm)],
    ["Rodovia", f.rodovia],
    ["Km", km === null ? f.km : formatKm(km)],
    ["Posição", p ? `${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)} (erro de até ${Math.ceil(p.precisaoM)} m)` : ""],
    ["Sentido", rotulo(SENTIDO_ROTULO, f.pavSentido)],
    ["Faixa", rotulo(FAIXA_ROTULO, f.pavFaixa)],
    ["Lado do acostamento", f.pavFaixa === "acostamento" ? rotulo({ LD: "Direito", LE: "Esquerdo" }, f.lado) : ""],
    ["Via", rotulo(TRECHO_PISTA_LABEL, f.pavPista)],
    ["Pista", rotulo(SEGMENTO_TIPO_PISTA_LABEL, f.pavTipoPista)],
    ...(f.tipo === "janela"
      ? ([
          ["Comprimento, em cm", f.comprimentoCm],
          ["Largura, em cm", f.larguraCm],
          ["Defeitos", f.defeitos.map((d) => nomeDoDefeito(d) ?? d).join("; ")],
        ] satisfies [string, string][])
      : ([
          ["Hora da extração", hora(f.extraidoEm)],
          ["Data de aplicação", f.dataCamada],
          ["Nota fiscal da carga", f.cargaNotaFiscal],
          ["Traço", f.tracoDosagem],
          ["Situação do furo", rotulo({ aberto: "Aberto", fechado: "Fechado" }, f.furo)],
          ["Hora do fechamento", f.furo === "fechado" ? hora(f.tapadoEm) : ""],
          ["Material usado para fechar", f.furo === "fechado" ? f.tapamentoMaterial : ""],
        ] satisfies [string, string][])),
    ["Observação", f.observacao],
  ];
}

function camadasDe(f: FormSondagem): string[] {
  return f.camadas.map((c, i) => {
    const estados = rotuloEstados({ estados: c.estados, outroTexto: c.estadoOutroTexto, visuais: ESTADOS_VISUAIS }, false);
    return [
      `  ${f.tipo === "janela" ? i + 1 : letraDaCamada(i)}. ${nomeDaCamada(c)}${c.espessuraCm ? `, ${c.espessuraCm} cm` : ""}`,
      ...(estados.length ? [`Estado: ${estados.join("; ")}`] : []),
      ...(c.descricao.trim() ? [`Descrição: ${c.descricao.trim()}`] : []),
    ].join(". ");
  });
}

function fotosDoRegistro(r: Registro, ordem: number): FotoDoArquivo[] {
  const f = r.form;
  if (f.tipo === "ficha") return [];
  // A ordem no arquivo separa dois registros com a mesma etiqueta: nome repetido derrubaria o .zip inteiro.
  const codigo = `${ordem} ${codigoEmCampo(f).replace(/[\\/]/g, "-")}`;
  const sobem = r.ops.flatMap((op) => (op.kind === "foto" ? [op.id] : []));
  return fotosGuardadas(f)
    .filter((foto) => r.ops.length === 0 || sobem.includes(foto.id))
    .map((foto, i) => ({
      id: foto.id,
      nome: `${codigo} foto ${i + 1}.jpg`,
      estampar: r.ops.length === 0 ? { linhas: linhasDaEstampa(f, foto, r.usuarioNome), ponto: f.ponto, projetoId: f.projetoId } : null,
    }));
}

export function montarArquivo(registros: Registro[], agora: Date): { nome: string; texto: string; dados: string; fotos: FotoDoArquivo[] } {
  const quando = diaHoraBrasilia(agora.toISOString());
  const [dia, mes, ano, h, m] = quando.split(/\D/);
  const blocos = registros.map((r, i) => {
    const f = r.form;
    const ficha = f.tipo === "ficha" ? fichaPorExtenso(f) : null;
    const campos: [string, string][] = f.tipo === "ficha" ? [["Começou em", hora(f.iniciadaEm)], ...ficha!.campos] : camposDe(f);
    const partes = f.tipo === "ficha" ? ficha!.linhas : camadasDe(f).map((c, n) => (n === 0 ? `Camadas, de cima para baixo:\r\n${c}` : c));
    const fotos = fotosDoRegistro(r, i + 1);
    const linhas = [["Situação", frase(r)], ["Preenchido por", r.usuarioNome], ["Código no sistema", r.codigo ?? ""], ...campos]
      .filter(([, valor]) => valor!.trim() !== "")
      .map(([nome, valor]) => `${nome}: ${valor}`);
    return {
      fotos,
      texto: [
        `${nomeDoRegistro(f)} ${codigoEmCampo(f)}`,
        ...linhas,
        ...partes,
        ...(fotos.length ? [`Fotos: ${fotos.map((x) => x.nome).join("; ")}`] : []),
      ].join("\r\n"),
    };
  });
  return {
    nome: `registros-campo-${ano}-${mes}-${dia}-${h}${m}.zip`,
    texto: [
      "PaviTrack.Studio Campo: registros que faltam chegar ao sistema",
      `Gerado em ${quando} (Brasília). Quantidade: ${registros.length}.`,
      "Este arquivo não envia nada. Os registros continuam no celular e sobem se a pessoa entrar de novo.\r\nAntes de digitar um registro no site, procure pelo código dele, para não repetir.",
      ...blocos.map((b) => b.texto),
    ].join("\r\n\r\n"),
    dados: JSON.stringify(registros, null, 1),
    fotos: blocos.flatMap((b) => b.fotos),
  };
}
