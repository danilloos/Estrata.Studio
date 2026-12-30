"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { motion } from "framer-motion";
import { getActiveNavItem, type NavItem } from "@/lib/nav";
import { NAV_ICON_BY_HREF } from "@/components/icons/nav";
import { routeProgressStart } from "@/lib/hooks/useRouteProgress";
import { useMovimento } from "./movimento";

/**
 * Barra inferior do celular (T-275 M4, SPECS §Menu-Perfil §8): só para menus
 * com poucos destinos (`usaBarraInferior`). Alvo de 56 px por destino, ícone +
 * rótulo, padding da área segura. Entra uma vez só com opacidade (sem deslizar);
 * depois só o indicador do destino ativo (layoutId) e o toque se movem.
 */
export function BottomNav({ itens }: { itens: NavItem[] }) {
  const pathname = usePathname();
  const ativo = getActiveNavItem(pathname);
  const mov = useMovimento();

  return (
    <motion.nav
      aria-label="Navegação principal"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={mov.fade}
      className="fixed inset-x-0 bottom-0 z-30 flex border-t border-white/10 bg-forest-ink pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {itens.map((item) => {
        const Icon = NAV_ICON_BY_HREF[item.href];
        const eAtivo = ativo?.href === item.href;
        return (
          <motion.div
            key={item.href}
            tabIndex={-1} /* sem isto o framer põe tabindex=0 (2ª parada de Tab); o foco fica no link */
            whileTap={mov.toque}
            transition={mov.fade}
            className="min-w-0 flex-1"
          >
            <Link
              href={item.href}
              aria-current={eAtivo ? "page" : undefined}
              onClick={() => {
                if (!eAtivo) routeProgressStart();
              }}
              className={clsx(
                "relative flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 px-2 text-[12px] font-semibold",
                eAtivo ? "font-bold text-[#16191b]" : "text-parchment/85"
              )}
            >
              {eAtivo && (
                <motion.span
                  layoutId="bottom-ativo"
                  transition={mov.mola}
                  data-nav-indicador
                  aria-hidden
                  className="absolute inset-x-2 inset-y-1.5 rounded-pill bg-accent-300"
                />
              )}
              <span className="relative z-10 flex max-w-full flex-col items-center gap-0.5">
                {Icon && <Icon width={22} height={22} className="flex-none" />}
                <span className="max-w-full text-center leading-tight wrap-break-word">{item.label}</span>
              </span>
            </Link>
          </motion.div>
        );
      })}
    </motion.nav>
  );
}
