// Create an admin, or reset an existing admin's name and password: `pnpm admin:create`
// (add `--reset` to reset). There is no sign-up page (ARCHITECTURE §9, D-04).
//
// Interactive: prompts for name, email and password; the password is never echoed.
// Non-interactive (stdin is not a terminal): reads the same four lines from stdin, e.g. for tests.
import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { createAdmin, resetAdmin } from "@/features/auth/service";
import { PASSWORD_MIN_LENGTH } from "@/features/auth/schemas";

type Answers = { name: string; email: string; password: string; confirm: string };

async function promptTerminal(): Promise<Answers> {
  // Writes go through this stream so the password prompt can hide what is typed.
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  const secret = async (question: string) => {
    process.stdout.write(question);
    muted = true;
    const answer = await rl.question("");
    muted = false;
    process.stdout.write("\n");
    return answer;
  };
  try {
    const name = await rl.question("Name: ");
    const email = await rl.question("Email: ");
    const password = await secret(`Password (at least ${PASSWORD_MIN_LENGTH} characters): `);
    const confirm = await secret("Repeat password: ");
    return { name, email, password, confirm };
  } finally {
    rl.close();
  }
}

async function readStdin(): Promise<Answers> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const [name = "", email = "", password = "", confirm = ""] = Buffer.concat(chunks)
    .toString("utf8")
    .split(/\r?\n/);
  return { name, email, password, confirm };
}

async function main(): Promise<number> {
  const reset = process.argv.includes("--reset");
  const answers = process.stdin.isTTY ? await promptTerminal() : await readStdin();
  if (answers.password !== answers.confirm) {
    console.error("✘ The passwords don't match. Nothing was changed.");
    return 1;
  }

  const input = { name: answers.name, email: answers.email, password: answers.password };
  const result = reset ? await resetAdmin(input) : await createAdmin(input);
  if (!result.ok) {
    console.error(`✘ ${result.message}`);
    for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) {
      console.error(`  ${field}: ${messages.join(", ")}`);
    }
    return 1;
  }

  const email = answers.email.trim().toLowerCase();
  if ("revokedSessions" in result.data) {
    console.log(
      `✔ Reset the admin ${email}. Signed out of ${result.data.revokedSessions} session(s).`,
    );
  } else {
    console.log(`✔ Created the admin ${email}. They can sign in at /login.`);
  }
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    // Only the message: never the input, which holds the password.
    console.error(`✘ ${error instanceof Error ? error.message : "Unexpected error"}`);
    process.exit(1);
  });
