"use client";

import { AlertaIcon } from "@/components/icons/sinais";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { proximoCaminhoSeguro } from "@/lib/domain/obra/escolha";
import { loginIndisponivelRecente, MSG_SERVICO_INDISPONIVEL } from "@/lib/neon/login-indisponivel";
import { MOTIVO_INATIVIDADE, MSG_SESSAO_EXPIRADA } from "@/lib/session-timeout";
import { TentarDeNovoIcon } from "@/components/icons/acao";

/**
 * Endereço do login que, depois de entrar, leva de volta à tela de origem.
 * O destino passa por `proximoCaminhoSeguro` (o mesmo saneamento do login):
 * só caminho interno do app; qualquer outra coisa vira /home.
 */
export function urlLoginDeVolta(caminho: string, busca: string): string {
  const next = proximoCaminhoSeguro(`${caminho}${busca}`);
  return `/login?motivo=${MOTIVO_INATIVIDADE}&next=${encodeURIComponent(next)}`;
}

/**
 * Aviso persistente para qualquer tela autenticada quando uma Server Action recebe resposta inesperada do servidor.
 * São duas causas com o mesmo erro genérico do Next, e o aviso diz qual:
 *  - sessão expirada (padrão): botão "Entrar de novo";
 *  - serviço de login fora do ar: o servidor deixou um cookie curto (`lib/neon/login-indisponivel`); a mensagem é
 *    "Serviço indisponível por instantes. Seus dados não foram enviados; tente de novo." e o botão "Tentar de novo"
 *    fecha o aviso (`aoFechar`) para a pessoa reenviar o que está na tela; sem `aoFechar` (tela já trocada pela
 *    fronteira de erro), recarrega a página.
 * Não fecha sozinho e não mexe na tela de baixo: o que a pessoa digitou fica onde está. Anunciado por leitor de tela
 * (`role="alert"`: fica `alert` e não `alertdialog` porque não é um diálogo que o app abre e fecha). O foco vai para o
 * botão e fica preso nele enquanto o aviso existe. Consequência: só com o teclado não dá para entrar nos campos do
 * painel de trás (para copiar o que digitou); com o mouse o texto segue visível e selecionável, e o painel rola.
 */
export function AvisoSessaoExpirada({ aoFechar }: { aoFechar?: () => void } = {}) {
  const ref = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<(HTMLAnchorElement & HTMLButtonElement) | null>(null);
  const [pronto, setPronto] = useState(false);
  const [indisponivel, setIndisponivel] = useState(false);

  // O aviso vai para o `body` (portal), fora de qualquer painel, e usa a camada
  // declarada `--z-aviso-sessao` (topo da escala em globals.css).
  useEffect(() => {
    setIndisponivel(loginIndisponivelRecente(document.cookie));
    setPronto(true);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!pronto || !el) return;
    // Um diálogo modal do Radix (FormPanel, Dialog) prende o foco, trata clique/foco fora como
    // "fechar" e põe `pointer-events: none` no body. Estes eventos param no aviso, antes de
    // chegar aos ouvintes do diálogo no `document`: o painel não fecha (o digitado fica) e não
    // puxa o foco de volta. O `blur()` antes evita o `focusout` com destino fora do painel, que
    // a armadilha de foco desfaz.
    const parar = (e: Event) => e.stopPropagation();
    const eventos = ["pointerdown", "mousedown", "touchstart", "focusin"] as const;
    for (const ev of eventos) el.addEventListener(ev, parar);

    const botao = botaoRef.current;
    const irParaBotao = () => {
      if (!botao || document.activeElement === botao) return;
      // `blur()` antes: o `focusout` com destino fora do painel é o que a armadilha de foco desfaz.
      (document.activeElement as HTMLElement | null)?.blur?.();
      botao.focus();
    };
    irParaBotao();

    // Teclado: o aviso tem um só elemento acionável e prende o foco nele. Tab e Shift+Tab (de
    // qualquer ponto da tela, inclusive de dentro do painel) voltam ao botão. Esc NUNCA chega ao painel de trás,
    // de onde estiver o foco (fecharia o painel e perderia o digitado). Enter fora do aviso também não chega
    // (reenviaria o formulário); no botão do aviso o Enter segue valendo. Registrado na fase de captura da `window`,
    // antes do Radix, que ouve o `document`. Espaço no botão ativa o link (um <a> só reage a Enter).
    const aoTeclar = (e: KeyboardEvent) => {
      const dentro = e.target instanceof Node && el.contains(e.target);
      if (e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        irParaBotao();
      } else if (e.key === "Escape" || (!dentro && e.key === "Enter")) {
        e.preventDefault();
        e.stopPropagation();
      } else if (dentro && e.key === " " && e.target === botao && botao instanceof HTMLAnchorElement) {
        e.preventDefault();
        botao.click();
      }
    };
    window.addEventListener("keydown", aoTeclar, true);
    return () => {
      for (const ev of eventos) el.removeEventListener(ev, parar);
      window.removeEventListener("keydown", aoTeclar, true);
    };
  }, [pronto]);

  if (!pronto) return null;

  return createPortal(
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      data-testid="aviso-sessao-expirada"
      style={{ pointerEvents: "auto" }}
      className="camada-aviso-sessao fixed inset-x-0 top-0 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-status-warn-dot bg-status-warn-bg px-4 py-3 text-status-warn-text shadow-md"
    >
      <span aria-hidden="true" data-testid="aviso-sessao-icone" className="flex-none">
        <AlertaIcon />
      </span>
      {indisponivel ? (
        <>
          <div className="min-w-0 flex-1">
            <p className="text-app-body font-semibold">Serviço indisponível</p>
            <p className="text-app-body">{MSG_SERVICO_INDISPONIVEL}</p>
          </div>
          <button
            ref={botaoRef}
            type="button"
            className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap"
            onClick={() => (aoFechar ? aoFechar() : window.location.reload())}
          >
            <TentarDeNovoIcon width={20} height={20} />
            Tentar de novo
          </button>
        </>
      ) : (
        <>
          <div className="min-w-0 flex-1">
            <p className="text-app-body font-semibold">Sessão expirada</p>
            <p className="text-app-body">
              {MSG_SESSAO_EXPIRADA} O que você digitou nesta tela não foi salvo.
            </p>
          </div>
          <a
            ref={botaoRef}
            href={typeof window === "undefined" ? urlLoginDeVolta("/home", "") : urlLoginDeVolta(window.location.pathname, window.location.search)}
            className="btn btn-fill btn-sm"
          >
            Entrar de novo
          </a>
        </>
      )}
    </div>,
    document.body,
  );
}
