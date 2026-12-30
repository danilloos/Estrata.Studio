"use client";

import { useRouter } from "next/navigation";
import { FormAmostra, type FormAmostraProps } from "@/components/amostra/FormAmostra";
import { registrarAmostraAction } from "../actions";

/** Registra e abre a etiqueta. `obraAtiva` nula: o laboratório escolhe a obra no formulário. */
export function NovaAmostra({ obraAtiva, agora, ...campos }: { obraAtiva: string | null; agora: string } & Pick<FormAmostraProps, "laboratorios" | "obras">) {
  const router = useRouter();
  return (
    <FormAmostra
      {...campos}
      inicial={{ colhidaEm: agora }}
      rotuloSalvar="Salvar e gerar etiqueta"
      salvar={async (entrada, obraId) => {
        const r = await registrarAmostraAction(obraAtiva ?? obraId, entrada);
        if (r.ok) router.push(`/etiquetas/amostra?amostra=${r.id}`);
        return r;
      }}
    />
  );
}
