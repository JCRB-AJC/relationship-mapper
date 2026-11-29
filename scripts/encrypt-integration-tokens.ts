/**
 * One-time migration: encrypt the integration secrets already stored in
 * plain text in the `integration_token` table.
 *
 * Run it once ENCRYPTION_KEY is set, in the environment whose database you
 * want to convert:
 *
 *     npm run db:encrypt-tokens
 *
 * Safe to re-run. Rows already in the `enc.v1.` format are left alone, so a
 * second run reports nothing to do rather than double-encrypting. Nothing is
 * written unless at least one field of that row actually changes.
 *
 * NOTE: the local .env in this project points at the production database, so
 * running this locally converts production. That is usually what you want —
 * just be deliberate about it.
 */
import { PrismaClient } from "@prisma/client";
import {
  encryptSecret,
  isEncrypted,
  encryptionAvailable,
} from "../src/lib/encryption";

const prisma = new PrismaClient();

async function main() {
  if (!encryptionAvailable()) {
    console.error(
      "ENCRYPTION_KEY is not set, so there is nothing to encrypt with.\n" +
        "Generate one with:  openssl rand -base64 32\n" +
        "then add it to .env locally and to the Vercel project settings."
    );
    process.exit(1);
  }

  const tokens = await prisma.integrationToken.findMany({
    select: {
      id: true,
      provider: true,
      officeId: true,
      accessToken: true,
      refreshToken: true,
    },
  });

  console.log(`Found ${tokens.length} integration token row(s).`);

  let converted = 0;
  let alreadyDone = 0;
  let skippedChanged = 0;

  for (const token of tokens) {
    const accessNeeds = !!token.accessToken && !isEncrypted(token.accessToken);
    const refreshNeeds =
      !!token.refreshToken && !isEncrypted(token.refreshToken);

    if (!accessNeeds && !refreshNeeds) {
      alreadyDone++;
      continue;
    }

    // Conditional on the exact values read a moment ago. If the running app
    // rotated this token in between — QuickBooks and Constant Contact both
    // rotate on refresh — the row no longer matches, nothing is written, and
    // we skip it. Overwriting would replace a live token with an encrypted
    // copy of one the provider has already invalidated.
    const result = await prisma.integrationToken.updateMany({
      where: {
        id: token.id,
        accessToken: token.accessToken,
        refreshToken: token.refreshToken,
      },
      data: {
        ...(accessNeeds
          ? { accessToken: encryptSecret(token.accessToken) }
          : {}),
        ...(refreshNeeds
          ? { refreshToken: encryptSecret(token.refreshToken) }
          : {}),
      },
    });

    if (result.count === 0) {
      skippedChanged++;
      console.log(
        `  skipped ${token.provider} for office ${token.officeId} — it changed while this script was running; re-run to pick it up`
      );
      continue;
    }

    converted++;
    console.log(
      `  encrypted ${token.provider} for office ${token.officeId}` +
        ` (${[accessNeeds && "access", refreshNeeds && "refresh"]
          .filter(Boolean)
          .join(" + ")})`
    );
  }

  console.log(
    `\nDone. ${converted} row(s) encrypted, ${alreadyDone} already encrypted or empty.`
  );
  if (skippedChanged > 0) {
    console.log(
      `${skippedChanged} row(s) changed mid-run and were left alone. Re-run to encrypt them.`
    );
  }
}

main()
  .catch((error) => {
    console.error("Migration failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
