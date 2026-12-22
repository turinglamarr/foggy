import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const lockfilePath = resolve(process.cwd(), "package-lock.json");
const lockfile = JSON.parse(readFileSync(lockfilePath, "utf8"));
const packages = lockfile.packages ?? {};

const missing = Object.entries(packages).filter(([key, entry]) => {
  if (key === "" || entry?.link === true) {
    return false;
  }
  return typeof entry?.resolved !== "string" || typeof entry?.integrity !== "string";
});

if (missing.length > 0) {
  const preview = missing
    .slice(0, 20)
    .map(([key]) => key)
    .join("\n");
  console.error(
    `package-lock.json is missing resolved/integrity on ${missing.length} entries:\n${preview}`
  );
  process.exit(1);
}

console.log("package-lock.json integrity check passed: 0 missing resolved/integrity entries");
