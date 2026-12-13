/**
 * T-159 fatia 1 — entrada de página (§4.3 D-motion, globals.css
 * `page-enter`): fade + rise de 4px, 220ms, curva lattice, UMA vez por
 * navegação. É `template.tsx` (não `layout`) de propósito: o Next remonta
 * o template a cada troca de rota — a mesma classe num layout rodaria só
 * na primeira carga. `prefers-reduced-motion` desliga via guard global.
 */
export default function OperacaoTemplate({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="animate-page-enter">{children}</div>;
}
