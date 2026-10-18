// Security review (M0): attempts to get around the raw-SQL ban and the Prisma import boundary
// (CLAUDE.md "Security rules", ARCH §9 "SQL"). Every case must stay blocked, including the
// gaps found in the M0 review (marked "Was a gap"), which the ESLint config now closes.
//
// Lives in tests/helpers/ because that is the only tests/ folder the `unit` project collects.
import path from "node:path";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
// Cold ESLint start-up (type-aware configs) can take >5 s on a loaded machine.
const TIMEOUT = 60_000;
let eslint: ESLint;

beforeAll(() => {
  eslint = new ESLint({ cwd: root });
});

async function errors(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  return (result?.messages ?? []).filter((m) => m.severity === 2).map((m) => m.ruleId ?? "fatal");
}

const SERVICE = "src/features/inventory/service.ts";
const ACTIONS = "src/features/inventory/actions.ts";

describe("raw SQL escape hatches: bypass attempts that stay blocked", () => {
  it.each([
    [
      "a template-literal computed key",
      "declare const db: { $queryRawUnsafe(q: string): unknown };\nexport const x = db[`$queryRawUnsafe`]('select 1');",
    ],
    [
      "a call on the transaction client",
      "declare const db: { $transaction<T>(f: (tx: { $executeRawUnsafe(q: string): T }) => T): T };\nexport const x = db.$transaction((tx) => tx.$executeRawUnsafe('x'));",
    ],
    [
      "optional chaining",
      "declare const db: { $queryRawUnsafe?(q: string): unknown };\nexport const x = db.$queryRawUnsafe?.('select 1');",
    ],
  ])("rejects %s", { timeout: TIMEOUT }, async (_label, code) => {
    expect(await errors(SERVICE, code)).toContain("no-restricted-properties");
  });

  // Was a gap (Medium): Prisma.raw() inserts an unescaped string into a tagged $queryRaw, which
  // is exactly what $queryRawUnsafe does. Now banned.
  it("rejects Prisma.raw() inside a tagged $queryRaw", { timeout: TIMEOUT }, async () => {
    const code = `import { Prisma } from "@/generated/prisma/client";
declare const db: { $queryRaw(s: TemplateStringsArray, ...v: unknown[]): unknown };
export const list = (sort: string) => db.$queryRaw\`SELECT * FROM ingredients ORDER BY \${Prisma.raw(sort)}\`;`;
    expect(await errors(SERVICE, code)).not.toEqual([]);
  });
});

describe("Prisma import boundary: bypass attempts that stay blocked", () => {
  it.each([
    ["src/components/data/Probe.tsx", `import { db } from "../../lib/db";\nexport const x = db;`],
    [ACTIONS, `export const x = import("@/lib/db");`],
    [ACTIONS, `export { db } from "@/lib/db";`],
    [ACTIONS, `export * from "@/generated/prisma/client";`],
  ])("rejects it in %s", { timeout: TIMEOUT }, async (file, code) => {
    const found = await errors(file, code);
    expect(found.some((r) => r === "no-restricted-imports" || r === "no-restricted-syntax")).toBe(
      true,
    );
  });

  it("rejects require() of the Prisma client", { timeout: TIMEOUT }, async () => {
    const code = `const p = require("@prisma/client");\nexport const x = p;`;
    expect(await errors(ACTIONS, code)).toContain("@typescript-eslint/no-require-imports");
  });

  // Was a gap (Low): "**/lib/db" does not match a sibling import "./db" or "../db", so any
  // src/lib/** helper (e.g. the planned src/lib/auth/guard.ts) can import the client unflagged
  // and re-export it to actions/components.
  it.each([
    ["src/lib/probe.ts", `import { db } from "./db";\nexport const x = db;`],
    ["src/lib/auth/probe.ts", `import { db } from "../db";\nexport const x = db;`],
  ])("rejects a sibling-relative import in %s", { timeout: TIMEOUT }, async (file, code) => {
    expect(await errors(file, code)).toContain("no-restricted-imports");
  });

  // Was a gap (Low): the dynamic-import selector only matches string literals.
  it("rejects a template-literal dynamic import", { timeout: TIMEOUT }, async () => {
    const code = "export const x = import(`@/lib/db`);";
    expect(await errors(ACTIONS, code)).toContain("no-restricted-syntax");
  });
});
