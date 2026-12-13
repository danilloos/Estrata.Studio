"use client";

import { useState } from "react";
import { Tabs, TabPanel } from "@/components/ui/Tabs";
import { EnsaioFormPanel } from "./EnsaioFormPanel";
import { EnsaioListagem } from "./EnsaioListagem";
import { EnsaioCampoFormPanel } from "../ensaios_campo/EnsaioCampoFormPanel";
import { EnsaioCampoListagem } from "../ensaios_campo/EnsaioCampoListagem";
import type { EnsaioListagemProps } from "./EnsaioListagem";
import type { EnsaioFormPanelProps } from "./EnsaioFormPanel";
import type { EnsaioCampoListagemProps } from "../ensaios_campo/EnsaioCampoListagem";
import type { EnsaioCampoFormPanelProps } from "../ensaios_campo/EnsaioCampoFormPanel";

/**
 * EnsaiosTabs (T-95) — unifica Ensaios (laboratório) + Ensaios de campo
 * numa página só, mesmo nó da cadeia de rastreabilidade (pós-Aplicação),
 * tabelas diferentes (`ensaio`/`ensaio_campo`).
 *
 * Mesmo padrão de `InsumosPanel` (T-93, Ligantes/Materiais pétreos): casca
 * `<Tabs>` fina sobre os 2 pares FormPanel+Listagem já existentes, sem
 * alterar a lógica interna de nenhum dos dois. Radix `Tabs.Content` só
 * monta a aba ativa — sem colisão de searchParams entre as 2 listagens
 * (cada uma já usava seus próprios params, page/etapa/parecer só existem
 * no lado laboratório).
 */
export function EnsaiosTabs({
  laboratorio,
  campo,
}: {
  laboratorio: EnsaioListagemProps & EnsaioFormPanelProps;
  campo: EnsaioCampoListagemProps & EnsaioCampoFormPanelProps;
}) {
  const [tab, setTab] = useState("laboratorio");

  return (
    <Tabs
      items={[
        { value: "laboratorio", label: "Laboratório" },
        { value: "campo", label: "Campo" },
      ]}
      value={tab}
      onValueChange={setTab}
    >
      <TabPanel value="laboratorio">
        <div className="space-y-4">
          <EnsaioFormPanel {...laboratorio} />
          <EnsaioListagem {...laboratorio} />
        </div>
      </TabPanel>
      <TabPanel value="campo">
        <div className="space-y-4">
          <EnsaioCampoFormPanel {...campo} />
          <EnsaioCampoListagem {...campo} />
        </div>
      </TabPanel>
    </Tabs>
  );
}
