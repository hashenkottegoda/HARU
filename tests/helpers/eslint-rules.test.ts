// QA: the project-specific ESLint rules from IMPLEMENTATION_PLAN M0 ("ESLint: ... rules banning
// $queryRawUnsafe/$executeRawUnsafe, hex colour literals in src/**/*.tsx, Prisma imports outside
// queries.ts/service.ts/lib/db.ts/prisma/scripts/tests, and parseFloat/Number( in *.calc.ts")
// and ARCH §7.2 ("forbid #[0-9a-f]{3,8} and [color: arbitrary values in src/**/*.tsx").
//
// Lives in tests/helpers/ because that is the only tests/ folder the `unit` project collects.
import path from "node:path";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
let eslint: ESLint;

// Loading the config cold takes seconds; do it in the hook (long timeout), not the first test.
beforeAll(async () => {
  eslint = new ESLint({ cwd: root });
  await eslint.lintText("export {};\n", { filePath: path.join(root, "src/warm-up.ts") });
}, 60_000);

async function errors(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  return (result?.messages ?? []).filter((m) => m.severity === 2).map((m) => m.ruleId ?? "fatal");
}

const COMPONENT = "src/components/qa/Probe.tsx";

describe("colour literals in .tsx", () => {
  it.each([
    ["arbitrary hex in className", `export const A = () => <div className="bg-[#fff]" />;`],
    ["upper-case hex", `export const A = () => <div className="text-[#FB2562]" />;`],
    ["8-digit hex", `export const A = () => <div className="bg-[#fb2562cc]" />;`],
    [
      "hex at the start of a className template literal",
      "export const A = ({ c }: { c: string }) => <div className={`bg-[#ffaa00] ${c}`} />;",
    ],
    [
      "hex after an expression in a template literal",
      "export const A = ({ c }: { c: string }) => <div className={`${c} text-[#FFF]`} />;",
    ],
    ["hex in a style prop", `export const A = () => <div style={{ color: "#fb2562" }} />;`],
    ["hex in an SVG fill", `export const A = () => <svg><path fill="#3A0A0A" /></svg>;`],
    [
      "hex in a cn() argument",
      `declare const cn: (...a: string[]) => string;
export const A = () => <div className={cn("p-2", "border-[#f0cdd4]")} />;`,
    ],
    ["[color: arbitrary value", `export const A = () => <div className="text-[color:red]" />;`],
    ["[rgb( arbitrary value", `export const A = () => <div className="bg-[rgb(1,2,3)]" />;`],
    [
      "[oklch( arbitrary value",
      `export const A = () => <div className="bg-[oklch(0.6_0.2_10)]" />;`,
    ],
  ])("rejects %s", async (_label, code) => {
    expect(await errors(COMPONENT, code)).toContain("no-restricted-syntax");
  });

  it.each([
    [
      "a token utility",
      `export const A = () => <div className="bg-primary text-primary-foreground" />;`,
    ],
    ["the skip-link fragment", `export const A = () => <a href="#main-content">Skip</a>;`],
    ["a token through var()", `export const A = () => <div className="bg-(--primary)" />;`],
  ])("allows %s", async (_label, code) => {
    expect(await errors(COMPONENT, code)).toEqual([]);
  });
});

describe("raw SQL escape hatches are banned everywhere", () => {
  it.each([
    [
      "src/features/inventory/service.ts",
      `declare const db: { $queryRawUnsafe(q: string): unknown };
export const x = db.$queryRawUnsafe("select 1");`,
    ],
    [
      "src/features/inventory/service.ts",
      `declare const db: { $executeRawUnsafe(q: string): unknown };
export const x = db.$executeRawUnsafe("select 1");`,
    ],
    [
      "src/features/inventory/service.ts",
      `declare const db: { $queryRawUnsafe(q: string): unknown };
export const x = db["$queryRawUnsafe"]("select 1");`,
    ],
    [
      "src/features/inventory/service.ts",
      `declare const db: { $executeRawUnsafe(q: string): unknown };
const { $executeRawUnsafe } = db;
export const x = $executeRawUnsafe;`,
    ],
    [
      "scripts/qa-probe.ts",
      `declare const db: { $executeRawUnsafe(q: string): unknown };
export const x = db.$executeRawUnsafe("select 1");`,
    ],
    [
      "tests/integration/qa-probe.test.ts",
      `declare const db: { $queryRawUnsafe(q: string): unknown };
export const x = db.$queryRawUnsafe("select 1");`,
    ],
  ])("rejects it in %s", async (file, code) => {
    expect(await errors(file, code)).toContain("no-restricted-properties");
  });
});

describe("Prisma imports", () => {
  it.each([
    ["src/features/inventory/actions.ts", `import { db } from "@/lib/db";\nexport const x = db;`],
    [
      "src/features/inventory/schemas.ts",
      `import { Prisma } from "@/generated/prisma/client";\nexport const x = Prisma;`,
    ],
    [
      "src/features/inventory/inventory.calc.ts",
      `import { Prisma } from "@prisma/client";\nexport const x = Prisma;`,
    ],
    [
      "src/features/inventory/components/List.tsx",
      `import { db } from "@/lib/db";\nexport const x = db;`,
    ],
    ["src/app/(admin)/inventory/page.tsx", `import { db } from "@/lib/db";\nexport const x = db;`],
    [
      "src/components/data/Money.tsx",
      `import { Prisma } from "@/generated/prisma";\nexport const x = Prisma;`,
    ],
  ])("are rejected in %s", async (file, code) => {
    expect(await errors(file, code)).toContain("no-restricted-imports");
  });

  it("are rejected through a relative path to the generated client", async () => {
    const code = `import { PrismaClient } from "../../generated/prisma/client";\nexport const x = PrismaClient;`;
    expect(await errors("src/features/inventory/actions.ts", code)).toContain(
      "no-restricted-imports",
    );
  });

  it.each([
    ["src/features/inventory/service.ts"],
    ["src/features/inventory/queries.ts"],
    ["src/lib/db.ts"],
    ["scripts/qa-probe.ts"],
    ["prisma/qa-probe.ts"],
    ["tests/integration/qa-probe.test.ts"],
  ])("are allowed in %s", async (file) => {
    const code = `import { PrismaClient } from "@/generated/prisma/client";\nexport const x = PrismaClient;`;
    expect(await errors(file, code)).not.toContain("no-restricted-imports");
  });
});

describe("number parsing in *.calc.ts", () => {
  it.each([
    ["parseFloat(", `export const f = (s: string) => parseFloat(s);`],
    ["Number(", `export const f = (s: string) => Number(s);`],
    ["Number.parseFloat(", `export const f = (s: string) => Number.parseFloat(s);`],
    ["parseInt(", `export const f = (s: string) => parseInt(s, 10);`],
  ])("rejects %s", async (_label, code) => {
    expect(await errors("src/features/inventory/stock.calc.ts", code)).toContain(
      "no-restricted-globals",
    );
  });

  it("does not apply outside *.calc.ts", async () => {
    const code = `export const f = (s: string) => Number(s);`;
    expect(await errors("src/components/qa/probe.ts", code)).toEqual([]);
  });
});
