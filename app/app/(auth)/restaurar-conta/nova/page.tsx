import { AuthCardShell } from "../../AuthCardShell";
import { NovaSenhaForm } from "../../recuperar-senha/nova/NovaSenhaForm";
import { NOME_PRODUTO } from "@/lib/brand";

// `?token=` no endereço: nenhum Referer sai desta página (reforço do cabeçalho em next.config.mjs).
export const metadata = { title: `Restaurar conta — ${NOME_PRODUTO}`, referrer: "no-referrer" as const };

export default function RestaurarContaNovaPage() {
  return (
    <AuthCardShell dataScene="restaurar-conta-nova">
      <NovaSenhaForm modo="restauracao" />
    </AuthCardShell>
  );
}
