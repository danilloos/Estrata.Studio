import { BrandIcon, BrandWordmark, ManufacturerEndorsement } from "@/components/brand/BrandMark";
import { getBuildNumber } from "@/lib/build-info";
import { NOME_PRODUTO } from "@/lib/brand";
import { LinksLegais } from "@/components/legal/LinksLegais";

/**
 * AuthCardShell — moldura visual compartilhada das telas públicas de auth
 * (login, recuperar senha, definir nova senha). Extraído do `LoginScene`
 * (2026-08-20) na 3ª ocorrência do mesmo halo+card — regra do projeto
 * (CLAUDE.md SEC-2 #1): extrai na 2ª ocorrência real, não espera a 5ª.
 *
 * Escala de marketing (DS): halo `bg-halo`, card 380px `bg-paper`,
 * marca multicor no topo, endosso do fabricante (vdc.studio) no rodapé.
 */
export function AuthCardShell({
  dataScene,
  children,
}: {
  /** `data-*` do `<main>` — cada tela marca a própria identidade pra teste. */
  dataScene: string;
  children: React.ReactNode;
}) {
  return (
    <main
      data-auth-scene={dataScene}
      className="min-h-screen w-full flex items-center justify-center bg-halo relative overflow-hidden"
    >
      <div className="relative w-[380px] bg-paper rounded-xl shadow-modal px-[34px] pt-9 pb-[26px]">
        <div className="flex flex-col items-center gap-3 mb-[26px]">
          <BrandIcon size={44} />
          <BrandWordmark size={28} />
        </div>

        {children}

        <p className="mt-7 pt-4 border-t border-data text-center text-[12px] text-stone">
          <span className="font-display font-medium tracking-tight">{NOME_PRODUTO}</span>{" "}
          <ManufacturerEndorsement />
        </p>
        <LinksLegais className="mt-2" />
        <p
          data-build-number
          className="mt-1 text-center font-mono text-[9px] text-mist"
        >
          Build {getBuildNumber()}
        </p>
      </div>
    </main>
  );
}
