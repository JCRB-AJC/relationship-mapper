#!/usr/bin/env node
/**
 * Creates a migration file from the difference between the database and
 * prisma/schema.prisma, without applying it.
 *
 * Why not `prisma migrate dev`: that command needs a shadow database and,
 * when it sees drift, offers to RESET the database it is pointed at. In this
 * project the local .env points at the production Neon database (there is no
 * separate dev database), so `migrate dev` is a foot-gun aimed at live donor
 * data. `migrate diff` only reads, and this script only writes a file.
 *
 * Usage:
 *   npm run db:migrate:new -- add_some_table
 *
 * Then review the generated SQL and apply it with:
 *   npm run db:migrate:deploy
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rawName = process.argv[2];

if (!rawName) {
  console.error("Give the migration a name, e.g.:\n  npm run db:migrate:new -- add_donation_audit_log");
  process.exit(1);
}

const name = rawName
  .trim()
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "_")
  .replace(/^_+|_+$/g, "");

if (!name) {
  console.error("That name has no usable characters in it.");
  process.exit(1);
}

let sql;
try {
  sql = execFileSync(
    "npx",
    [
      "prisma",
      "migrate",
      "diff",
      "--from-schema-datasource",
      "prisma/schema.prisma",
      "--to-schema-datamodel",
      "prisma/schema.prisma",
      "--script",
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
  );
} catch (error) {
  console.error("Could not diff the schema against the database:\n");
  console.error(error.stderr || error.message);
  process.exit(1);
}

if (!sql.trim() || /^--\s*This is an empty migration/i.test(sql.trim())) {
  console.log("No difference between the database and schema.prisma — nothing to migrate.");
  process.exit(0);
}

const destructive = /\bDROP\s+(TABLE|COLUMN)\b/i.test(sql);

const stamp = new Date()
  .toISOString()
  .replace(/[-:T]/g, "")
  .slice(0, 14);
const dir = path.join("prisma", "migrations", `${stamp}_${name}`);

fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "migration.sql"), sql);

console.log(`Created ${path.join(dir, "migration.sql")}`);
console.log(`  ${sql.trim().split("\n").length} lines`);

if (destructive) {
  console.log("");
  console.log("  *** This migration DROPS a table or column. Read it carefully");
  console.log("  *** before applying it — the local .env points at production.");
}

console.log("");
console.log("Next: review the SQL, commit the folder, then apply it with");
console.log("  npm run db:migrate:deploy");
