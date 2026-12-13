import type { Metadata } from "next";
import { PaginaLegal } from "@/components/legal/PaginaLegal";
import { TextoLegal } from "@/components/legal/TextoLegal";
import { OperadorNaoConfigurado } from "@/components/legal/OperadorNaoConfigurado";
import { NOME_PRODUTO } from "@/lib/brand";
import { instalacaoAtual } from "@/lib/instalacao/servidor";
import { termosServico } from "@/lib/lgpd/textos/termos";

export const metadata: Metadata = { title: `Termos de Serviço — ${NOME_PRODUTO}` };
export const dynamic = "force-dynamic";

/**
 * `/termos` — pública, sem login. O texto é um modelo (`lib/lgpd/textos/termos.ts`) preenchido com o operador da
 * instalação (`lib/instalacao/config.ts`); sem operador configurado, mostra o aviso e nenhum nome.
 */
export default function TermosPage() {
  const inst = instalacaoAtual();
  return (
    <PaginaLegal titulo="Termos de Serviço">
      {inst.configurado ? <TextoLegal fonte={termosServico(inst)} /> : <OperadorNaoConfigurado estado={inst} />}
    </PaginaLegal>
  );
}
