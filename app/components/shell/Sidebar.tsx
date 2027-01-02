"use client";

import { SetaIcon } from "@/components/icons/sinais";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import {
  getActiveNavItem,
  menuDoPapel,
  type NavGroupKey,
} from "@/lib/nav";
import { NAV_ICON_BY_HREF } from "@/components/icons/nav";
import { BrandLockup } from "@/components/brand/BrandMark";
import { Logo } from "@/components/obras/MarcaCliente";
import { NOME_PRODUTO } from "@/lib/brand";
import { GRAFISMO_TESTEMUNHO } from "@/lib/marca_desenho";
import { getBuildNumber } from "@/lib/build-info";
import { seloPendentes } from "@/lib/descarga/status";
import { routeProgressStart, useRouteProgress } from "@/lib/hooks/useRouteProgress";
import { useTelaLarga } from "@/components/obras/useTelaLarga";
import { useMovimento } from "./movimento";
import { decideGaveta, GAVETA_LARGURA } from "./gaveta";

/** T-82: persiste quais grupos de nav estão expandidos entre navegações. */
const SIDEBAR_OPEN_GROUPS_KEY = "pavicycle:sidebar-open-groups";

function loadStoredOpenGroups(): NavGroupKey[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SIDEBAR_OPEN_GROUPS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as NavGroupKey[]) : null;
  } catch {
    return null;
  }
}

function saveStoredOpenGroups(groups: NavGroupKey[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      SIDEBAR_OPEN_GROUPS_KEY,
      JSON.stringify(groups)
    );
  } catch {
    // storage indisponível (modo privado etc.) — não bloqueia a navegação
  }
}

export interface SidebarContext {
  /** T-63: count de tarefas abertas+em_andamento atribuídas ao user (badge do nav). */
  tarefasCount: number;
  /** Cliente mostrado no alto da barra (DECISÃO-390); ausente = nome do produto. */
  cliente?: { nome: string; logoUrl: string | null; logoBrancaUrl?: string | null };
  /** T-275: papel do usuário na obra; define o menu. Nulo ou desconhecido = menu do visualizador. */
  papel: string | null;
  /** T-275 M3: mostra os grupos da administração (admin do cliente ou Master). Padrão: não. */
  administra?: boolean;
  /** T-275 M3: mostra o grupo Plataforma (só Master). Padrão: não. */
  plataforma?: boolean;
  /** 0270: pessoa ligada a uma empresa vê "Contratos" mesmo sem papel de gestão. Padrão: não. */
  contratos?: boolean;
  /** 0204: cadastros manuais de aplicação esperando decisão na obra aberta (0 ou ausente = sem selo). */
  aplicacoesPendentes?: number;
}

/** Selo (número + nome para o leitor de tela) de um item do menu; nulo = sem selo. */
function seloDoItem(href: string, context: SidebarContext): { testId: string; texto: string; nome: string } | null {
  if (href === "/minhas-tarefas" && context.tarefasCount > 0) {
    return {
      testId: "nav-badge-tarefas",
      texto: context.tarefasCount > 99 ? "99+" : String(context.tarefasCount),
      nome: `${context.tarefasCount} tarefas ativas`,
    };
  }
  const pendentes = href === "/aplicacoes" ? seloPendentes(context.aplicacoesPendentes ?? 0) : null;
  return pendentes && { testId: "nav-badge-aplicacoes", ...pendentes };
}

/**
 * Sidebar 246px (rework shell 2026-08-23) — SÓ marca do cliente + navegação + assinatura.
 *
 * O bloco "Contexto" (concessão/obra/trecho) e o footer de usuário/logout
 * migraram para a Topbar (ContextSwitcher cascata + menu do usuário) —
 * pedido do usuário: "sidebar deve ter apenas o menu de navegação;
 * informações de contexto deve estar apenas na topbar".
 *
 * Blocos (de cima para baixo):
 * 1. Logo branca do cliente sobre o asfalto; sem ela, a padrão em negativo (DECISÃO-491)
 * 2. Nav-items em grupos colapsáveis (T-82; 7 grupos e menu por papel, T-275), pílula ativa no acento do
 *    tenant (T-86), badge de tarefas (T-63)
 * 3. Assinatura do produto e build number
 *
 * T-65: abaixo de `lg` é DRAWER (abre pelo hambúrguer do Topbar).
 *
 * T-275 M4: no celular (depois de montar) a gaveta é movida pelo Framer Motion:
 * mola da esquerda, arrasto 1:1 para fechar, decisão ao soltar por `decideGaveta`,
 * interrompível; o overlay acompanha. Antes de montar, e no desktop, valem só as
 * classes CSS (sem inline transform). `gaveta={false}`: usuário com barra inferior,
 * a sidebar some no celular e só existe de `lg` para cima.
 */
export function Sidebar({
  context,
  mobileAberto = false,
  onFecharMobile,
  gaveta = true,
}: {
  context: SidebarContext;
  /** T-65: drawer aberto (só se aplica <lg). */
  mobileAberto?: boolean;
  onFecharMobile?: () => void;
  /** T-275 M4: false = sem gaveta no celular (usa a barra inferior). */
  gaveta?: boolean;
}) {
  const pathname = usePathname();
  const active = getActiveNavItem(pathname);
  const groups = menuDoPapel(context.papel, {
    administra: Boolean(context.administra),
    plataforma: Boolean(context.plataforma),
    contratos: Boolean(context.contratos),
  });
  const loading = useRouteProgress();
  const { cliente } = context;
  const negativo = Boolean(cliente?.logoUrl && !cliente.logoBrancaUrl);

  // T-82: default = só o grupo do item ativo aberto. Estado persiste em
  // localStorage; troca de rota só ABRE o grupo ativo.
  const [openGroups, setOpenGroups] = useState<NavGroupKey[]>(() =>
    active ? [active.group] : []
  );

  useEffect(() => {
    const stored = loadStoredOpenGroups();
    if (stored) {
      setOpenGroups((prev) => {
        const activeGroup = active?.group;
        if (activeGroup && !stored.includes(activeGroup)) {
          return [...stored, activeGroup];
        }
        return stored;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (active && !openGroups.includes(active.group)) {
      setOpenGroups((prev) => [...prev, active.group]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.group]);

  // --- T-275 M4: gaveta no celular -------------------------------------------
  const larga = useTelaLarga();
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);
  const movel = gaveta && montado && !larga;
  const mov = useMovimento();
  const x = useMotionValue(-GAVETA_LARGURA);
  const fade = useMotionValue(0);
  const progresso = useTransform(x, [-GAVETA_LARGURA, 0], [0, 1]);
  const [visivel, setVisivel] = useState(false);
  const velocidadeSolta = useRef(0);

  // Abre/fecha com mola (ou opacidade, em movimento reduzido). `stop` no cleanup
  // deixa a gaveta interrompível: um novo estado cancela o que está em curso.
  useEffect(() => {
    if (!movel) return;
    const alvo = mobileAberto ? 0 : -GAVETA_LARGURA;
    const aoTerminar = () => {
      if (!mobileAberto) setVisivel(false);
    };
    if (mobileAberto) setVisivel(true);
    if (mov.reduzido) {
      x.set(alvo);
      const c = animate(fade, mobileAberto ? 1 : 0, { ...mov.fade, onComplete: aoTerminar });
      return () => c.stop();
    }
    const c = animate(x, alvo, { ...mov.molaComVelocidade(velocidadeSolta.current), onComplete: aoTerminar });
    velocidadeSolta.current = 0;
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mobileAberto, movel, mov.reduzido]);

  // ESC fecha a gaveta aberta (herdado do T-230 do /admin; vale para os dois shells).
  useEffect(() => {
    if (!gaveta || !mobileAberto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onFecharMobile?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [gaveta, mobileAberto, onFecharMobile]);

  const mostrarOverlay = gaveta && (movel ? mobileAberto || visivel : mobileAberto);
  const escondida = movel ? !visivel : !mobileAberto;

  function aoSoltar(_: unknown, info: { offset: { x: number }; velocity: { x: number } }) {
    const decisao = decideGaveta({ deslocamento: info.offset.x, velocidade: info.velocity.x, largura: GAVETA_LARGURA });
    if (decisao === "fechar") {
      velocidadeSolta.current = info.velocity.x;
      onFecharMobile?.();
    } else {
      animate(x, 0, mov.molaComVelocidade(info.velocity.x));
    }
  }

  function toggleGroup(key: NavGroupKey) {
    setOpenGroups((prev) => {
      const next = prev.includes(key)
        ? prev.filter((k) => k !== key)
        : [...prev, key];
      saveStoredOpenGroups(next);
      return next;
    });
  }

  return (
    <>
    {mostrarOverlay && (
      <motion.div
        data-drawer-overlay
        aria-hidden
        onClick={onFecharMobile}
        style={movel ? { opacity: mov.reduzido ? fade : progresso } : undefined}
        className="fixed inset-0 z-40 bg-black/40 lg:hidden"
      />
    )}
    <motion.aside
      data-sidebar
      data-motion={movel ? "true" : "false"}
      data-active={active?.href ?? ""}
      data-drawer-open={mobileAberto ? "true" : "false"}
      style={movel ? { x, opacity: mov.reduzido ? fade : 1 } : undefined}
      drag={movel && mobileAberto && !mov.reduzido ? "x" : false}
      dragDirectionLock
      dragConstraints={{ left: -GAVETA_LARGURA, right: 0 }}
      dragElastic={0}
      dragMomentum={false}
      onDragEnd={aoSoltar}
      className={clsx(
        "w-[246px] flex-none bg-forest-ink flex flex-col h-screen",
        // T-65: drawer <lg — fixed; lg restaura sticky original. A posição vem do CSS até o
        // Framer assumir (celular, depois de montar); aí o inline `transform` do `x` prevalece.
        // T-264: fechada, a gaveta também fica invisível no celular (visibility), senão os links dela
        // continuam no foco do teclado e no leitor de tela, fora da vista.
        "fixed inset-y-0 left-0 z-50",
        escondida ? "-translate-x-full max-lg:invisible" : "translate-x-0",
        !gaveta && "max-lg:hidden",
        "lg:sticky lg:top-0 lg:z-auto lg:translate-x-0"
      )}
    >
      {/* Grafismo da marca: branco a 4%, para o texto do menu manter o contraste onde o desenho passa por baixo. */}
      <svg
        data-grafismo
        aria-hidden="true"
        viewBox="480 60 760 1005"
        preserveAspectRatio="xMidYMin slice"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[325px] w-full fill-white"
      >
        {GRAFISMO_TESTEMUNHO.map((d) => (
          <path key={d} d={d} fillOpacity={0.04} />
        ))}
      </svg>

      <div data-cliente-marca className="relative flex min-h-[92px] flex-none items-center justify-center border-b border-white/10 px-5 py-4">
        <Logo
          url={cliente?.logoBrancaUrl || cliente?.logoUrl || null}
          nome={cliente?.nome ?? NOME_PRODUTO}
          tamanho="barra"
          inverso
          negativo={negativo}
        />
      </div>

      {/* Nav — T-82: agrupada em 4 seções colapsáveis */}
      <nav className="relative flex-1 overflow-y-auto px-2.5 py-3">
        <div className="flex flex-col gap-1">
          {groups.map((group) => {
            const isOpen = openGroups.includes(group.key);
            return (
              <div key={group.key} data-nav-group={group.key}>
                <button
                  type="button"
                  data-nav-group-toggle={group.key}
                  data-open={isOpen ? "true" : "false"}
                  aria-expanded={isOpen}
                  // Antes de a parte interativa carregar o toque não faz nada: o botão avisa (cursor de espera,
                  // mais fraco, aria-disabled) em vez de aceitar em silêncio.
                  data-pronto={montado ? "true" : "false"}
                  aria-disabled={montado ? undefined : true}
                  onClick={() => toggleGroup(group.key)}
                  className="flex items-center justify-between w-full min-h-11 lg:min-h-0 px-3 py-1.5 text-[13px] font-semibold text-menu-apoio hover:text-parchment transition-colors data-[pronto=false]:cursor-progress data-[pronto=false]:opacity-60"
                >
                  <span>{group.label}</span>
                  <span
                    className={clsx(
                      "transition-transform duration-150",
                      isOpen ? "rotate-90" : "rotate-0"
                    )}
                    aria-hidden
                  >
                    <SetaIcon />
                  </span>
                </button>
                {/* T-275 M4: grupo abre/fecha por altura + opacidade (220 ms, ease-lattice; a
                    altura é a exceção do acordeão). Fechado vira `visibility: hidden` no fim da
                    transição, o que tira os links do tab order. Aberto usa `inherit`, nunca
                    `visible`: senão vencia o `invisible` da gaveta fechada no celular (T-264). */}
                <motion.div
                  data-nav-group-panel={group.key}
                  data-open={isOpen ? "true" : "false"}
                  initial={false}
                  animate={
                    isOpen
                      ? { height: "auto", opacity: 1, visibility: "inherit" }
                      : { height: 0, opacity: 0, transitionEnd: { visibility: "hidden" } }
                  }
                  transition={mov.painel}
                  className="overflow-hidden"
                >
                  <ul className="flex flex-col gap-0.5 list-none p-0 m-0 overflow-hidden">
                    {group.items.map((item) => {
                      const isActive = active?.href === item.href;
                      const Icon = NAV_ICON_BY_HREF[item.href];
                      const selo = seloDoItem(item.href, context);
                      return (
                        // Resposta ao toque já no pointer-down (whileTap). tabIndex -1: o
                        // framer põe tabindex=0 em quem tem whileTap, o que criava uma 2ª
                        // parada de Tab (o li) onde Enter não faz nada; o Tab fica só no link.
                        <motion.li key={item.href} tabIndex={-1} whileTap={mov.toque} transition={mov.fade}>
                          <Link
                            href={item.href}
                            data-nav-item={item.href}
                            data-active={isActive ? "true" : "false"}
                            onClick={() => {
                              onFecharMobile?.();
                              if (!isActive) routeProgressStart();
                            }}
                            // Item ativo = cor do cliente clareada (amarelo do sistema sem cor
                            // própria), com texto escuro. T-275 M4: a pílula é um
                            // elemento só (layoutId) que desliza entre itens.
                            className={`relative flex items-center w-full min-h-11 lg:min-h-0 px-3 py-2.5 rounded-pill cursor-pointer transition-colors ${
                              isActive
                                ? "font-bold text-[#16191b]"
                                : "text-parchment/85 hover:bg-white/8 hover:text-parchment"
                            }`}
                          >
                            {isActive && (
                              <motion.span
                                layoutId="sidebar-ativo"
                                transition={mov.mola}
                                data-nav-indicador
                                aria-hidden
                                className="absolute inset-0 rounded-pill bg-accent-300"
                              />
                            )}
                            <span className="relative z-10 flex w-full items-center gap-[11px]">
                            {/* T-275: ícone de 20 px (cor = texto); o rótulo é o nome acessível. */}
                            {Icon && <Icon width={20} height={20} className="flex-none" />}
                            <span className={clsx("text-[14px]", isActive ? "font-bold" : "font-semibold")}>
                              {item.label}
                            </span>
                            {selo && (
                              <span
                                data-testid={selo.testId}
                                role="img"
                                aria-label={selo.nome}
                                className={`ml-auto min-w-[20px] h-[20px] px-1.5 rounded-full text-[12px] font-bold flex items-center justify-center ${
                                  isActive
                                    ? "bg-forest-ink text-parchment"
                                    : "bg-accent-300 text-forest-ink"
                                }`}
                              >
                                {selo.texto}
                              </span>
                            )}
                            </span>
                          </Link>
                        </motion.li>
                      );
                    })}
                  </ul>
                </motion.div>
              </div>
            );
          })}
        </div>
      </nav>

      {/* A assinatura fica sempre à vista e pulsa durante qualquer navegação em curso. */}
      <div data-sidebar-pe className="relative flex flex-none flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-white/10 px-[18px] py-3 text-menu-apoio">
        <BrandLockup size={16} variant="reverse" animated={loading} />
        <p data-build-number className="font-mono text-[12px] whitespace-nowrap">
          Build {getBuildNumber()}
        </p>
      </div>
    </motion.aside>
    </>
  );
}
