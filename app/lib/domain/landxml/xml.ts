// Leitor XML mínimo, só do que o LandXML do Civil 3D precisa (arquivo gerado por máquina,
// bem formado): elementos, atributos, texto. Ignora prólogo, comentários, CDATA e DOCTYPE.
// Sem biblioteca de terceiro (decisão da coordenação; trocar depois se o formato variar).

export interface NoXml {
  /** Nome local (sem prefixo de namespace). */
  nome: string;
  attrs: Record<string, string>;
  filhos: NoXml[];
  /** Texto direto do elemento, já com as entidades decodificadas e sem espaços nas pontas. */
  texto: string;
}

const ENTIDADES: Record<string, string> = { quot: '"', amp: "&", lt: "<", gt: ">", apos: "'" };

export function decodificarEntidades(s: string): string {
  if (s.indexOf("&") < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (todo, e: string) => {
    if (e[0] === "#") {
      const cod = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cod) ? String.fromCodePoint(cod) : todo;
    }
    return ENTIDADES[e] ?? todo;
  });
}

// Comentário, CDATA, instrução <?...?>, <!DOCTYPE ...> ou tag (abertura, fechamento, vazia).
// O miolo da tag aceita ">" dentro de aspas (o WKT do sistema de coordenadas é um atributo longo).
const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![A-Za-z][^>]*>|<(\/?)([A-Za-z_][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
const ATRIBUTO = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function nomeLocal(n: string): string {
  const i = n.indexOf(":");
  return i < 0 ? n : n.slice(i + 1);
}

function lerAtributos(trecho: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (trecho.indexOf("=") < 0) return attrs;
  ATRIBUTO.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATRIBUTO.exec(trecho)) !== null) {
    attrs[nomeLocal(m[1])] = decodificarEntidades(m[2] ?? m[3] ?? "");
  }
  return attrs;
}

/** Devolve o elemento raiz. Lança Error("XML malformado: ...") se as tags não fecharem em ordem. */
export function lerXml(texto: string): NoXml {
  const pilha: NoXml[] = [];
  let raiz: NoXml | null = null;
  let pos = 0;
  const re = new RegExp(TOKEN.source, "g");
  let m: RegExpExecArray | null;

  const juntarTexto = (ate: number) => {
    const topo = pilha[pilha.length - 1];
    if (!topo || ate <= pos) return;
    const t = decodificarEntidades(texto.slice(pos, ate).trim());
    if (t) topo.texto = topo.texto ? `${topo.texto} ${t}` : t;
  };

  while ((m = re.exec(texto)) !== null) {
    juntarTexto(m.index);
    pos = m.index + m[0].length;
    const nome = m[2];
    if (nome === undefined) continue; // comentário, CDATA, prólogo
    const local = nomeLocal(nome);
    if (m[1] === "/") {
      const topo = pilha.pop();
      if (!topo || topo.nome !== local) {
        throw new Error(`XML malformado: fechamento </${local}> inesperado`);
      }
      continue;
    }
    const no: NoXml = { nome: local, attrs: lerAtributos(m[3]), filhos: [], texto: "" };
    const pai = pilha[pilha.length - 1];
    if (pai) pai.filhos.push(no);
    else if (!raiz) raiz = no;
    if (m[4] !== "/") pilha.push(no);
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
