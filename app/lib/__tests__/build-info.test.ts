import { describe, it, expect, afterEach } from "vitest";
import { getBuildNumber } from "../build-info";

describe("getBuildNumber", () => {
  const original = process.env.NEXT_PUBLIC_BUILD_NUMBER;

  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_BUILD_NUMBER;
    else process.env.NEXT_PUBLIC_BUILD_NUMBER = original;
  });

  it("sem env var (dev local) devolve 'dev'", () => {
    delete process.env.NEXT_PUBLIC_BUILD_NUMBER;
    expect(getBuildNumber()).toBe("dev");
  });

  it("com env var (build de produção) devolve o valor carimbado", () => {
    process.env.NEXT_PUBLIC_BUILD_NUMBER = "20260820.1432";
    expect(getBuildNumber()).toBe("20260820.1432");
  });
});
