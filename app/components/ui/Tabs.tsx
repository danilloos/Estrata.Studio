"use client";

import * as RadixTabs from "@radix-ui/react-tabs";
import clsx from "clsx";

/**
 * Tabs padronizado (T-87b) — DS §10.3 "Tabs padronizado".
 *
 * Wrapper fino sobre `@radix-ui/react-tabs` (já usado pelo FE02) — este
 * arquivo existe pra padronizar a CASCA visual (traço de 3px em tinta), não pra reimplementar a mecânica de tabs que o Radix já resolve.
 */
export interface TabItem {
  value: string;
  label: string;
  /** Marca a aba com erro (dot + texto para leitor de tela) — status nunca só por cor. */
  alerta?: boolean;
}

export function Tabs({
  items,
  value,
  onValueChange,
  children,
}: {
  items: TabItem[];
  value: string;
  onValueChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <RadixTabs.Root value={value} onValueChange={onValueChange}>
      <RadixTabs.List
        data-tabs-list
        className="flex items-center gap-1 border-b border-data"
      >
        {items.map((item) => (
          <RadixTabs.Trigger
            key={item.value}
            value={item.value}
            className={clsx(
              "min-h-11 lg:min-h-0 px-3.5 py-2 text-app-body font-medium -mb-px border-b-[3px] border-transparent",
              "text-lichen hover:text-forest-ink transition-colors",
              "data-[state=active]:text-forest-ink data-[state=active]:font-bold data-[state=active]:border-forest-ink"
            )}
          >
            {item.label}
            {item.alerta && (
              <>
                <span aria-hidden className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-status-block-dot align-middle" />
                <span className="sr-only"> — com erro</span>
              </>
            )}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {children}
    </RadixTabs.Root>
  );
}

export function TabPanel({
  value,
  children,
}: {
  value: string;
  children: React.ReactNode;
}) {
  return (
    <RadixTabs.Content value={value} className="pt-4">
      {children}
    </RadixTabs.Content>
  );
}
