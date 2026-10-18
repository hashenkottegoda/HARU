// Development sample data: `pnpm db:seed`. Never run against production.
// M1 seeds the oven rate setting; sample ingredients and recipes come in M11.
import "dotenv/config";

function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed: NODE_ENV is production.");
  }
  console.log("Nothing to seed yet: the schema has no tables (M0).");
}

main();
