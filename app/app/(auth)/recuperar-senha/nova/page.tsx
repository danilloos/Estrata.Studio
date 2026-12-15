import { AuthCardShell } from "../../AuthCardShell";
import { NovaSenhaForm } from "./NovaSenhaForm";
import { NOME_PRODUTO } from "@/lib/brand";

// `?token=` no endereço: nenhum Referer sai desta página (reforço do cabeçalho em next.config.mjs).
export const metadata = { title: `Definir nova senha — ${NOME_PRODUTO}`, referrer: "no-referrer" as const };

export default function NovaSenhaPage() {
  return (
    <AuthCardShell dataScene="nova-senha">
      <NovaSenhaForm />
    </AuthCardShell>
  );
}
