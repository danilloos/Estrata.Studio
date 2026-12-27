import { NOME_PRODUTO } from "@/lib/brand";
import { SIMBOLO_MEIO, SIMBOLO_PONTAS } from "@/lib/marca_desenho";

/** Símbolo da marca em uma cor (`currentColor`), com o S vazado no quadrado: etiquetas e impressão em preto e branco. */
export function MarcaS({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} role="img" aria-label={NOME_PRODUTO} data-brand-icon="s">
      <path fill="currentColor" fillRule="evenodd" d={`M0 0H100V100H0Z${SIMBOLO_PONTAS}${SIMBOLO_MEIO}`} />
    </svg>
  );
}
