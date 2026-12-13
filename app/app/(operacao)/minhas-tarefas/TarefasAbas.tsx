"use client";

import { useRouter } from "next/navigation";
import { Tabs, TabPanel } from "@/components/ui/Tabs";

/** Abas de /minhas-tarefas (T-275 M2). A aba vive na URL: `?aba=pendencias`. */
export type TarefasAba = "minhas" | "pendencias";

const ABAS = [
  { value: "minhas", label: "Minhas" },
  { value: "pendencias", label: "Pendências da obra" },
];

/**
 * Casca fina sobre o `<Tabs>` do DS: trocar de aba navega (a página servidor
 * carrega só os dados da aba ativa). O conteúdo da aba ativa vem como `children`.
 */
export function TarefasAbas({
  aba,
  children,
}: {
  aba: TarefasAba;
  children: React.ReactNode;
}) {
  const router = useRouter();
  return (
    <Tabs
      items={ABAS}
      value={aba}
      onValueChange={(v) =>
        router.push(v === "pendencias" ? "/minhas-tarefas?aba=pendencias" : "/minhas-tarefas")
      }
    >
      <TabPanel value={aba}>{children}</TabPanel>
    </Tabs>
  );
}
