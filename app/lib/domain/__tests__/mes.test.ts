import { describe, it, expect } from "vitest";
import { inicioMesSeguinte } from "../mes";

describe("inicioMesSeguinte", () => {
  it.each([
    ["2026-01", "2026-02-01"],
    ["2026-02", "2026-03-01"],
    ["2024-02", "2024-03-01"],
    ["2026-04", "2026-05-01"],
    ["2026-06", "2026-07-01"],
    ["2026-09", "2026-10-01"],
    ["2026-11", "2026-12-01"],
    ["2026-12", "2027-01-01"],
  ])("%s -> %s", (mes, esperado) => {
    expect(inicioMesSeguinte(mes)).toBe(esperado);
  });
});
