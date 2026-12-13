import type { ReactNode } from "react";
import { notFound } from "next/navigation";

/**
 * /dev/swatch é ferramenta de desenvolvimento: vitrine de cores e da marca.
 * Em produção não existe: 404.
 */
export default function SwatchLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === "production") notFound();
  return children;
}
