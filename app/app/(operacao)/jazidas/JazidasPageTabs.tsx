"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { Tabs, TabPanel } from "@/components/ui/Tabs";
import { JazidasDashboardPanel, type JazidasDashboardPanelProps } from "./JazidasDashboardPanel";

/**
 * JazidasPageTabs (T-124) — casca de abas sobre a listagem `/jazidas`:
 * "Dashboard" (novo, gerencial) e "Catálogo" (cadastro + listagem
 * existentes, inalterados). Mesmo padrão de `JazidaDetalheTabs` — evita
 * empilhar dashboard + form + tabela numa página só.
 */
export interface JazidasPageTabsProps {
  dashboard: JazidasDashboardPanelProps;
  catalogo: ReactNode;
}

export function JazidasPageTabs({ dashboard, catalogo }: JazidasPageTabsProps) {
  const [tab, setTab] = useState("dashboard");

  return (
    <Tabs
      items={[
        { value: "dashboard", label: "Dashboard" },
        { value: "catalogo", label: "Catálogo" },
      ]}
      value={tab}
      onValueChange={setTab}
    >
      <TabPanel value="dashboard">
        <JazidasDashboardPanel {...dashboard} />
      </TabPanel>
      <TabPanel value="catalogo">{catalogo}</TabPanel>
    </Tabs>
  );
}
