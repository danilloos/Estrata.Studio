"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

/** Estado vazio da escolha de obra (T-207): conta sem obras vinculadas. */
export function SemObras({ podeConfigurar }: { podeConfigurar: boolean }) {
  const router = useRouter();
  return (
    <div className="px-4 py-8 max-w-[480px]">
      <p className="text-[13px] text-lichen mb-4">
        Sua conta não tem obras vinculadas ainda. Solicite acesso a um administrador do tenant.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => router.refresh()}
          className="min-h-[44px] px-3 border border-data rounded-lg text-[13px] text-forest-ink hover:bg-accent-50"
        >
          Tentar novamente
        </button>
        {podeConfigurar && (
          <Link
            href="/admin/implantacao"
            className="inline-flex items-center min-h-[44px] px-3 border border-data rounded-lg text-[13px] text-forest-ink hover:bg-accent-50"
          >
            Configurar concessão
          </Link>
        )}
      </div>
    </div>
  );
}
