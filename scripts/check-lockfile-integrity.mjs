import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const INTEGRITY_PATTERN = /^sha(256|384|512)-/;
const REGISTRY_PREFIX = "https://registry.npmjs.org/";

const lockfilePath = resolve(
  process.cwd(),
  process.argv[2] ?? "package-lock.json"
);
const lockfile = JSON.parse(readFileSync(lockfilePath, "utf8"));
const packages = lockfile.packages ?? {};

const isValidIntegrity = (integrity) =>
  typeof integrity === "string" &&
  integrity.length > 0 &&
  INTEGRITY_PATTERN.test(integrity);

const isRegistryResolved = (resolved) =>
  typeof resolved === "string" && resolved.startsWith(REGISTRY_PREFIX);

const invalid = Object.entries(packages).filter(([key, entry]) => {
  if (key === "") {
    return false;
  }
  if (entry?.link === true) {
    return true;
  }
  return !isRegistryResolved(entry?.resolved) || !isValidIntegrity(entry?.integrity);
});

if (invalid.length > 0) {
  const preview = invalid
    .slice(0, 20)
    .map(([key]) => key)
    .join("\n");
  console.error(
    `package-lock.json has ${invalid.length} invalid entries:\n${preview}`
  );
  process.exit(1);
}

console.log(
  "package-lock.json integrity check passed: 0 invalid resolved/integrity/link entries"
);
