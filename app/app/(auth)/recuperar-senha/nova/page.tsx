import { AuthCardShell } from "../../AuthCardShell";
import { NovaSenhaForm } from "./NovaSenhaForm";
import { NOME_PRODUTO } from "@/lib/brand";

export const metadata = { title: `Definir nova senha — ${NOME_PRODUTO}` };

export default function NovaSenhaPage() {
  return (
    <AuthCardShell dataScene="nova-senha">
      <NovaSenhaForm />
    </AuthCardShell>
  );
}
