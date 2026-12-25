// "Medir arquivo" (tela /admin/superficies): lê um LandXML em fluxo e devolve o relatório de tamanho, sem gravar nada e sem rede.
// Roda no navegador de quem envia, dentro de um Web Worker (`medir.worker.ts`); aqui mora a lógica pura, que também roda no teste.
// Reaproveita o núcleo compartilhado com o comando de terminal (`--dry-run`): `lerSuperficiePontos` (leitor), `quantizar`/`chaveDoBloco`
// (bloco), `foraDoBloco` (validação), `partirEmLotes` (lotes) e `Sha256` (resumo incremental, sem Node). Nenhuma regra é reescrita aqui.
import { LOTE_LIMITES } from "@/lib/cadastro/superficie/schema";
import { chaveDoBloco, quantizar } from "@/lib/domain/superficie/bloco";
import { BLOCO_FORMATO, BLOCO_LIMITES } from "@/lib/domain/superficie/constantes";
import { ErroLimitePontos, lerSuperficiePontos } from "@/lib/domain/superficie/fluxo";
import { partirEmLotes } from "@/lib/domain/superficie/lotes";
import { Sha256 } from "@/lib/domain/superficie/sha256";
import { foraDoBloco } from "@/lib/domain/superficie/validacao";

/** Tamanho máximo do arquivo na tela: 600 MB. Acima disso a leitura nem começa. */
export const TAMANHO_MAX_BYTES = 600 * 1024 * 1024;
/** O `<LandXML` tem de aparecer nesta quantidade de bytes do começo; senão o arquivo não é LandXML e a leitura para. */
const CABECA_BYTES = 64 * 1024;

export interface EntradaMedida {
  nome: string;
  /** Tamanho declarado do arquivo (`File.size`). */
  bytes: number;
  fluxo: AsyncIterable<Uint8Array>;
  /** Teto de pontos por arquivo do cliente. */
  tetoArquivo: number;
  /** Quanto falta do teto de pontos do cliente (teto menos pontos esperados). */
  restanteCliente: number;
  sinal?: AbortSignal;
  /** Chamado a cada pedaço lido, com o total de bytes lidos até ali. */
  aoProgredir?: (bytesLidos: number) => void;
}

export interface Faixa {
  min: number;
  max: number;
}

export interface RelatorioMedida {
  nome: string;
  bytes: number;
  /** SHA-256 (hex) do arquivo original, byte a byte. */
  sha256: string;
  superficies: number;
  pontos: number;
  /** Todos os pontos do arquivo (válidos + inválidos), uma só base; `pontos` é o que a leitura contou e não inclui os não numéricos. */
  pontosTotal: number;
  pontosInvalidos: number;
  /** Faixa dos pontos válidos, em metros; `null` se não há ponto válido. */
  norte: Faixa | null;
  leste: Faixa | null;
  cota: Faixa | null;
  /** Blocos de 100 m, partes de bloco (até 250 000 pontos cada) e lotes de envio que a carga faria. */
  blocos: number;
  partes: number;
  lotes: number;
  bytesDeBloco: number;
  tetoArquivo: number;
  restanteCliente: number;
  cabeNoArquivo: boolean;
  cabeNoCliente: boolean;
  /** O que impediria a carga (frases em português). Vazio = a carga seguiria. */
  recusas: string[];
}

export type MotivoRecusa = "grande" | "vazio" | "nao_landxml" | "cortado" | "sem_superficie" | "teto_arquivo" | "ilegivel" | "cancelado";

export type ResultadoMedida = { ok: true; relatorio: RelatorioMedida } | { ok: false; motivo: MotivoRecusa; mensagem: string };

const recusa = (motivo: MotivoRecusa, mensagem: string): ResultadoMedida => ({ ok: false, motivo, mensagem });
const inteiro = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
/** Singular só no 1 (o zero e os demais usam o plural, como em "0 pontos"). */
export const plural = (n: number, um: string, varios: string) => (n === 1 ? um : varios);

class ErroCancelado extends Error {}
class ErroNaoLandXml extends Error {}

/** Lê um `ReadableStream` pedaço a pedaço (`for await` direto no stream não existe em todo navegador). */
export async function* pedacosDoStream(stream: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const leitor = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) return;
      yield value;
    }
  } finally {
    leitor.releaseLock();
  }
}

/** Tamanho em bytes de cada parte de bloco, na ordem (bn, be, parte), como a carga monta. */
function tamanhosDasPartes(blocos: Map<number, number>): number[] {
  const tamanhos: number[] = [];
  for (const chave of [...blocos.keys()].sort((a, b) => a - b)) {
    const n = blocos.get(chave)!;
    const partes = Math.ceil(n / BLOCO_LIMITES.pontosPorParte);
    for (let p = 0; p < partes; p++) {
      const pontos = p < partes - 1 ? BLOCO_LIMITES.pontosPorParte : n - BLOCO_LIMITES.pontosPorParte * (partes - 1);
      tamanhos.push(BLOCO_FORMATO.cabecalhoBytes + BLOCO_FORMATO.bytesPorPonto * pontos);
    }
  }
  return tamanhos;
}

export async function medirArquivo(e: EntradaMedida): Promise<ResultadoMedida> {
  if (e.bytes > TAMANHO_MAX_BYTES) {
    return recusa("grande", `O arquivo tem ${inteiro(Math.round(e.bytes / 1024 / 1024))} MB e o máximo aceito aqui é ${inteiro(TAMANHO_MAX_BYTES / 1024 / 1024)} MB. Nada foi lido.`);
  }
  if (e.bytes === 0) return recusa("vazio", "O arquivo está vazio. Escolha outro arquivo.");

  const sha = new Sha256();
  let lidos = 0;
  const cabeca = new Uint8Array(CABECA_BYTES);
  let nCabeca = 0;
  let achouLandXml = false;
  const procurar = () => achouLandXml || (achouLandXml = new TextDecoder("latin1").decode(cabeca.subarray(0, nCabeca)).includes("<LandXML"));

  async function* observar(): AsyncGenerator<Uint8Array> {
    for await (const p of e.fluxo) {
      if (e.sinal?.aborted) throw new ErroCancelado();
      sha.update(p);
      lidos += p.length;
      if (nCabeca < CABECA_BYTES) {
        const n = Math.min(CABECA_BYTES - nCabeca, p.length);
        cabeca.set(p.subarray(0, n), nCabeca);
        nCabeca += n;
        if (nCabeca === CABECA_BYTES && !procurar()) throw new ErroNaoLandXml();
      }
      e.aoProgredir?.(lidos);
      yield p;
    }
    if (e.sinal?.aborted) throw new ErroCancelado();
  }

  const blocos = new Map<number, number>();
  let pontosInvalidosFaixa = 0;
  let validos = 0;
  let nMin = Infinity, nMax = -Infinity, eMin = Infinity, eMax = -Infinity, zMin = Infinity, zMax = -Infinity;
  const MAX_ID = BLOCO_LIMITES.indiceMax + 1;

  let contagens: Awaited<ReturnType<typeof lerSuperficiePontos>>;
  try {
    contagens = await lerSuperficiePontos(
      observar(),
      (s) => {
        // Mesma conta do `--dry-run` do comando (sem fuso: a faixa UTM do hemisfério não é conferida aqui).
        for (let i = 0; i < s.pontos.length; i += 3) {
          const n = quantizar(s.pontos[i]);
          const l = quantizar(s.pontos[i + 1]);
          const z = quantizar(s.pontos[i + 2]);
          const { bn, be } = chaveDoBloco(n, l);
          if (foraDoBloco(n, l, z, bn, be)) {
            pontosInvalidosFaixa++;
            continue;
          }
          const chave = bn * MAX_ID + be;
          blocos.set(chave, (blocos.get(chave) ?? 0) + 1);
          validos++;
          nMin = Math.min(nMin, s.pontos[i]); nMax = Math.max(nMax, s.pontos[i]);
          eMin = Math.min(eMin, s.pontos[i + 1]); eMax = Math.max(eMax, s.pontos[i + 1]);
          zMin = Math.min(zMin, s.pontos[i + 2]); zMax = Math.max(zMax, s.pontos[i + 2]);
        }
      },
      { maxPontos: e.tetoArquivo },
    );
  } catch (err) {
    if (err instanceof ErroCancelado) return recusa("cancelado", "Medição cancelada. Nada foi gravado.");
    if (err instanceof ErroLimitePontos) {
      return recusa("teto_arquivo", `O arquivo tem mais de ${inteiro(e.tetoArquivo)} pontos, que é o teto por arquivo deste cliente. A leitura parou. Nada foi gravado.`);
    }
    if (err instanceof ErroNaoLandXml || (!procurar() && lidos > 0)) {
      return recusa("nao_landxml", "Este arquivo não parece ser um LandXML (não tem o cabeçalho <LandXML>). Escolha o arquivo de terreno em LandXML.");
    }
    const texto = err instanceof Error ? err.message : String(err);
    if (texto.startsWith("arquivo incompleto")) {
      return recusa("cortado", "O arquivo está incompleto: termina antes do fim do LandXML, como se a cópia tivesse sido interrompida. Copie o arquivo de novo.");
    }
    return recusa("ilegivel", "Não foi possível ler o arquivo como LandXML. Confira se ele abre no programa de topografia e tente de novo.");
  }
  if (lidos === 0) return recusa("vazio", "O arquivo está vazio. Escolha outro arquivo.");
  if (contagens.superficies === 0) return recusa("sem_superficie", "O LandXML não tem nenhuma superfície (<Surface>) para medir.");

  const tamanhos = tamanhosDasPartes(blocos);
  const lotes = partirEmLotes(tamanhos, LOTE_LIMITES);
  const invalidos = contagens.pontosInvalidos + pontosInvalidosFaixa;
  const cabeNoArquivo = contagens.pontosLidos <= e.tetoArquivo;
  const cabeNoCliente = validos <= e.restanteCliente;
  const recusas: string[] = [];
  if (invalidos > 0) {
    recusas.push(`${inteiro(invalidos)} ${plural(invalidos, "ponto inválido", "pontos inválidos")} (não numérico, fora dos blocos ou com cota fora do limite): a carga não gravaria nada.`);
  }
  if (!cabeNoCliente) {
    recusas.push(`Os ${inteiro(validos)} pontos passam do que resta do teto do cliente (${inteiro(Math.max(0, e.restanteCliente))} pontos). O banco recusaria o arquivo.`);
  }
  const faixa = (min: number, max: number): Faixa | null => (validos === 0 ? null : { min, max });
  return {
    ok: true,
    relatorio: {
      nome: e.nome,
      bytes: lidos,
      sha256: sha.digestHex(),
      superficies: contagens.superficies,
      pontos: contagens.pontosLidos,
      pontosTotal: contagens.pontosLidos + contagens.pontosInvalidos,
      pontosInvalidos: invalidos,
      norte: faixa(nMin, nMax),
      leste: faixa(eMin, eMax),
      cota: faixa(zMin, zMax),
      blocos: blocos.size,
      partes: tamanhos.length,
      lotes: lotes.length,
      bytesDeBloco: tamanhos.reduce((s, t) => s + t, 0),
      tetoArquivo: e.tetoArquivo,
      restanteCliente: e.restanteCliente,
      cabeNoArquivo,
      cabeNoCliente,
      recusas,
    },
  };
}
