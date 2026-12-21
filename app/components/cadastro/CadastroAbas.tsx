import Link from "next/link";
import clsx from "clsx";

/**
 * Abas do Cadastro Rodoviário: "Eixos" (`/cadastro`), "Perfil da rodovia" (`/cadastro/perfil`) e "Obras de arte"
 * (`/cadastro/obras-de-arte`). São três rotas; a do perfil é a mesma tela que o item "Perfil da rodovia" do menu lateral
 * abre. Links, não estado: cada aba tem endereço próprio, e a concessão escolhida vai junto na URL. Mesma casca visual de
 * `ui/Tabs` (sublinhado no acento do cliente).
 */
export function CadastroAbas({ ativa, concessaoId }: { ativa: "eixos" | "perfil" | "obras"; concessaoId?: string }) {
  const consulta = concessaoId ? `?concessao=${concessaoId}` : "";
  const abas = [
    { chave: "eixos", rotulo: "Eixos", href: `/cadastro${consulta}` },
    { chave: "perfil", rotulo: "Perfil da rodovia", href: `/cadastro/perfil${consulta}` },
    { chave: "obras", rotulo: "Obras de arte", href: `/cadastro/obras-de-arte${consulta}` },
  ] as const;

  return (
    <nav aria-label="Cadastro rodoviário" className="mt-4 flex items-center gap-1 border-b border-data">
      {abas.map((a) => (
        <Link
          key={a.chave}
          href={a.href}
          aria-current={a.chave === ativa ? "page" : undefined}
          className={clsx(
            "min-h-11 lg:min-h-0 px-3.5 py-2 text-app-body font-medium -mb-px border-b-2 border-transparent",
            "text-lichen hover:text-forest-ink transition-colors",
            a.chave === ativa && "text-forest-ink border-accent-500"
          )}
        >
          {a.rotulo}
        </Link>
      ))}
    </nav>
  );
}
