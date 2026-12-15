import { AuthCardShell } from "../AuthCardShell";
import { NovaSenhaForm } from "../recuperar-senha/nova/NovaSenhaForm";
import { NOME_PRODUTO } from "@/lib/brand";

// `?token=` no endereço: nenhum Referer sai desta página (reforço do cabeçalho em next.config.mjs).
export const metadata = { title: `Ativar conta — ${NOME_PRODUTO}`, referrer: "no-referrer" as const };

/**
 * `/convite` — destino do link de `admin.generateLink({type:'invite'})`
 * (T-79). Mesma mecânica de `/recuperar-senha/nova` (sessão depositada no
 * fragmento da URL, `updateUser({password})` define a senha) — reusa
 * `NovaSenhaForm` com `modo="convite"` só pra trocar a copy.
 */
export default function ConvitePage() {
  return (
    <AuthCardShell dataScene="convite">
      <NovaSenhaForm modo="convite" />
    </AuthCardShell>
  );
}
