// The repo has one .env, at its root (docs/STRUCTURE_AND_STACK.md). Next.js only reads .env files
// in the app's own folder, so next.config.ts, the scripts, Playwright and the test helpers import
// this first. Variables already set in the environment (CI, Docker) always win over the file.
import path from "node:path";
import { config } from "dotenv";

config({ path: path.resolve(import.meta.dirname, "../../.env"), quiet: true });
