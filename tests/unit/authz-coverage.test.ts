// ARCHITECTURE §9: authorization happens on the server in every data-loading page, every route
// handler and every Server Action. Hiding navigation or the proxy redirect is not enough.
// This scans the source so a new page or handler can't be added without the check.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");

function files(dir: string, match: RegExp): string[] {
  return readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((file) => match.test(path.basename(file)))
    .map((file) => path.join(dir, file));
}

const read = (file: string) => readFileSync(path.join(root, file), "utf8");

describe("server-side authorization coverage", () => {
  const pages = files("src/app/(admin)", /^page\.tsx$/);

  it("finds the admin pages", () => {
    expect(pages.length).toBeGreaterThanOrEqual(7);
  });

  it.each(pages)("%s awaits requireAdmin()", (file) => {
    expect(read(file)).toMatch(/await requireAdmin\(\)/);
  });

  it("the admin layout renders the requireAdmin() account menu", () => {
    expect(read("src/app/(admin)/layout.tsx")).toMatch(/<AccountMenu \/>/);
    expect(read("src/features/auth/components/AccountMenu.tsx")).toMatch(/await requireAdmin\(\)/);
  });

  const routes = files("src/app", /^route\.ts$/);

  it.each(routes.filter((f) => !f.includes(path.join("api", "auth"))))(
    "%s calls requireAdmin() or getAdmin()",
    (file) => {
      expect(read(file)).toMatch(/await (?:requireAdmin|getAdmin)\(\)/);
    },
  );

  it("the auth route handler only forwards the sign-in endpoint", () => {
    const source = read("src/app/api/auth/[...all]/route.ts");
    expect(source).toMatch(/PUBLIC_ENDPOINTS = new Set\(\["\/api\/auth\/sign-in\/email"\]\)/);
  });

  const actionFiles = files("src/features", /^actions\.ts$/);

  it.each(actionFiles)("every exported action in %s starts with requireAdmin()", (file) => {
    const source = read(file);
    const bodies = [...source.matchAll(/export async function (\w+)\([^)]*\)[^\n]*\{\n\s*(.+)/g)];
    expect(bodies.length).toBeGreaterThan(0);
    for (const [, name, firstLine] of bodies) {
      expect({ name, firstLine }).toEqual({
        name,
        firstLine: expect.stringMatching(/requireAdmin\(\)/),
      });
    }
    // No other kinds of export (const arrow functions would dodge the check above).
    expect(source).not.toMatch(/export (?:const|let|default)/);
  });

  it("no sign-up page or route exists", () => {
    const all = readdirSync(path.join(root, "src/app"), { recursive: true, encoding: "utf8" });
    expect(all.filter((f) => /sign-?up|register/i.test(f))).toEqual([]);
  });
});
