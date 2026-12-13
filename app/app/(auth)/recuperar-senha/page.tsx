import { AuthCardShell } from "../AuthCardShell";
import { RecuperarSenhaForm } from "./RecuperarSenhaForm";
import { NOME_PRODUTO } from "@/lib/brand";

export const metadata = { title: `Recuperar senha — ${NOME_PRODUTO}` };

export default function RecuperarSenhaPage() {
  return (
    <AuthCardShell dataScene="recuperar-senha">
      <RecuperarSenhaForm />
    </AuthCardShell>
  );
}
