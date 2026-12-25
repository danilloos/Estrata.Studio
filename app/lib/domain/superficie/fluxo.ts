// Leitor de fluxo (pedaço a pedaço) COMPLETO das superfícies TIN de um LandXML: todo ponto <P> e toda face <F> visível, sem filtro de faixa.
// Arquivo de levantamento passa de 250 MB e não cabe numa string. Cada <Surface> é entregue a quem chama assim que fecha e
// solta da memória em seguida: o pico segue a maior <Surface>, não a soma. Por ponto: 24 bytes (norte, leste, cota);
// por face: 12 bytes (3 posições de ponto). Puro: recebe texto ou bytes (sem Node), serve ao comando e ao navegador. Sem biblioteca de terceiro.
// Dois modos: `lerSuperficieCompleta` (pontos e faces, como o comando sempre leu) e `lerSuperficiePontos` (só pontos: não guarda
// as faces nem o mapa de ids, que é o que mais pesa na memória; conta faces lidas e invisíveis, o resto das contagens de face vem `null`).
//
// LandXML 1.2: <Pnts><P id="1">Norte Leste Cota</P>…</Pnts> e <Faces><F>id1 id2 id3</F>…</Faces>; <F i="1"> é face invisível (fora).
// Cada <Surface> tem a sua própria numeração de pontos. O analisador de tags é o de `topografia-fluxo.ts`, copiado porque lá
// ele não é exportado e aquele arquivo não é desta fatia.

export interface SuperficieEmMemoria {
  /** 3 números por ponto válido: norte, leste, cota (metros). */
  pontos: Float64Array;
  /** 3 posições por face visível: índice do ponto em `pontos` (0, 1, 2…), não o id do arquivo. */
  faces: Uint32Array;
}

export interface ContagensLeitura {
  superficies: number;
  /** Pontos válidos. */
  pontosLidos: number;
  /** Ponto sem id, sem os 3 números ou com número que não é finito. */
  pontosInvalidos: number;
  facesLidas: number;
  facesInvisiveis: number;
  facesValidas: number;
  /** Face com algum id que não é de ponto válido da mesma <Surface>. */
  facesSemPonto: number;
  /** Face com menos de 3 ids. */
  facesInvalidas: number;
}

/** Contagens do modo só pontos: o que exigiria casar ids de face com ids de ponto não é calculado (`null`). */
export type ContagensSoPontos = Omit<ContagensLeitura, "facesValidas" | "facesSemPonto" | "facesInvalidas"> & {
  facesValidas: null;
  facesSemPonto: null;
  facesInvalidas: null;
};

export interface OpcoesFluxo {
  /** Teto (bytes) de texto pendente sem fechar a tag. Padrão 16 MB. */
  limiteTagBytes?: number;
  /** Aborta (ErroLimitePontos) quando os pontos válidos lidos passam deste número, antes de fechar a <Surface>. Sem teto se faltar. */
  maxPontos?: number;
}

type Pedaco = string | Uint8Array;

const LIMITE_TAG_PADRAO = 16 * 1024 * 1024;

const eEspaco = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;

/** Valor do atributo ` nome="…"` (aspas simples ou duplas) dentro do texto de uma tag; null se não houver. */
function atributo(tag: string, nome: string): string | null {
  const i = tag.indexOf(` ${nome}=`);
  if (i < 0) return null;
  const q = tag.charAt(i + nome.length + 2);
  if (q !== '"' && q !== "'") return null;
  const ini = i + nome.length + 3;
  const fim = tag.indexOf(q, ini);
  return fim < 0 ? null : tag.slice(ini, fim);
}

const erroTagSemFim = (limite: number) => new Error(`tag sem fim: mais de ${limite} bytes seguidos sem fechar um elemento (arquivo não parece LandXML)`);

/**
 * Fim (posição do ">") da tag que abre em `lt`, ou -1 se ainda não chegou. Respeita ">" dentro de aspas.
 * As aspas são contadas de forma incremental (cada caractere é visto uma vez, sem fatiar o texto a cada ">"), e a tag
 * que passa de `limite` bytes sem fechar derruba a leitura dentro do laço, sem esperar o fim do arquivo.
 */
function fimDaTag(buf: string, lt: number, simples: boolean, limite: number): number {
  let de = lt + 1;
  let dq = 0;
  let sq = 0;
  for (;;) {
    const gt = buf.indexOf(">", de);
    if (gt < 0) return -1;
    if (simples) return gt;
    if (gt - lt > limite) throw erroTagSemFim(limite);
    for (let i = de; i < gt; i++) {
      const c = buf.charCodeAt(i);
      if (c === 34) dq++;
      else if (c === 39) sq++;
    }
    if (dq % 2 === 0 && sq % 2 === 0) return gt;
    de = gt + 1;
  }
}

/** A leitura passou do teto de pontos pedido por quem chama (`maxPontos`). */
export class ErroLimitePontos extends Error {
  constructor(readonly limite: number) {
    super(`mais de ${limite} pontos no arquivo`);
  }
}

/** Id numérico vira número (chave de Map bem menor que texto: 2 milhões de pontos); o resto fica texto. */
const chaveDeId = (id: string): string | number => {
  const n = Number(id);
  return Number.isInteger(n) && String(n) === id ? n : id;
};

/** Lê pontos e faces de cada <Surface> (o modo do comando). */
export async function lerSuperficieCompleta(
  fluxo: AsyncIterable<Pedaco>,
  aoFecharSuperficie: (s: SuperficieEmMemoria, indice: number) => void,
  opcoes: OpcoesFluxo = {},
): Promise<ContagensLeitura> {
  return (await ler(fluxo, aoFecharSuperficie, opcoes, false)) as ContagensLeitura;
}

/** Lê só os pontos de cada <Surface>: menos memória, sem faces. */
export async function lerSuperficiePontos(
  fluxo: AsyncIterable<Pedaco>,
  aoFecharSuperficie: (s: { pontos: Float64Array }, indice: number) => void,
  opcoes: OpcoesFluxo = {},
): Promise<ContagensSoPontos> {
  return (await ler(fluxo, (s, i) => aoFecharSuperficie({ pontos: s.pontos }, i), opcoes, true)) as ContagensSoPontos;
}

async function ler(
  fluxo: AsyncIterable<Pedaco>,
  aoFecharSuperficie: (s: SuperficieEmMemoria, indice: number) => void,
  opcoes: OpcoesFluxo,
  soPontos: boolean,
): Promise<ContagensLeitura | ContagensSoPontos> {
  const limite = opcoes.limiteTagBytes ?? LIMITE_TAG_PADRAO;
  const r: ContagensLeitura = {
    superficies: 0,
    pontosLidos: 0,
    pontosInvalidos: 0,
    facesLidas: 0,
    facesInvisiveis: 0,
    facesValidas: 0,
    facesSemPonto: 0,
    facesInvalidas: 0,
  };
  // <Surface> aberta: pontos e faces em vetores tipados que crescem ×1,5; id do arquivo → posição do ponto.
  let aberta = false;
  let pts = new Float64Array(3 * 1024);
  let nPts = 0;
  let fcs = new Uint32Array(soPontos ? 0 : 3 * 1024);
  let nFcs = 0;
  let ids = new Map<string | number, number>();
  // `</LandXML>` visto: sem ele o arquivo foi cortado (cópia interrompida) e não pode ser carregado como se estivesse inteiro.
  let fechouDocumento = false;

  const abrir = () => {
    aberta = true;
    nPts = 0;
    nFcs = 0;
    ids = new Map();
  };
  const fechar = () => {
    if (!aberta) return;
    aberta = false;
    aoFecharSuperficie({ pontos: pts.subarray(0, 3 * nPts), faces: fcs.subarray(0, 3 * nFcs) }, r.superficies - 1);
    ids = new Map();
  };

  const ponto = (tag: string, texto: string) => {
    if (!aberta) return;
    const id = atributo(tag, "id");
    const partes = texto.trim().split(/\s+/);
    const n = Number(partes[0]);
    const e = Number(partes[1]);
    const z = Number(partes[2]);
    if (id === null || partes.length < 3 || !Number.isFinite(n) || !Number.isFinite(e) || !Number.isFinite(z)) {
      r.pontosInvalidos++;
      return;
    }
    if (3 * nPts + 3 > pts.length) {
      const maior = new Float64Array(Math.ceil((pts.length * 1.5) / 3) * 3);
      maior.set(pts);
      pts = maior;
    }
    pts[3 * nPts] = n;
    pts[3 * nPts + 1] = e;
    pts[3 * nPts + 2] = z;
    if (soPontos) nPts++;
    else ids.set(chaveDeId(id.trim()), nPts++);
    r.pontosLidos++;
    if (opcoes.maxPontos !== undefined && r.pontosLidos > opcoes.maxPontos) throw new ErroLimitePontos(opcoes.maxPontos);
  };

  const face = (tag: string, texto: string) => {
    if (!aberta) return;
    r.facesLidas++;
    if (atributo(tag, "i") === "1") {
      r.facesInvisiveis++;
      return;
    }
    if (soPontos) return;
    const partes = texto.trim().split(/\s+/);
    if (partes.length < 3) {
      r.facesInvalidas++;
      return;
    }
    const a = ids.get(chaveDeId(partes[0]));
    const b = ids.get(chaveDeId(partes[1]));
    const c = ids.get(chaveDeId(partes[2]));
    if (a === undefined || b === undefined || c === undefined) {
      r.facesSemPonto++;
      return;
    }
    if (3 * nFcs + 3 > fcs.length) {
      const maior = new Uint32Array(Math.ceil((fcs.length * 1.5) / 3) * 3);
      maior.set(fcs);
      fcs = maior;
    }
    fcs[3 * nFcs] = a;
    fcs[3 * nFcs + 1] = b;
    fcs[3 * nFcs + 2] = c;
    nFcs++;
    r.facesValidas++;
  };

  /** Processa o que há em `buf` e devolve o resto (começo de uma tag/texto ainda incompleto). */
  const processar = (buf: string): string => {
    let pos = 0;
    for (;;) {
      const lt = buf.indexOf("<", pos);
      if (lt < 0) return "";
      const c1 = buf.charCodeAt(lt + 1);
      if (Number.isNaN(c1)) return buf.slice(lt);
      if (c1 === 33 /* ! */ || c1 === 63 /* ? */) {
        // comentário, CDATA, DOCTYPE, instrução: pula até o fim
        const fechador = buf.startsWith("<!--", lt) ? "-->" : buf.startsWith("<![CDATA[", lt) ? "]]>" : c1 === 63 ? "?>" : ">";
        const fim = buf.indexOf(fechador, lt + 2);
        if (fim < 0) return buf.slice(lt);
        pos = fim + fechador.length;
        continue;
      }
      const proxima = buf.charCodeAt(lt + 2);
      const ehP = c1 === 80 /* P */ && (Number.isNaN(proxima) || eEspaco(proxima) || proxima === 62 || proxima === 47);
      const ehF = c1 === 70 /* F */ && (Number.isNaN(proxima) || eEspaco(proxima) || proxima === 62 || proxima === 47);
      const gt = fimDaTag(buf, lt, ehP || ehF || c1 === 47 /* fechamento */, limite);
      if (gt < 0) return buf.slice(lt);
      if (ehP || ehF) {
        if (buf.charCodeAt(gt - 1) === 47 /* / */) {
          pos = gt + 1; // <P …/> sem texto
          continue;
        }
        const fim = buf.indexOf("<", gt + 1);
        if (fim < 0) return buf.slice(lt);
        const tag = buf.slice(lt + 1, gt);
        const texto = buf.slice(gt + 1, fim);
        if (ehP) ponto(tag, texto);
        else face(tag, texto);
        pos = fim;
        continue;
      }
      if (buf.startsWith("Surface", lt + 1)) {
        const dep = buf.charCodeAt(lt + 8);
        if (Number.isNaN(dep) || eEspaco(dep) || dep === 62 || dep === 47) {
          fechar();
          r.superficies++;
          abrir();
        }
      } else if (buf.startsWith("/Surface", lt + 1)) {
        fechar();
      } else if (buf.startsWith("/LandXML", lt + 1)) {
        fechouDocumento = true;
      }
      pos = gt + 1;
    }
  };

  const decodificador = new TextDecoder("utf-8");
  let resto = "";
  for await (const pedaco of fluxo) {
    resto += typeof pedaco === "string" ? pedaco : decodificador.decode(pedaco, { stream: true });
    resto = processar(resto);
    if (resto.length > limite) throw erroTagSemFim(limite);
  }
  resto += decodificador.decode();
  const sobra = processar(resto);
  if (aberta || sobra.trim() !== "" || !fechouDocumento) {
    throw new Error("arquivo incompleto ou cortado: o LandXML termina antes de fechar a <Surface> ou o documento (</LandXML>)");
  }
  return soPontos ? { ...r, facesValidas: null, facesSemPonto: null, facesInvalidas: null } : r;
}
