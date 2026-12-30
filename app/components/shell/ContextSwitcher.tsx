"use client";

import { SetaIcon, ConfereIcon } from "@/components/icons/sinais";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";

import { EsperaMarca } from "@/components/brand/MarcaEmMovimento";
import { setActiveObraIdAction } from "@/lib/obra/actions";
import { useMenuTeclado } from "@/lib/hooks/useMenuTeclado";
import { CLASSE_ESPERA, esperaProps, useHidratado } from "@/lib/hooks/useHidratado";

/**
 * ContextSwitcher (rework shell 2026-08-23) — seletor cascata
 * Concessão → Obra na topbar, com a logomarca do tenant.
 *
 * Substitui o bloco "Contexto" da sidebar e o breadcrumb de concessão/obra
 * (a informação deixou de ser passiva: agora é o controle de troca de obra,
 * mesma action/cookie do painel `/obras` — `setActiveObraIdAction`
 * valida acesso via listAccessibleObras e redireciona de volta pra rota
 * atual com o cookie novo).
 *
 * Cascata num painel único: concessões como cabeçalhos de grupo (com marca
 * ativa), obras clicáveis com check na ativa. Sem Radix DropdownMenu no
 * repo — dropdown controlado com overlay de fecheio (mesmo molde do
 * MentionTextarea).
 *
 * T-281 G: com `trecho` (obra num trecho homogêneo), a 1ª seção traz as obras do mesmo TH
 * (acessos aninhados na principal) para troca rápida; a lista por concessão fica recolhida
 * em "Todas as obras".
 */

export interface ConcessaoGrupo {
  projetoId: string;
  projetoNome: string;
  ativa: boolean;
  obras: {
    id: string;
    nome: string;
    codigo: string | null;
    ativa: boolean;
    /** Km da 1ª faixa ("BR-116/BA km 231,890–235,100"); distingue obras de mesmo título. */
    km?: string | null;
    /** T-281: obra do tipo acessos; fica fora da lista "Todas as obras". */
    acesso?: boolean;
    /** T-282: acesso sem obra principal e sem trecho homogêneo: obra própria, com a etiqueta "Acesso". */
    acessoAvulso?: boolean;
  }[];
}

/** T-281: obras do mesmo trecho homogêneo (TH) da obra ativa, para a troca rápida. */
export interface TrechoSwitcher {
  codigo: string;
  /** `/obras?concessao&lote&th`: o mapa de escolha já no nível do TH. */
  href: string;
  obras: {
    id: string;
    nome: string;
    km: string | null;
    ativa: boolean;
    acessos: { id: string; nome: string; km: string | null; ativa: boolean; provisoria: boolean }[];
  }[];
  /** T-282: acessos do pacote do trecho (sem obra principal), após as obras do trecho. */
  pacote?: {
    /** "Acessos do TH20" */
    rotulo: string;
    /** `/obras?…&pacote=1`: a escolha já no nível do pacote. */
    href: string;
    acessos: { id: string; nome: string; km: string | null; ativa: boolean; provisoria: boolean }[];
  };
}

/** Segunda linha de um acesso do pacote: "Acesso · km 0,50–0,90 · localização provisória". */
function linhaAcessoPacote(a: { km: string | null; provisoria: boolean }): string {
  return ["Acesso", a.km, a.provisoria ? "localização provisória" : null].filter(Boolean).join(" · ");
}

export interface ContextSwitcherProps {
  concessoes: ConcessaoGrupo[];
  /** Obras do mesmo TH da obra ativa; ausente = menu como antes. */
  trecho?: TrechoSwitcher;
  /** Logo do tenant (bucket público tenant-logos) — opcional. */
  logoUrl: string | null;
  tenantNome: string;
}

const LINHA = "flex w-full min-h-[44px] items-center gap-2 px-3 py-2 text-left text-app-body";

export function ContextSwitcher({
  concessoes,
  trecho,
  logoUrl,
  tenantNome,
}: ContextSwitcherProps) {
  const pathname = usePathname();
  const ids = useId();
  const pronto = useHidratado();
  const [aberto, setAberto] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  useMenuTeclado({ aberto, fechar: () => setAberto(false), menuRef, botaoRef });
  const [todasAbertas, setTodasAbertas] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // Dura até a tela da outra obra aparecer; se a troca falhar, termina sozinha e o menu volta.
  const [trocando, startTransition] = useTransition();

  const concessaoAtiva = concessoes.find((c) => c.ativa);
  const obraAtiva = concessaoAtiva?.obras.find((o) => o.ativa) ?? null;
  // A barra do alto continua montada quando a troca volta para a mesma tela: sem isto o menu ficava aberto e travado.
  useEffect(() => {
    setAberto(false);
    setPendingId(null);
  }, [obraAtiva?.id]);
  // Abre sempre que há obra: com uma só, o painel mostra a obra e o link
  // "Ver obras no mapa" (T-207), que precisa estar ao alcance de todos.
  const temObras = concessoes.some((c) => c.obras.length > 0);
  // T-281 J2: páginas por concessão abrem sem obra escolhida; o menu então só leva ao mapa.
  const semObra = obraAtiva === null;
  const podeAbrir = temObras || semObra;
  const idSecaoTh = `${ids}-th`;
  const idPacote = `${ids}-pacote`;
  const idTodas = `${ids}-todas`;

  function trocar(obraId: string) {
    setPendingId(obraId);
    setErro(null);
    startTransition(async () => {
      try {
        // A action valida acesso (listAccessibleObras), grava o cookie e
        // redirect(pathname) — o Next processa o redirect como navegação.
        const r = await setActiveObraIdAction(obraId, pathname || "/home");
        if (r && !r.ok) {
          setErro(r.error);
          setPendingId(null);
        }
      } catch {
        // NEXT_REDIRECT do redirect() server-side — a navegação já ocorre.
      }
    });
  }

  const sufixo = (id: string) => (
    <>
      {pendingId === id && (
        <span aria-hidden className="shrink-0 text-app-label text-lichen">
          …
        </span>
      )}
    </>
  );

  const listaPorConcessao = concessoes.map((c) => {
    const obras = trecho ? c.obras.filter((o) => !o.acesso) : c.obras;
    return (
      <div key={c.projetoId} data-switcher-grupo={c.projetoId}>
        <div className="px-3 pb-1 pt-2 text-app-label font-semibold text-lichen">
          {c.projetoNome}
        </div>
        <ul>
          {obras.map((o) => {
            const selecionada = o.ativa;
            return (
              <li key={o.id}>
                <button
                  type="button"
                  role="menuitem"
                  disabled={pendingId !== null}
                  onClick={() => trocar(o.id)}
                  data-switcher-obra-option={o.id}
                  className={clsx(
                    LINHA,
                    selecionada
                      ? "bg-accent-50 text-forest-ink font-semibold"
                      : "text-forest-ink hover:bg-parchment"
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block wrap-break-word">{o.nome}</span>
                    {o.acessoAvulso && <span className="block text-app-label font-normal text-lichen">Acesso</span>}
                    {o.km && (
                      <span
                        data-switcher-obra-km
                        className="block truncate text-app-label font-normal text-lichen"
                      >
                        {o.km}
                      </span>
                    )}
                  </span>
                  {o.codigo && (
                    <span className="font-mono text-app-label text-mist shrink-0">
                      {o.codigo}
                    </span>
                  )}
                  {selecionada && (
                    <ConfereIcon className="shrink-0" />
                  )}
                  {sufixo(o.id)}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    );
  });

  return (
    <div className="relative shrink min-w-16 sm:min-w-[5.5rem]" data-context-switcher>
      {trocando &&
        createPortal(<EsperaMarca texto="Abrindo a obra" className="fixed inset-0 z-95 bg-parchment" />, document.body)}
      <button
        ref={botaoRef}
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        aria-haspopup="menu"
        data-context-switcher-button
        {...esperaProps(pronto)}
        className={clsx(
          CLASSE_ESPERA,
          "flex min-h-11 items-center gap-2 rounded-input border border-data bg-paper px-2.5 py-1.5 sm:min-h-0",
          "text-forest-ink hover:bg-parchment transition-colors min-w-0 max-w-full",
          podeAbrir ? "" : "cursor-default"
        )}
        title={
          semObra
            ? "Nenhuma obra escolhida"
            : temObras
            ? "Trocar concessão / obra"
            : `${concessaoAtiva?.projetoNome ?? ""} · ${obraAtiva?.nome ?? ""}`
        }
      >
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl}
            alt=""
            className="hidden h-6 w-6 rounded object-contain shrink-0 sm:block lg:hidden"
            data-context-logo
          />
        ) : (
          <span
            aria-hidden
            className="hidden h-6 w-6 items-center justify-center rounded text-[12px] font-bold text-forest-ink shrink-0 sm:flex lg:hidden"
          >
            {(tenantNome || "P").slice(0, 2).toUpperCase()}
          </span>
        )}
        <span className="flex min-w-0 flex-col items-start leading-tight">
          <span
            className="max-w-[min(160px,100%)] truncate text-app-label text-lichen"
            data-switcher-concessao
            title={concessaoAtiva?.projetoNome ?? tenantNome}
          >
            {concessaoAtiva?.projetoNome ?? tenantNome}
          </span>
          <span
            className="max-w-[min(160px,100%)] truncate text-app-label font-semibold text-forest-ink"
            data-switcher-obra
            title={obraAtiva?.nome ?? "Nenhuma obra escolhida"}
          >
            {obraAtiva?.nome ?? "Nenhuma obra escolhida"}
          </span>
        </span>
        {podeAbrir && (
          <span
            aria-hidden
            className={clsx(
              "ml-1 shrink-0 text-[12px] text-lichen transition-transform",
              aberto ? "rotate-180" : ""
            )}
          >
            <SetaIcon para="baixo" />
          </span>
        )}
      </button>

      {erro && (
        <p
          role="alert"
          className="absolute left-0 top-full z-30 mt-1 rounded border border-status-block-dot bg-status-block-bg px-2 py-1 text-app-label text-status-block-text"
          data-switcher-erro
        >
          {erro}
        </p>
      )}

      {aberto && semObra && (
        <>
          <div aria-hidden className="fixed inset-0 z-20" onClick={() => setAberto(false)} />
          <div
            ref={menuRef}
            data-switcher-menu
            className="fixed inset-x-2 top-14 z-30 mt-1 rounded-card bg-paper elev-lattice px-3 py-2.5 sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:w-[260px]"
          >
            <Link
              href="/obras"
              data-switcher-escolher-obra
              onClick={() => setAberto(false)}
              className="text-app-body text-forest-ink underline"
            >
              Escolher obra no mapa
            </Link>
          </div>
        </>
      )}

      {aberto && temObras && !semObra && (
        <>
          <div
            aria-hidden
            className="fixed inset-0 z-20"
            onClick={() => setAberto(false)}
          />
          <div
            ref={menuRef}
            role="menu"
            aria-label="Trocar concessão ou obra"
            data-switcher-menu
            className="fixed inset-x-2 top-14 z-30 mt-1 max-h-[70vh] overflow-y-auto rounded-card bg-paper elev-lattice py-1.5 sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:w-[300px]"
          >
            {trecho && (
              <>
                <div role="group" aria-labelledby={idSecaoTh} data-switcher-trecho>
                  <div
                    id={idSecaoTh}
                    className="px-3 pb-1 pt-2 text-app-label font-semibold text-lichen"
                  >
                    Obras do mesmo trecho homogêneo ({trecho.codigo})
                  </div>
                  <ul>
                    {trecho.obras.map((o) => (
                      <li key={o.id}>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={pendingId !== null}
                          onClick={() => trocar(o.id)}
                          data-switcher-obra-option={o.id}
                          className={clsx(
                            LINHA,
                            o.ativa
                              ? "bg-accent-50 text-forest-ink font-semibold"
                              : "text-forest-ink hover:bg-parchment"
                          )}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block wrap-break-word">{o.nome}</span>
                            {o.km && (
                              <span
                                data-switcher-obra-km
                                className="block truncate text-app-label font-normal text-lichen"
                              >
                                {o.km}
                              </span>
                            )}
                          </span>
                          {o.ativa && (
                            <ConfereIcon className="shrink-0" />
                          )}
                          {sufixo(o.id)}
                        </button>
                        {o.acessos.length > 0 && (
                          <ul>
                            {o.acessos.map((a) => (
                              <li key={a.id}>
                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={pendingId !== null}
                                  onClick={() => trocar(a.id)}
                                  data-switcher-acesso-option={a.id}
                                  className={clsx(
                                    LINHA,
                                    "pl-8",
                                    a.ativa
                                      ? "bg-accent-50 text-forest-ink font-semibold"
                                      : "text-forest-ink hover:bg-parchment"
                                  )}
                                >
                                  <span className="min-w-0 flex-1">
                                    <span className="block wrap-break-word">{a.nome}</span>
                                    <span className="block truncate text-app-label font-normal text-lichen">
                                      {linhaAcessoPacote(a)}
                                    </span>
                                  </span>
                                  {a.ativa && (
                                    <ConfereIcon className="shrink-0" />
                                  )}
                                  {sufixo(a.id)}
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
                {trecho.pacote && (
                  <div role="group" aria-labelledby={idPacote} data-switcher-pacote>
                    <div
                      id={idPacote}
                      className="px-3 pb-1 pt-2 text-app-label font-semibold text-lichen"
                    >
                      {trecho.pacote.rotulo}
                    </div>
                    <ul>
                      {trecho.pacote.acessos.map((a) => (
                        <li key={a.id}>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={pendingId !== null}
                            onClick={() => trocar(a.id)}
                            data-switcher-acesso-option={a.id}
                            className={clsx(
                              LINHA,
                              a.ativa
                                ? "bg-accent-50 text-forest-ink font-semibold"
                                : "text-forest-ink hover:bg-parchment"
                            )}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block wrap-break-word">{a.nome}</span>
                              <span className="block truncate text-app-label font-normal text-lichen">
                                {linhaAcessoPacote(a)}
                              </span>
                            </span>
                            {a.ativa && (
                              <ConfereIcon className="shrink-0" />
                            )}
                            {sufixo(a.id)}
                          </button>
                        </li>
                      ))}
                    </ul>
                    <div className="px-3 pt-1">
                      <Link
                        href={trecho.pacote.href}
                        data-switcher-ver-pacote
                        onClick={() => setAberto(false)}
                        className="flex min-h-[44px] items-center text-app-body text-forest-ink underline"
                      >
                        Ver os acessos no mapa
                      </Link>
                    </div>
                  </div>
                )}
                <div className="px-3 pt-1">
                  <Link
                    href={trecho.href}
                    data-switcher-outros-trechos
                    onClick={() => setAberto(false)}
                    className="flex min-h-[44px] items-center text-app-body text-forest-ink underline"
                  >
                    Ver outros trechos no mapa
                  </Link>
                </div>
                <div className="mt-1 border-t border-data">
                  <button
                    type="button"
                    aria-expanded={todasAbertas}
                    aria-controls={idTodas}
                    onClick={() => setTodasAbertas((v) => !v)}
                    data-switcher-todas
                    className={clsx(LINHA, "justify-between font-semibold text-forest-ink hover:bg-parchment")}
                  >
                    Todas as obras
                    <span aria-hidden className="text-[12px] text-lichen">
                      <SetaIcon para={todasAbertas ? "cima" : "baixo"} />
                    </span>
                  </button>
                </div>
                <div id={idTodas} hidden={!todasAbertas}>
                  {todasAbertas && listaPorConcessao}
                </div>
              </>
            )}
            {!trecho && listaPorConcessao}
            {!trecho && (
              <div className="mt-1 border-t border-data px-3 pt-2 pb-1">
                <Link
                  href={`/obras?next=${encodeURIComponent(pathname || "/home")}`}
                  data-switcher-ver-obras
                  onClick={() => setAberto(false)}
                  className="text-app-body text-forest-ink underline"
                >
                  Ver obras no mapa
                </Link>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
