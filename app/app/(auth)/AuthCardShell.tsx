import { BrandIcon, BrandWordmark, ManufacturerEndorsement } from "@/components/brand/BrandMark";
import { getBuildNumber } from "@/lib/build-info";
import { NOME_PRODUTO } from "@/lib/brand";
import { LinksLegais } from "@/components/legal/LinksLegais";
import { CorteDoPavimento } from "./CorteDoPavimento";

/**
 * AuthCardShell — moldura visual compartilhada das telas públicas de auth
 * (login, recuperar senha, nova senha, convite, restaurar conta) e do aceite.
 *
 * Formulário de um lado, sobre branco; do outro, o corte do pavimento. Abaixo de 1024px só o formulário.
 * Marca no alto, endosso do fabricante (vdc.studio) no rodapé.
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
      className="grid min-h-[100dvh] w-full bg-paper lg:grid-cols-[minmax(440px,2fr)_3fr]"
    >
      <div className="mx-auto flex w-full max-w-[428px] flex-col px-6 py-8">
        <div className="flex items-center gap-3">
          <BrandIcon size={32} />
          <BrandWordmark size={22} />
        </div>

        <div className="my-auto py-10">{children}</div>

        <p className="border-t border-data pt-4 text-[12px] text-stone">
          <span className="font-display font-bold">{NOME_PRODUTO}</span>{" "}
          <ManufacturerEndorsement />
        </p>
        <LinksLegais className="mt-2 text-left!" />
        <p
          data-build-number
          className="mt-1 font-mono text-[12px] text-mist"
        >
          Build {getBuildNumber()}
        </p>
      </div>
      <div className="hidden lg:block">
        <CorteDoPavimento />
      </div>
    </main>
  );
}
