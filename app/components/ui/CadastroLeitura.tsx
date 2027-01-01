import { DetailField } from "@/components/ui/DetailField";

/** Cadastro para quem consulta e não edita: os dados, e quem pode mudar. */
export function CadastroLeitura({ campos, quemEdita }: { campos: readonly (readonly [rotulo: string, valor: string | null])[]; quemEdita: string }) {
  return (
    <div className="space-y-4">
      <p className="text-app-body text-lichen">{quemEdita}</p>
      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {campos.map(([rotulo, valor]) => (
          <DetailField key={rotulo} label={rotulo} value={valor} />
        ))}
      </dl>
    </div>
  );
}
