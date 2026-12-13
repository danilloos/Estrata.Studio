import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Tabs, TabPanel } from "../Tabs";

const ITEMS = [
  { value: "dados", label: "Dados" },
  { value: "anexos", label: "Anexos" },
  { value: "historico", label: "Histórico" },
];

describe("Tabs", () => {
  it("renderiza os 3 triggers", () => {
    render(
      <Tabs items={ITEMS} value="dados" onValueChange={() => {}}>
        <TabPanel value="dados">conteúdo dados</TabPanel>
        <TabPanel value="anexos">conteúdo anexos</TabPanel>
        <TabPanel value="historico">conteúdo histórico</TabPanel>
      </Tabs>
    );
    expect(screen.getByRole("tab", { name: "Dados" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Anexos" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Histórico" })).toBeInTheDocument();
  });

  it("só o painel ativo é visível", () => {
    render(
      <Tabs items={ITEMS} value="dados" onValueChange={() => {}}>
        <TabPanel value="dados">conteúdo dados</TabPanel>
        <TabPanel value="anexos">conteúdo anexos</TabPanel>
      </Tabs>
    );
    expect(screen.getByText("conteúdo dados")).toBeVisible();
    expect(screen.queryByText("conteúdo anexos")).not.toBeInTheDocument();
  });

  // Radix Tabs.Trigger reage a pointerdown, não a onClick sintético do jsdom
  // (mesma armadilha já documentada no Handoff a partir do FE02).
  it("clicar num trigger chama onValueChange com o value certo", () => {
    const onValueChange = vi.fn();
    render(
      <Tabs items={ITEMS} value="dados" onValueChange={onValueChange}>
        <TabPanel value="dados">conteúdo dados</TabPanel>
        <TabPanel value="anexos">conteúdo anexos</TabPanel>
      </Tabs>
    );
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Anexos" }));
    expect(onValueChange).toHaveBeenCalledWith("anexos");
  });

  it("trigger ativo tem aria-selected=true", () => {
    render(
      <Tabs items={ITEMS} value="anexos" onValueChange={() => {}}>
        <TabPanel value="dados">conteúdo dados</TabPanel>
        <TabPanel value="anexos">conteúdo anexos</TabPanel>
      </Tabs>
    );
    expect(screen.getByRole("tab", { name: "Anexos" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(screen.getByRole("tab", { name: "Dados" })).toHaveAttribute(
      "aria-selected",
      "false"
    );
  });
});
