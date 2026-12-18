// Leitor de fluxo (pedaço a pedaço) da superfície TIN de um LandXML, só para os elementos <P> e <F>.
// Arquivo de superfície real passa de 250 MB e não cabe numa string: aqui só se guarda o que fica perto do eixo.
// Fica fora de `lib/domain/` porque trata de arquivo. Sem biblioteca de terceiro.
//
// LandXML 1.2: <Pnts><P id="1">Norte Leste Cota</P>…</Pnts> e <Faces><F>id1 id2 id3</F>…</Faces>;
// <F i="1"> é face invisível (fora). Cada <Surface> tem a sua própria numeração de pontos.

export interface PontoPlano {
  n: number;
  e: number;
}

export interface SuperficieLida {
  /** 9 números por triângulo guardado: n1 e1 z1 n2 e2 z2 n3 e3 z3. Vetor tipado: 8 bytes por número, sem o estouro de `number[]` com dezenas de milhões. */
  triangulos: Float64Array;
  superficies: number;
  pontosLidos: number;
  pontosGuardados: number;
  pontosInvalidos: number;
  facesLidas: number;
  facesGuardadas: number;
  facesInvisiveis: number;
  /** Faces com algum ponto fora da faixa (ou desconhecido) e por isso descartadas. */
  facesSemPonto: number;
  facesInvalidas: number;
}

export interface OpcoesFluxo {
  /** Teto (bytes) de texto pendente sem fechar a tag. Padrão 16 MB. */
  limiteTagBytes?: number;
}

type Pedaco = string | Uint8Array;

const LIMITE_TAG_PADRAO = 16 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Faixa em volta do eixo
// ---------------------------------------------------------------------------

function distanciaAoSegmento(n: number, e: number, n1: number, e1: number, n2: number, e2: number): number {
  const dn = n2 - n1;
  const de = e2 - e1;
  const c2 = dn * dn + de * de;
  let t = c2 > 0 ? ((n - n1) * dn + (e - e1) * de) / c2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(n - (n1 + t * dn), e - (e1 + t * de));
}

/**
 * Função (n, e) → "está a até `faixaM` do eixo?". O eixo é uma lista de polilinhas (uma por alinhamento);
 * a distância é medida até o segmento, não só até o vértice. Grade de células de `faixaM` para não testar todos os segmentos.
 */
export function criarFiltroFaixa(polilinhas: ReadonlyArray<ReadonlyArray<PontoPlano>>, faixaM: number): (n: number, e: number) => boolean {
  const cel = Math.max(faixaM, 1);
  let nMin = Infinity;
  let eMin = Infinity;
  for (const pl of polilinhas) {
    for (const p of pl) {
      nMin = Math.min(nMin, p.n);
      eMin = Math.min(eMin, p.e);
    }
  }
  if (!Number.isFinite(nMin)) return () => false;
  const n0 = nMin - faixaM - cel;
  const e0 = eMin - faixaM - cel;
  const K = 1 << 22;
  const grade = new Map<number, number[]>();
  const seg: number[] = []; // n1 e1 n2 e2 por segmento
  for (const pl of polilinhas) {
    for (let i = 0; i < Math.max(pl.length - 1, pl.length === 1 ? 1 : 0); i++) {
      const a = pl[i];
      const b = pl[Math.min(i + 1, pl.length - 1)];
      const id = seg.length / 4;
      seg.push(a.n, a.e, b.n, b.e);
      const l0 = Math.floor((Math.min(a.n, b.n) - faixaM - n0) / cel);
      const l1 = Math.floor((Math.max(a.n, b.n) + faixaM - n0) / cel);
      const c0 = Math.floor((Math.min(a.e, b.e) - faixaM - e0) / cel);
      const c1 = Math.floor((Math.max(a.e, b.e) + faixaM - e0) / cel);
      for (let c = c0; c <= c1; c++) {
        for (let l = l0; l <= l1; l++) {
          const k = c * K + l;
          const lista = grade.get(k);
          if (lista) lista.push(id);
          else grade.set(k, [id]);
        }
      }
    }
  }
  return (n, e) => {
    const lista = grade.get(Math.floor((e - e0) / cel) * K + Math.floor((n - n0) / cel));
    if (!lista) return false;
    for (const id of lista) {
      const b = id * 4;
      if (distanciaAoSegmento(n, e, seg[b], seg[b + 1], seg[b + 2], seg[b + 3]) <= faixaM) return true;
    }
    return false;
  };
}

// ---------------------------------------------------------------------------
// Leitura em fluxo
// ---------------------------------------------------------------------------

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

/** Fim (posição do ">") da tag que abre em `lt`, ou -1 se ainda não chegou. Respeita ">" dentro de aspas. */
function fimDaTag(buf: string, lt: number, simples: boolean): number {
  let de = lt + 1;
  for (;;) {
    const gt = buf.indexOf(">", de);
    if (gt < 0) return -1;
    if (simples) return gt;
    const trecho = buf.slice(lt, gt);
    const dq = trecho.split('"').length - 1;
    const sq = trecho.split("'").length - 1;
    if (dq % 2 === 0 && sq % 2 === 0) return gt;
    de = gt + 1;
  }
}

export async function lerSuperficieEmFluxo(
  fluxo: AsyncIterable<Pedaco>,
  dentro: (n: number, e: number) => boolean,
  opcoes: OpcoesFluxo = {},
): Promise<SuperficieLida> {
  const limite = opcoes.limiteTagBytes ?? LIMITE_TAG_PADRAO;
  // Triângulos num vetor tipado que cresce por blocos (×1,5); no fim é aparado ao tamanho usado.
  let tri = new Float64Array(9 * 1024);
  let usados = 0;
  const r: SuperficieLida = {
    triangulos: tri,
    superficies: 0,
    pontosLidos: 0,
    pontosGuardados: 0,
    pontosInvalidos: 0,
    facesLidas: 0,
    facesGuardadas: 0,
    facesInvisiveis: 0,
    facesSemPonto: 0,
    facesInvalidas: 0,
  };
  // Pontos guardados da <Surface> atual: id → posição em pn/pe/pz.
  let ids = new Map<string, number>();
  let pn: number[] = [];
  let pe: number[] = [];
  let pz: number[] = [];

  const ponto = (tag: string, texto: string) => {
    const id = atributo(tag, "id");
    const partes = texto.trim().split(/\s+/);
    const n = Number(partes[0]);
    const e = Number(partes[1]);
    const z = Number(partes[2]);
    if (id === null || partes.length < 3 || !Number.isFinite(n) || !Number.isFinite(e) || !Number.isFinite(z)) {
      r.pontosInvalidos++;
      return;
    }
    r.pontosLidos++;
    if (!dentro(n, e)) return;
    ids.set(id.trim(), pn.length);
    pn.push(n);
    pe.push(e);
    pz.push(z);
    r.pontosGuardados++;
  };

  const face = (tag: string, texto: string) => {
    r.facesLidas++;
    if (atributo(tag, "i") === "1") {
      r.facesInvisiveis++;
      return;
    }
    const partes = texto.trim().split(/\s+/);
    if (partes.length < 3) {
      r.facesInvalidas++;
      return;
    }
    const a = ids.get(partes[0]);
    const b = ids.get(partes[1]);
    const c = ids.get(partes[2]);
    if (a === undefined || b === undefined || c === undefined) {
      r.facesSemPonto++;
      return;
    }
    if (usados + 9 > tri.length) {
      const maior = new Float64Array(Math.ceil((tri.length * 1.5) / 9) * 9);
      maior.set(tri);
      tri = maior;
    }
    tri[usados] = pn[a]; tri[usados + 1] = pe[a]; tri[usados + 2] = pz[a];
    tri[usados + 3] = pn[b]; tri[usados + 4] = pe[b]; tri[usados + 5] = pz[b];
    tri[usados + 6] = pn[c]; tri[usados + 7] = pe[c]; tri[usados + 8] = pz[c];
    usados += 9;
    r.facesGuardadas++;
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
      const gt = fimDaTag(buf, lt, ehP || ehF || c1 === 47 /* fechamento */);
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
      if (c1 === 83 /* S */ && buf.startsWith("Surface", lt + 1)) {
        const dep = buf.charCodeAt(lt + 8);
        if (Number.isNaN(dep) || eEspaco(dep) || dep === 62 || dep === 47) {
          r.superficies++;
          ids = new Map();
          pn = [];
          pe = [];
          pz = [];
        }
      }
      pos = gt + 1;
    }
  };

  const decodificador = new TextDecoder("utf-8");
  let resto = "";
  for await (const pedaco of fluxo) {
    resto += typeof pedaco === "string" ? pedaco : decodificador.decode(pedaco, { stream: true });
    resto = processar(resto);
    if (resto.length > limite) {
      throw new Error(`tag sem fim: mais de ${limite} bytes seguidos sem fechar um elemento (arquivo não parece LandXML)`);
    }
  }
  resto += decodificador.decode();
  processar(resto);
  // `slice` copia só o usado; assim a sobra do último crescimento não fica retida pelo índice.
  r.triangulos = usados === tri.length ? tri : tri.slice(0, usados);
  return r;
}
