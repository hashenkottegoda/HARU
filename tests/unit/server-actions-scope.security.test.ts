// Security review (M1): tests/unit/authz-coverage.test.ts only scans src/features/*/actions.ts
// and only `export async function` declarations. A Server Action anywhere else (an inline
// "use server" in a page or component, or a "use server" file outside features/) or exported
// with `export { … }` would be callable by anyone (Server Actions can be POSTed to any route,
// including /login, which proxy.ts doesn't cover) without being checked. This pins the scope.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const sources = readdirSync(path.join(root, "src"), { recursive: true, encoding: "utf8" })
  .filter((file) => /\.(ts|tsx)$/.test(file) && !/\.test\.tsx?$/.test(file))
  .filter((file) => !file.startsWith(`generated${path.sep}`))
  .map((file) => path.join("src", file));
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const USE_SERVER = /^\s*["']use server["'];?\s*$/m;

describe("Server Action scope (security)", () => {
  it('"use server" appears only as the directive of src/features/*/actions.ts', () => {
    const offenders = sources.filter(
      (file) => USE_SERVER.test(read(file)) && !/^src\/features\/[^/]+\/actions\.ts$/.test(file),
    );
    expect(offenders).toEqual([]);
  });

  it("actions files export only `export async function` declarations", () => {
    const actionFiles = sources.filter((f) => /^src\/features\/[^/]+\/actions\.ts$/.test(f));
    expect(actionFiles.length).toBeGreaterThan(0);
    for (const file of actionFiles) {
      const exports = read(file).match(/^export\s+\S+(?:\s+\S+)?/gm) ?? [];
      expect(
        exports.filter((e) => !/^export async function/.test(e) && !/^export type/.test(e)),
        file,
      ).toEqual([]);
    }
  });

  it('requireAdmin()/getAdmin() never run inside a "use cache" file or function', () => {
    const offenders = sources.filter((file) => {
      const source = read(file);
      return (
        /^\s*["']use cache(?::[^"']*)?["'];?\s*$/m.test(source) &&
        /\b(?:requireAdmin|getAdmin)\(/.test(source)
      );
    });
    expect(offenders).toEqual([]);
  });
});
