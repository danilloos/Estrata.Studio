import { AuthCardShell } from "../../AuthCardShell";
import { NovaSenhaForm } from "../../recuperar-senha/nova/NovaSenhaForm";
import { NOME_PRODUTO } from "@/lib/brand";

export const metadata = { title: `Restaurar conta — ${NOME_PRODUTO}` };

export default function RestaurarContaNovaPage() {
  return (
    <AuthCardShell dataScene="restaurar-conta-nova">
      <NovaSenhaForm modo="restauracao" />
    </AuthCardShell>
  );
}
