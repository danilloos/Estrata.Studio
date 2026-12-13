import { AuthCardShell } from "../AuthCardShell";
import { RestaurarContaForm } from "./RestaurarContaForm";
import { NOME_PRODUTO } from "@/lib/brand";

export const metadata = { title: `Restaurar conta — ${NOME_PRODUTO}` };

export default function RestaurarContaPage() {
  return (
    <AuthCardShell dataScene="restaurar-conta">
      <RestaurarContaForm />
    </AuthCardShell>
  );
}
