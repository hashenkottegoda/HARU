// QA2: CLAUDE.md "Use only the colour tokens from ARCH §7.2" and ARCH §7.2 "Components use
// only token utilities". The colour lint rule catches hex, rgb()/hsl()/oklch() and Tailwind
// palette classes, but CSS named colours bypass it. Lives in tests/helpers/ because the unit
// project collects *.test.ts there (vitest.config.ts).
import path from "node:path";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
let eslint: ESLint;

// Loading the ESLint config takes seconds; do it here (long hook timeout) rather than inside
// the first test, so the 5 s test timeout is not hit when other ESLint test files run in parallel.
beforeAll(async () => {
  eslint = new ESLint({ cwd: root });
  await eslint.lintText("export {};\n", {
    filePath: path.join(root, "src/components/qa2/Warm.tsx"),
  });
}, 60_000);

async function ruleIds(code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, {
    filePath: path.join(root, "src/components/qa2/Probe.tsx"),
  });
  return (result?.messages ?? []).filter((m) => m.severity === 2).map((m) => m.ruleId ?? "fatal");
}

describe("named CSS colours in components", () => {
  it.each([
    ["a named colour in a style prop", `export const A = () => <div style={{ color: "red" }} />;`],
    [
      "a named background in a style prop",
      `export const A = () => <div style={{ backgroundColor: "white" }} />;`,
    ],
    ["a named arbitrary Tailwind value", `export const A = () => <div className="bg-[red]" />;`],
    ["a named SVG fill", `export const A = () => <svg><path fill="black" /></svg>;`],
  ])("rejects %s", async (_label, code) => {
    expect(await ruleIds(code)).toContain("no-restricted-syntax");
  });

  it.each([
    ["currentColor", `export const A = () => <svg><path fill="currentColor" /></svg>;`],
    ["transparent", `export const A = () => <div className="bg-transparent" />;`],
    ["the word in text content", `export const A = () => <p>Red velvet cookies</p>;`],
  ])("still allows %s", async (_label, code) => {
    expect(await ruleIds(code)).toEqual([]);
  });
});
