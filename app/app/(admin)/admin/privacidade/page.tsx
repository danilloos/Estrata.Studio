import Link from "next/link";
import { requireAdmin } from "@/lib/admin/queries";
import { getClienteDoUsuario, listVersoesPolitica } from "@/lib/lgpd/politica_queries";
import { contarSaidasVencidas, getGuardaCarga } from "@/lib/lgpd/guarda_carga_queries";
import { rotaPoliticaCliente } from "@/lib/lgpd/termos";
import { GuardaCargaSecao } from "./GuardaCargaSecao";
import { PoliticaFormPanel } from "./PoliticaFormPanel";

export const metadata = { title: "Privacidade — Administração" };

const dataBr = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Maceio" });

/**
 * `/admin/privacidade` (T-269, DECISÃO-102): o cliente é o controlador dos dados e cadastra aqui a própria
 * política (link ou texto), o canal de privacidade e o Encarregado. Histórico de versões, da mais nova à mais
 * antiga. Sem política cadastrada vale o modelo padrão com o nome do cliente.
 */
export default async function AdminPrivacidadePage() {
  await requireAdmin();
  const [cliente, versoes, guarda] = await Promise.all([getClienteDoUsuario(), listVersoesPolitica(), getGuardaCarga()]);
  const vencidas = guarda?.anos ? await contarSaidasVencidas(guarda.anos) : null;
  const vigente = versoes[0] ?? null;
  const href = cliente ? rotaPoliticaCliente(cliente.slug) : null;

  return (
    <div>
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Privacidade</h1>
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            {cliente?.nome ?? "O cliente"} é a controladora dos dados da plataforma; a VDC é operadora. Cadastre a política
            de privacidade, o canal de atendimento ao titular e o Encarregado. Cada mudança cria uma versão nova e os
            usuários aceitam de novo na próxima entrada.
          </p>
        </div>
        <PoliticaFormPanel key={vigente?.versao ?? 0} vigente={vigente} />
      </header>

      <section className="mt-6 rounded-card bg-paper p-5 elev-lattice" data-testid="politica-vigente">
        <h2 className="font-display text-app-h2 text-forest-ink">Política vigente</h2>
        {vigente ? (
          <p className="mt-2 text-app-body text-forest-ink">
            Versão {vigente.versao} desde {dataBr(vigente.criado_em)}. Encarregado: {vigente.encarregado_nome}. Canal:{" "}
            {vigente.canal_email}.
          </p>
        ) : (
          <p className="mt-2 text-app-body text-status-warn-text">
            Nenhuma política cadastrada. Vale o modelo padrão com o nome do cliente. Cadastre a sua ou confirme o modelo
            salvando uma versão.
          </p>
        )}
        {href && (
          <p className="mt-2 text-app-label">
            Página pública:{" "}
            <Link href={href} target="_blank" className="underline text-forest-ink font-mono">
              {href}
            </Link>
          </p>
        )}
      </section>

      <section className="mt-6 rounded-card bg-paper overflow-hidden elev-lattice">
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-cabecalho text-forest-ink">
              {["Versão", "Forma", "Encarregado", "Canal", "Data"].map((h) => (
                <th key={h} className="text-left px-4 py-2.5 text-app-eyebrow font-mono">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {versoes.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-app-body text-lichen">
                  Sem versões. Vale o modelo padrão.
                </td>
              </tr>
            ) : (
              versoes.map((v) => (
                <tr key={v.versao} className="border-t border-data text-app-body">
                  <td className="px-4 py-2.5 tnum">{v.versao}</td>
                  <td className="px-4 py-2.5">{v.tipo === "link" ? "Link" : "Texto"}</td>
                  <td className="px-4 py-2.5">{v.encarregado_nome}</td>
                  <td className="px-4 py-2.5">{v.canal_email}</td>
                  <td className="px-4 py-2.5 tnum">{dataBr(v.criado_em)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <GuardaCargaSecao guarda={guarda} vencidas={vencidas} />
    </div>
  );
}
