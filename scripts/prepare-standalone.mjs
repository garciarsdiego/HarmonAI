import { cpSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const copies = [
  [".next/static", ".next/standalone/.next/static"],
  ["public", ".next/standalone/public"],
];

for (const [source, destination] of copies) {
  const from = resolve(source);
  if (!existsSync(from)) throw new Error(`Missing standalone asset source: ${source}`);
  cpSync(from, resolve(destination), { recursive: true, force: true });
}
