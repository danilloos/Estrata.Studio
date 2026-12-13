import { Fragment, type ReactNode } from "react";

/**
 * TextoLegal — renderiza o texto das páginas públicas /privacidade e /termos (T-259).
 *
 * O texto vive em `lib/lgpd/textos/*.ts` num subconjunto mínimo de Markdown, para o jurídico revisar sem
 * ler JSX: `## ` / `### ` título (sufixo `{#id}` vira âncora), `- ` lista, `1. ` lista numerada, linhas com
 * `|` tabela (1ª linha = cabeçalho, 2ª = `|---|`), `---` régua, `**negrito**`, linha em branco separa parágrafos.
 * Só gera elementos React (nada de HTML cru), então o texto nunca vira HTML executável.
 */

type Bloco =
  | { tipo: "h2" | "h3"; texto: string; id?: string }
  | { tipo: "p"; texto: string }
  | { tipo: "ul" | "ol"; itens: string[] }
  | { tipo: "tabela"; cabecalho: string[]; linhas: string[][] }
  | { tipo: "hr" };

const ehTabela = (l: string) => l.trimStart().startsWith("|");
const celulas = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

export function parseTextoLegal(fonte: string): Bloco[] {
  const linhas = fonte.split("\n");
  const blocos: Bloco[] = [];
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i];
    if (l.trim() === "") { i++; continue; }
    if (l.trim() === "---") { blocos.push({ tipo: "hr" }); i++; continue; }
    const t = /^(#{2,3}) (.+?)(?:\s*\{#([\w-]+)\})?$/.exec(l);
    if (t) {
      blocos.push({ tipo: t[1].length === 2 ? "h2" : "h3", texto: t[2], id: t[3] });
      i++;
      continue;
    }
    if (ehTabela(l)) {
      const grupo: string[] = [];
      while (i < linhas.length && ehTabela(linhas[i])) grupo.push(linhas[i++]);
      blocos.push({ tipo: "tabela", cabecalho: celulas(grupo[0]), linhas: grupo.slice(2).map(celulas) });
      continue;
    }
    if (/^- /.test(l) || /^\d+\. /.test(l)) {
      const ordenada = /^\d+\. /.test(l);
      const re = ordenada ? /^\d+\. / : /^- /;
      const itens: string[] = [];
      while (i < linhas.length && re.test(linhas[i])) itens.push(linhas[i++].replace(re, ""));
      blocos.push({ tipo: ordenada ? "ol" : "ul", itens });
      continue;
    }
    const par: string[] = [];
    while (i < linhas.length && linhas[i].trim() !== "" && !ehTabela(linhas[i]) && !/^(#{2,3} |- |\d+\. |---$)/.test(linhas[i])) {
      par.push(linhas[i++].trim());
    }
    blocos.push({ tipo: "p", texto: par.join(" ") });
  }
  return blocos;
}

function Inline({ texto }: { texto: string }): ReactNode {
  return texto.split(/(\*\*[^*]+\*\*)/g).map((parte, k) =>
    parte.startsWith("**") && parte.endsWith("**") ? <strong key={k}>{parte.slice(2, -2)}</strong> : <Fragment key={k}>{parte}</Fragment>
  );
}

export function TextoLegal({ fonte }: { fonte: string }) {
  const blocos = parseTextoLegal(fonte);
  return (
    <div className="space-y-3 text-app-body text-forest-ink leading-relaxed" data-texto-legal>
      {blocos.map((b, k) => {
        switch (b.tipo) {
          case "h2":
            return <h2 key={k} id={b.id} className="pt-4 font-display text-app-h2 text-forest-ink scroll-mt-4"><Inline texto={b.texto} /></h2>;
          case "h3":
            return <h3 key={k} id={b.id} className="pt-2 font-display text-app-card text-forest-ink scroll-mt-4"><Inline texto={b.texto} /></h3>;
          case "p":
            return <p key={k}><Inline texto={b.texto} /></p>;
          case "hr":
            return <hr key={k} className="border-data" />;
          case "ul":
            return <ul key={k} className="list-disc pl-5 space-y-1">{b.itens.map((x, j) => <li key={j}><Inline texto={x} /></li>)}</ul>;
          case "ol":
            return <ol key={k} className="list-decimal pl-5 space-y-1">{b.itens.map((x, j) => <li key={j}><Inline texto={x} /></li>)}</ol>;
          case "tabela":
            return (
              <div key={k} className="overflow-x-auto">
                <table className="w-full text-left text-app-label border border-data">
                  <thead className="bg-parchment">
                    <tr>{b.cabecalho.map((c, j) => <th key={j} className="px-3 py-2 font-semibold border-b border-data"><Inline texto={c} /></th>)}</tr>
                  </thead>
                  <tbody>
                    {b.linhas.map((r, j) => (
                      <tr key={j} className="align-top">
                        {r.map((c, n) => <td key={n} className="px-3 py-2 border-t border-data"><Inline texto={c} /></td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
