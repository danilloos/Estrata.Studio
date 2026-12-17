import Link from "next/link";
import { podeGerirAplicacao, podeVerLotes } from "@/lib/auth";
import { CampoConsulta } from "./CampoConsulta";
import { PendentesDoCampo } from "./PendentesDoCampo";

/**
 * /campo (T-66 — Módulo 4) — hub de campo mobile-first.
 *
 * Ponto de entrada do operador de pista: escanear/consultar o ticket QR do
 * lote e registrar a aplicação a partir dele. O lançamento em si segue em
 * /campo/aplicar (wizard T-30, offline-wired desde T-60) — este hub resolve
 * o vínculo ticket→lote sem redigitação.
 */
export default async function CampoPage() {
  // Mesma decisão da guarda de /lotes: o apontador não recebe o botão "Ver lote".
  const podeVerLote = await podeVerLotes();
  // Mesma função da action (0204): só gestor e administrador cadastram aplicação à mão; os demais usam a descarga.
  const podeRegistrar = await podeGerirAplicacao();
  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[560px] mx-auto" data-testid="campo-page">
      <header>
        <h1 className="font-sans font-bold text-forest-ink text-xl">Campo</h1>
        <p className="text-app-body text-lichen mt-0.5">
          Escaneie o QR do ticket de carregamento para consultar o lote e
          registrar a aplicação.
        </p>
      </header>

      <PendentesDoCampo />

      <CampoConsulta podeVerLote={podeVerLote} podeRegistrar={podeRegistrar} />

      <div className="flex flex-col gap-2" data-testid="campo-atalhos">
        {podeRegistrar && (
          <Link
            href="/campo/aplicar"
            className="min-h-[56px] flex items-center justify-center px-4 rounded-sm border border-subtle bg-paper text-center text-[14px] font-bold text-forest-ink hover:bg-parchment transition-colors"
          >
            Registrar aplicação (sem vínculo)
          </Link>
        )}
        <Link
          href="/minhas-tarefas"
          className="min-h-[56px] flex items-center justify-center px-4 rounded-sm border border-subtle bg-paper text-center text-[14px] font-bold text-forest-ink hover:bg-parchment transition-colors"
        >
          Minhas tarefas
        </Link>
      </div>
    </div>
  );
}
