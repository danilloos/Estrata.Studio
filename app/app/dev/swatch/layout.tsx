import type { ReactNode } from "react";
import { notFound } from "next/navigation";

/**
 * /dev/swatch é ferramenta de desenvolvimento (o passe visual local,
 * `scripts/passe-visual-rebrand.mjs`, usa). Em produção não existe: 404.
 */
export default function SwatchLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === "production") notFound();
  return children;
}
