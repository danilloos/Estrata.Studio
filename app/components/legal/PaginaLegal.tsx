import Link from "next/link";
import { BrandIcon, BrandWordmark } from "@/components/brand/BrandMark";
import { instalacaoAtual } from "@/lib/instalacao/servidor";
import { TERMOS_VERSAO, TERMOS_VIGENTE_DESDE_TEXTO, ROTA_PRIVACIDADE, ROTA_TERMOS } from "@/lib/lgpd/termos";

/**
 * Moldura das páginas públicas /privacidade, /privacidade/<cliente> e /termos (T-259, DECISÃO-89; T-269):
 * sem login. `versao` troca a linha de versão (política do cliente: "Versão 3 · vigente desde ...").
 */
export function PaginaLegal({
  titulo,
  versao,
  children,
}: {
  titulo: string;
  /** Linha de versão própria; sem ela vale a versão dos textos do operador. */
  versao?: string;
  children: React.ReactNode;
}) {
  const inst = instalacaoAtual();
  const rotuloOperador = inst.configurado ? `Privacidade (${inst.operador.nomeCurto})` : "Privacidade";
  return (
    <main className="min-h-screen bg-mist px-4 py-8" data-pagina-legal>
      <article className="max-w-3xl mx-auto bg-paper rounded-xl shadow-modal px-6 py-8 sm:px-10">
        <header className="flex items-center gap-3 mb-6">
          <BrandIcon size={36} />
          <BrandWordmark size={22} />
        </header>
        <h1 className="font-display text-app-h1 text-forest-ink">{titulo}</h1>
        <p className="mt-1 mb-4 text-app-label text-lichen" data-versao>
          {versao ?? `Versão ${TERMOS_VERSAO} · vigente desde ${TERMOS_VIGENTE_DESDE_TEXTO}`}
        </p>
        {children}
        <nav aria-label="Documentos legais" className="mt-8 pt-4 border-t border-data flex flex-wrap gap-4 text-app-label">
          <Link href={ROTA_PRIVACIDADE} className="underline text-forest-ink">{rotuloOperador}</Link>
          <Link href={ROTA_TERMOS} className="underline text-forest-ink">Termos de Serviço</Link>
          <Link href="/login" className="underline text-forest-ink">Entrar</Link>
        </nav>
      </article>
    </main>
  );
}
