import { requireUser } from "@/lib/auth";
import { getPerfilDados } from "@/lib/perfil/queries";
import { TrocarSenhaPanel } from "./TrocarSenhaPanel";
import { DadosPessoaisPanel } from "./DadosPessoaisPanel";
import { CancelarContaPanel } from "./CancelarContaPanel";

export default async function PerfilPage() {
  const user = await requireUser();
  const dados = (await getPerfilDados(user.id)) ?? {
    nome: null,
    email: user.email ?? null,
    cargo: null,
    setor: null,
  };

  return (
    <div>
      <div className="pill-category inline-block">Perfil</div>
      <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">
        {dados.nome ?? user.email}
      </h1>
      <p className="mt-1 font-mono text-app-cell text-mist">
        {dados.email ?? user.email}
      </p>

      <div className="mt-6 flex flex-col gap-5 md:flex-row md:items-start">
        <DadosPessoaisPanel dados={dados} />
        <TrocarSenhaPanel />
      </div>

      <div className="mt-5">
        <CancelarContaPanel />
      </div>
    </div>
  );
}
