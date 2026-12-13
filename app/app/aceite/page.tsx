import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { usuarioAceitouVigente } from "@/lib/lgpd/aceite";
import { getClienteDoUsuario } from "@/lib/lgpd/politica_queries";
import { AuthCardShell } from "../(auth)/AuthCardShell";
import { AceiteForm } from "./AceiteForm";
import { NOME_PRODUTO } from "@/lib/brand";
import { OperadorNaoConfigurado } from "@/components/legal/OperadorNaoConfigurado";
import { instalacaoAtual } from "@/lib/instalacao/servidor";

export const metadata = { title: `Política de privacidade — ${NOME_PRODUTO}` };
export const dynamic = "force-dynamic";

/**
 * `/aceite` (T-259): quem já tem conta e ainda não aceitou a versão vigente da política do cliente passa por aqui antes
 * de seguir (os layouts operação, obras e admin redirecionam). Exige sessão (o middleware já protege a rota).
 */
export default async function AceitePage() {
  const user = await requireUser();
  if (await usuarioAceitouVigente(user.id)) redirect("/");
  const inst = instalacaoAtual();
  if (!inst.configurado) {
    // Sem operador identificado não há texto legal a aceitar; a ação também recusa no servidor.
    return (
      <AuthCardShell dataScene="aceite">
        <OperadorNaoConfigurado estado={inst} />
      </AuthCardShell>
    );
  }
  const cliente = await getClienteDoUsuario();
  return (
    <AuthCardShell dataScene="aceite">
      <AceiteForm cliente={cliente ? { nome: cliente.nome, slug: cliente.slug } : null} />
    </AuthCardShell>
  );
}
