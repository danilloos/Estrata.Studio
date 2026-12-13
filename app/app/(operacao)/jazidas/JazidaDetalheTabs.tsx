"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { Tabs, TabPanel } from "@/components/ui/Tabs";
import { CicloVidaPanel, type CicloVidaPanelProps } from "./CicloVidaPanel";
import { MatrizEvidenciasPanel, type MatrizEvidenciasPanelProps } from "./MatrizEvidenciasPanel";
import { NcsPanel, type NcsPanelProps } from "./NcsPanel";
import { AnalisePanel, type AnalisePanelProps } from "./AnalisePanel";

/**
 * JazidaDetalheTabs (T-122a) — casca de abas Radix sobre as 4 seções do
 * detalhe da jazida, mesmo padrão de `EnsaiosTabs`/`InsumosPanel`: os
 * painéis existentes (`cadastro`/`pontos`/`estudos`) são Server Components
 * renderizados em `page.tsx` e recebidos aqui como `children` prontos — só
 * `CicloVidaPanel` é montado diretamente aqui porque é Client Component
 * (precisa de estado local de formulário).
 *
 * Antes do T-122a as 4 seções ficavam empilhadas verticalmente na mesma
 * página — a Frente CLJ acrescenta ciclo de vida/matriz/NCs em cima disso, e
 * empilhar mais seções tornaria a página excessivamente longa (decisão
 * travada com o usuário: abas em vez de acordeão ou stack).
 *
 * T-122b acrescenta 2 abas (Matriz de evidências / NCs) em vez de embutir
 * na aba "Ciclo de vida": 31 itens da matriz + 4 etapas + lista de NCs numa
 * aba só ficaria densa demais pra escanear.
 */
export interface JazidaDetalheTabsProps {
  cadastro: ReactNode;
  cicloVida: CicloVidaPanelProps;
  matrizEvidencias: MatrizEvidenciasPanelProps;
  ncs: NcsPanelProps;
  analise: AnalisePanelProps;
  pontos: ReactNode;
  estudos: ReactNode;
}

export function JazidaDetalheTabs({
  cadastro,
  cicloVida,
  matrizEvidencias,
  ncs,
  analise,
  pontos,
  estudos,
}: JazidaDetalheTabsProps) {
  const [tab, setTab] = useState("cadastro");

  return (
    <Tabs
      items={[
        { value: "cadastro", label: "Cadastro" },
        { value: "ciclo-vida", label: "Ciclo de vida" },
        { value: "matriz", label: "Matriz de evidências" },
        { value: "ncs", label: "NCs" },
        { value: "analise", label: "Análise técnica" },
        { value: "pontos", label: "Pontos e camadas" },
        { value: "estudos", label: "Estudos" },
      ]}
      value={tab}
      onValueChange={setTab}
    >
      <TabPanel value="cadastro">{cadastro}</TabPanel>
      <TabPanel value="ciclo-vida">
        <CicloVidaPanel {...cicloVida} />
      </TabPanel>
      <TabPanel value="matriz">
        <MatrizEvidenciasPanel {...matrizEvidencias} />
      </TabPanel>
      <TabPanel value="ncs">
        <NcsPanel {...ncs} />
      </TabPanel>
      <TabPanel value="analise">
        <AnalisePanel {...analise} />
      </TabPanel>
      <TabPanel value="pontos">{pontos}</TabPanel>
      <TabPanel value="estudos">{estudos}</TabPanel>
    </Tabs>
  );
}
