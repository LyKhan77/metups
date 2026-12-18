import { readFileSync } from "node:fs";
import type { Analysis } from "../src/types.js";

export function fixture(name: string): Analysis {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")) as Analysis;
}
