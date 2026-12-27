import clsx from "clsx";
import { BrandLockup } from "./BrandMark";

/** Assinatura discreta do produto no fim da página (DECISÃO-390). No computador quem assina é o pé da barra esquerda. */
export function RodapeEstrata({ className }: { className?: string }) {
  return (
    <footer data-rodape-estrata className={clsx("flex h-[60px] items-center justify-center text-lichen print:hidden", className)}>
      <BrandLockup size={13} />
    </footer>
  );
}
