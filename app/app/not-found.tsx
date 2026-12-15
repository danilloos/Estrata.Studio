import Link from "next/link";
import { BrandIcon, BrandWordmark } from "@/components/brand/BrandMark";
import { NOME_PRODUTO } from "@/lib/brand";

/**
 * Página "não encontrado" (rota inexistente e `notFound()`). Igual para quem está e para quem não está logado:
 * não lê a sessão e a frase cobre "endereço errado" e "sem acesso", para não revelar se o endereço existe para
 * outro usuário. O botão leva a `/`, que o middleware desvia conforme a sessão (login, obras ou home).
 * Fica fora da casca (menu): o `not-found` da raiz substitui os layouts de grupo.
 */
export default function NotFound() {
  return (
    <main className="min-h-screen w-full flex items-center justify-center bg-halo p-6">
      <div className="w-full max-w-[380px] bg-paper rounded-xl shadow-modal px-[34px] pt-9 pb-[26px] text-center">
        <div className="flex flex-col items-center gap-3 mb-[22px]">
          <BrandIcon size={44} />
          <BrandWordmark size={28} />
        </div>
        <h1 className="text-[18px] font-bold text-forest-ink leading-tight mb-2">Página não encontrada</h1>
        <p className="text-[12.5px] text-lichen mb-6">
          O endereço pode estar errado ou você pode não ter acesso a esta página.
        </p>
        <Link href="/" className="btn btn-fill">
          Ir para o início
        </Link>
        <p className="mt-7 pt-4 border-t border-data text-[12px] text-stone font-display font-medium tracking-tight">
          {NOME_PRODUTO}
        </p>
      </div>
    </main>
  );
}
