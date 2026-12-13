import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PaginaLegal } from "@/components/legal/PaginaLegal";
import { TextoLegal } from "@/components/legal/TextoLegal";
import { getPoliticaPublicaPorSlug } from "@/lib/lgpd/politica_queries";
import { rotuloVersao } from "@/lib/lgpd/politica";
import { modeloPoliticaPrivacidade } from "@/lib/lgpd/textos/privacidade";
import { OperadorNaoConfigurado } from "@/components/legal/OperadorNaoConfigurado";
import { instalacaoAtual } from "@/lib/instalacao/servidor";
import { NOME_PRODUTO } from "@/lib/brand";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `Política de Privacidade — ${NOME_PRODUTO}` };

const dataBr = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Maceio" });

/**
 * `/privacidade/<slug-do-cliente>` — política de privacidade do cliente (controlador), pública e sem login
 * (T-269, DECISÃO-102). Link: botão para o site do cliente (só https, sem redirecionamento automático).
 * Texto: o texto do cliente. Sem cadastro: o modelo padrão com o nome do cliente e o operador da instalação.
 */
export default async function PoliticaClientePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = await getPoliticaPublicaPorSlug(slug);
  if (!r) notFound();
  const p = r.politica;
  const inst = instalacaoAtual();
  const versao = p ? `${rotuloVersao(p)} · vigente desde ${dataBr(p.criado_em)}` : `${rotuloVersao(null)} · aplicado até o cliente cadastrar a política`;

  return (
    <PaginaLegal titulo={`Política de Privacidade — ${r.cliente}`} versao={versao}>
      {p === null && (inst.configurado ? (
        <TextoLegal fonte={modeloPoliticaPrivacidade({ cliente: r.cliente }, inst)} />
      ) : (
        // O modelo padrão nomeia o operador dos dados; sem operador configurado, não há modelo a mostrar.
        <OperadorNaoConfigurado estado={inst} />
      ))}
      {p?.tipo === "texto" && (
        <>
          {/* T-270: o texto do cliente aceita a mesma formatação simples do modelo (títulos, listas, negrito,
              tabelas), pelo renderizador próprio, sem HTML. */}
          <div data-politica-texto>
            <TextoLegal fonte={p.texto ?? ""} />
          </div>
          <Contato canal={p.canal_email} encarregado={p.encarregado_nome} />
        </>
      )}
      {p?.tipo === "link" && p.url && (
        <div className="space-y-3 text-app-body text-forest-ink" data-politica-link>
          <p>{r.cliente} publica a política de privacidade em outro endereço.</p>
          <p>
            <a
              href={p.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center min-h-[44px] px-4 rounded-md bg-forest-ink text-paper font-semibold"
            >
              Abrir a política de {r.cliente}
            </a>
          </p>
          <Contato canal={p.canal_email} encarregado={p.encarregado_nome} />
        </div>
      )}
    </PaginaLegal>
  );
}

function Contato({ canal, encarregado }: { canal: string; encarregado: string }) {
  return (
    <p className="mt-6 text-app-label text-forest-ink" data-contato-privacidade>
      Encarregado: <strong>{encarregado}</strong> · Canal de privacidade: <strong>{canal}</strong>
    </p>
  );
}
