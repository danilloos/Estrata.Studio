// Leitor XML mínimo compartilhado (LandXML do Civil 3D e nota fiscal eletrônica): elementos, atributos,
// texto. Ignora prólogo, comentários e CDATA. Sem biblioteca de terceiro.
//
// Varredura linear, feita à mão (sem expressão regular sobre o arquivo inteiro), para que entrada hostil
// não trave o servidor. Nunca expande entidade: só as cinco predefinidas e as referências numéricas.
// Opções de endurecimento: `recusarDoctype` (DOCTYPE e declaração de entidade) e `profundidadeMaxima`.
// O limite de tamanho é de quem chama, que sabe o teto do seu tipo de arquivo.

export interface NoXml {
  /** Nome local (sem prefixo de namespace). */
  nome: string;
  attrs: Record<string, string>;
  filhos: NoXml[];
  /** Texto direto do elemento, já com as entidades decodificadas e sem espaços nas pontas. */
  texto: string;
}

export interface OpcoesXml {
  /** Recusa `<!DOCTYPE ...>` (e, com ele, qualquer `<!ENTITY>`). Padrão: só ignora. */
  recusarDoctype?: boolean;
  /** Recusa elemento aninhado além desta profundidade. Padrão: sem limite. */
  profundidadeMaxima?: number;
}

const ENTIDADES: Record<string, string> = { quot: '"', amp: "&", lt: "<", gt: ">", apos: "'" };

export function decodificarEntidades(s: string): string {
  if (s.indexOf("&") < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (todo, e: string) => {
    if (e[0] === "#") {
      const cod = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cod) && cod >= 0 && cod <= 0x10ffff ? String.fromCodePoint(cod) : todo;
    }
    return ENTIDADES[e] ?? todo;
  });
}

const NOME_TAG = /^(\/?)([A-Za-z_][\w:.-]*)/;
function nomeLocal(n: string): string {
  const i = n.indexOf(":");
  return i < 0 ? n : n.slice(i + 1);
}

const INICIO_NOME = /[A-Za-z_]/;
const CORPO_NOME = /[\w:.-]/;
const ESPACO = /\s/;

/** Atributos `nome="valor"` ou `nome='valor'`, numa única passada (cada posição é olhada uma vez). */
function lerAtributos(trecho: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const n = trecho.length;
  let i = 0;
  while (i < n) {
    if (!INICIO_NOME.test(trecho[i])) {
      i++;
      continue;
    }
    const ini = i;
    while (i < n && CORPO_NOME.test(trecho[i])) i++;
    const nome = trecho.slice(ini, i);
    let j = i;
    while (j < n && ESPACO.test(trecho[j])) j++;
    if (trecho[j] !== "=") continue; // palavra solta: segue depois dela
    j++;
    while (j < n && ESPACO.test(trecho[j])) j++;
    const aspa = trecho[j];
    if (aspa !== '"' && aspa !== "'") {
      i = j;
      continue;
    }
    const f = trecho.indexOf(aspa, j + 1);
    if (f < 0) break; // aspa sem fechamento: nada mais a ler
    attrs[nomeLocal(nome)] = decodificarEntidades(trecho.slice(j + 1, f));
    i = f + 1;
  }
  return attrs;
}

/** Posição do ">" que fecha a tag aberta em `ini`, pulando ">" dentro de aspas (o WKT do LandXML é um atributo longo). */
function fimDaTag(texto: string, ini: number): number {
  let i = ini;
  while (i < texto.length) {
    const c = texto[i];
    if (c === ">") return i;
    if (c === '"' || c === "'") {
      const f = texto.indexOf(c, i + 1);
      if (f < 0) return -1;
      i = f + 1;
    } else i++;
  }
  return -1;
}

/** Devolve o elemento raiz. Lança Error("XML malformado: ...") se as tags não fecharem em ordem. */
export function lerXml(texto: string, opcoes: OpcoesXml = {}): NoXml {
  const pilha: NoXml[] = [];
  let raiz: NoXml | null = null;
  let pos = 0;

  const juntarTexto = (ate: number) => {
    const topo = pilha[pilha.length - 1];
    if (!topo || ate <= pos) return;
    const t = decodificarEntidades(texto.slice(pos, ate).trim());
    if (t) topo.texto = topo.texto ? `${topo.texto} ${t}` : t;
  };

  // Pula um bloco que termina em `fim` (comentário, CDATA, instrução); lança se não terminar.
  const pular = (de: number, abre: number, fim: string, que: string): number => {
    const f = texto.indexOf(fim, de + abre);
    if (f < 0) throw new Error(`XML malformado: ${que} não foi fechado`);
    return f + fim.length;
  };

  let i = texto.indexOf("<");
  while (i >= 0) {
    juntarTexto(i);
    let prox: number;
    if (texto.startsWith("<!--", i)) prox = pular(i, 4, "-->", "comentário");
    else if (texto.startsWith("<![CDATA[", i)) prox = pular(i, 9, "]]>", "CDATA");
    else if (texto.startsWith("<?", i)) prox = pular(i, 2, "?>", "instrução <?");
    else if (texto.startsWith("<!", i)) {
      if (opcoes.recusarDoctype) throw new Error("XML recusado: contém DOCTYPE ou declaração de entidade");
      prox = pular(i, 2, ">", "declaração <!");
    } else {
      const fim = fimDaTag(texto, i + 1);
      if (fim < 0) throw new Error("XML malformado: tag sem fechamento");
      const miolo = texto.slice(i + 1, fim);
      const m = NOME_TAG.exec(miolo);
      if (!m) throw new Error("XML malformado: tag sem nome válido");
      const local = nomeLocal(m[2]);
      if (m[1] === "/") {
        const topo = pilha.pop();
        if (!topo || topo.nome !== local) throw new Error(`XML malformado: fechamento </${local}> inesperado`);
      } else {
        const vazia = miolo.endsWith("/");
        const no: NoXml = { nome: local, attrs: lerAtributos(miolo.slice(m[0].length)), filhos: [], texto: "" };
        const pai = pilha[pilha.length - 1];
        if (pai) pai.filhos.push(no);
        else if (!raiz) raiz = no;
        if (!vazia) {
          pilha.push(no);
          if (opcoes.profundidadeMaxima !== undefined && pilha.length > opcoes.profundidadeMaxima) {
            throw new Error(`XML recusado: profundidade acima de ${opcoes.profundidadeMaxima} níveis`);
          }
        }
      }
      prox = fim + 1;
    }
    pos = prox;
    i = texto.indexOf("<", pos);
  }
  if (pilha.length > 0) throw new Error(`XML malformado: <${pilha[pilha.length - 1].nome}> não foi fechado`);
  if (!raiz) throw new Error("XML malformado: sem elemento raiz");
  return raiz;
}

export function filhos(no: NoXml, nome: string): NoXml[] {
  return no.filhos.filter((f) => f.nome === nome);
}

export function filho(no: NoXml, nome: string): NoXml | undefined {
  return no.filhos.find((f) => f.nome === nome);
}
