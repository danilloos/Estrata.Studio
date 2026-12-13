import type { Metadata } from "next";
import { PaginaLegal } from "@/components/legal/PaginaLegal";
import { TextoLegal } from "@/components/legal/TextoLegal";
import { OperadorNaoConfigurado } from "@/components/legal/OperadorNaoConfigurado";
import { NOME_PRODUTO } from "@/lib/brand";
import { instalacaoAtual } from "@/lib/instalacao/servidor";
import { notaPrivacidadeOperador } from "@/lib/lgpd/textos/privacidade";

export const metadata: Metadata = { title: `Privacidade — ${NOME_PRODUTO}` };
export const dynamic = "force-dynamic";

/**
 * `/privacidade` — pública, sem login. Nota curta do operador da instalação (a política que vale é a da empresa
 * contratante, `/privacidade/<cliente>`). Texto em `lib/lgpd/textos/privacidade.ts`; sem operador configurado,
 * mostra o aviso e nenhum nome.
 */
export default function PrivacidadePage() {
  const inst = instalacaoAtual();
  return (
    <PaginaLegal titulo="Privacidade na plataforma">
      {inst.configurado ? <TextoLegal fonte={notaPrivacidadeOperador(inst)} /> : <OperadorNaoConfigurado estado={inst} />}
    </PaginaLegal>
  );
}
