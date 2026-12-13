"use client";

import { useState } from "react";
import { Tabs, TabPanel } from "@/components/ui/Tabs";
import { LigantesCatalogoPanel } from "./LigantesCatalogoPanel";
import { MateriaisPetreoPanel } from "./MateriaisPetreoPanel";
import type { LiganteCatalogoRow, MaterialPetreoRow } from "@/lib/insumo/schema";

export function InsumosPanel({
  ligantesIniciais,
  petreosIniciais,
}: {
  ligantesIniciais: LiganteCatalogoRow[];
  petreosIniciais: MaterialPetreoRow[];
}) {
  const [tab, setTab] = useState("ligantes");

  return (
    <Tabs
      items={[
        { value: "ligantes", label: "Ligantes e emulsões" },
        { value: "petreos", label: "Materiais pétreos" },
      ]}
      value={tab}
      onValueChange={setTab}
    >
      <TabPanel value="ligantes">
        <LigantesCatalogoPanel rows={ligantesIniciais} />
      </TabPanel>
      <TabPanel value="petreos">
        <MateriaisPetreoPanel rows={petreosIniciais} />
      </TabPanel>
    </Tabs>
  );
}
