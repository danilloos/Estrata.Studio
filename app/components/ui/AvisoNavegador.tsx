/**
 * Aviso para navegador que não renderiza o CSS do app (Tailwind 4: Chrome/Edge 111,
 * Safari 16.4, Firefox 128). Fica no layout raiz, então vale em toda página, `/login`
 * inclusive.
 *
 * Sem JavaScript e sem CSS moderno: o aviso nasce VISÍVEL, com estilo só em atributo
 * `style` (CSS 2), e uma regra `@supports` o esconde nos navegadores suportados. Quem
 * não entende `@supports` (ou falha a condição) continua vendo o aviso. A CSP já aceita
 * `style-src 'unsafe-inline'` (lib/csp.ts); o `nonce` acompanha para o dia em que ela fechar.
 *
 * Três testes, um por motor, cada um pega o mínimo do Tailwind 4:
 * - `color-mix()`: Chrome/Edge 111, Safari 16.2, Firefox 113 (corta Chrome < 111);
 * - unidade `lh`: Safari 16.4 (Chrome 109, Firefox 120) (corta Safari < 16.4);
 * - `-moz-orient` + sintaxe de cor relativa: só no Firefox, que a ganhou na 128 (corta
 *   Firefox < 128; é o teste que o próprio Tailwind usa para `@property`).
 * Quadro de suporte em TAILWIND4.ajustes.md.
 */
export const ID_AVISO_NAVEGADOR = "aviso-navegador";

const SUPORTADO =
  "(color: color-mix(in oklab, red, blue))" +
  " and (width: 1lh)" +
  " and (not ((-moz-orient: inline) and (not (color: rgb(from red r g b)))))";

export const CSS_ESCONDER_AVISO = `@supports ${SUPORTADO}{#${ID_AVISO_NAVEGADOR}{display:none}}`;

export function AvisoNavegador({ nonce }: { nonce?: string }) {
  return (
    <>
      <style nonce={nonce} dangerouslySetInnerHTML={{ __html: CSS_ESCONDER_AVISO }} />
      <div
        id={ID_AVISO_NAVEGADOR}
        role="alert"
        data-aviso-navegador
        style={{
          padding: "16px",
          background: "#fff3cd",
          color: "#3b2f00",
          borderBottom: "2px solid #b58900",
          fontFamily: "Arial, Helvetica, sans-serif",
          fontSize: "16px",
          lineHeight: "1.4",
          textAlign: "center",
        }}
      >
        <strong>Atualize o navegador para usar o sistema</strong>
        <br />
        Use Chrome ou Edge 111, Safari 16.4 ou Firefox 128 (ou versões mais novas).
      </div>
    </>
  );
}
