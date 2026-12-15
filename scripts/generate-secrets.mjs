// Prints the three secrets the Convex deployment needs, ready to paste into
// the Convex dashboard (Settings → Environment Variables).
// Run: node scripts/generate-secrets.mjs
import { randomBytes } from "node:crypto";
import { exportJWK, exportPKCS8, generateKeyPair } from "jose";

const keys = await generateKeyPair("RS256", { extractable: true });
const privateKey = await exportPKCS8(keys.privateKey);
const publicKey = await exportJWK(keys.publicKey);
const jwks = JSON.stringify({ keys: [{ use: "sig", ...publicKey }] });

console.log("JWT_PRIVATE_KEY");
console.log(privateKey.trimEnd().replace(/\n/g, " "));
console.log("\nJWKS");
console.log(jwks);
console.log("\nINGEST_SECRET  (also give this to both bots as PLATFORM_INGEST_SECRET)");
console.log(randomBytes(32).toString("base64url"));
