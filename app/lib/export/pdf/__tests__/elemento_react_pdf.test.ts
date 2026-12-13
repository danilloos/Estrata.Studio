/**
 * `paraElementoDoReactPdf` (T-200).
 *
 * No runtime do Next 15 a rota de export recebe elementos do React 19
 * embutido (`react.transitional.element`, `ref` dentro de `props`), e o
 * `@react-pdf/renderer` reconcilia com o React 18 do projeto, que os recusa
 * (erro #31). No vitest tudo é React 18, então os smoke tests de `renderPdf`
 * nunca viram a falha — aqui o elemento do React 19 é montado à mão.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { paraElementoDoReactPdf } from "../render";

const REACT_18 = Symbol.for("react.element");
const REACT_19 = Symbol.for("react.transitional.element");

/** Elemento no formato do React 19 (o que o Next entrega na rota). */
function el19(type: unknown, props: Record<string, unknown> = {}, key: string | null = null) {
  return { $$typeof: REACT_19, type, key, props, _owner: null, _store: {} };
}

type El18 = {
  $$typeof: symbol;
  type: unknown;
  key: unknown;
  ref: unknown;
  props: Record<string, unknown>;
};

describe("paraElementoDoReactPdf", () => {
  it("troca a marca do React 19 pela do React 18 em toda a árvore", () => {
    const arvore = el19("DOCUMENT", {
      children: el19("PAGE", { size: "A4", children: [el19("TEXT", { children: "a" }, "k1"), "solto", 7] }),
    });

    const doc = paraElementoDoReactPdf(arvore) as El18;
    const page = doc.props.children as El18;
    const [texto, solto, numero] = page.props.children as [El18, string, number];

    expect(doc.$$typeof).toBe(REACT_18);
    expect(page.$$typeof).toBe(REACT_18);
    expect(page.props.size).toBe("A4");
    expect(texto.$$typeof).toBe(REACT_18);
    expect(texto.key).toBe("k1");
    expect(texto.props.children).toBe("a");
    expect(solto).toBe("solto");
    expect(numero).toBe(7);
  });

  it("resolve componentes de função (o reconciliador os chamaria e receberia React 19 de novo)", () => {
    const Linha = ({ rotulo }: { rotulo: string }) => el19("TEXT", { children: rotulo });
    const saida = paraElementoDoReactPdf(el19("VIEW", { children: el19(Linha, { rotulo: "Massa" }) })) as El18;
    const texto = saida.props.children as El18;

    expect(texto.type).toBe("TEXT");
    expect(texto.$$typeof).toBe(REACT_18);
    expect(texto.props.children).toBe("Massa");
  });

  it("leva `ref` de dentro de props (React 19) para o campo do elemento (React 18)", () => {
    const ref = { current: null };
    const saida = paraElementoDoReactPdf(el19("VIEW", { ref, wrap: false })) as El18;
    expect(saida.ref).toBe(ref);
    expect(saida.props).toEqual({ wrap: false });
  });

  it("null, false e texto passam direto", () => {
    expect(paraElementoDoReactPdf(null)).toBeNull();
    expect(paraElementoDoReactPdf(false)).toBe(false);
    expect(paraElementoDoReactPdf("x")).toBe("x");
  });

  // Guarda: a conversão só faz sentido enquanto o `react` do projeto (o que o
  // react-pdf usa) for 18. Ao subir para React 19, REMOVER
  // `paraElementoDoReactPdf` — o reconciliador do 19 recusa a marca do 18.
  it("o React do projeto ainda é 18 (ao subir para 19, remover a conversão)", () => {
    const versao = createRequire(import.meta.url)("react/package.json").version as string;
    expect(versao.startsWith("18.")).toBe(true);
  });
});
