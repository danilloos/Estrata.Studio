import { BrandLockup } from "@/components/brand/BrandMark";

/**
 * T-210 — assinatura PaviCycle.Studio no canto inferior direito da página,
 * fora do mapa (o canto do mapa tem Ruas/Satélite e a atribuição do MapLibre).
 */
export function RodapePavicycle() {
  return (
    <footer className="flex items-center justify-end px-4 py-2 border-t border-data bg-paper text-forest-ink">
      <BrandLockup size={13} withEndorsement />
    </footer>
  );
}
