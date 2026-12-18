import type { Lang } from "./types.js";

export interface Options {
  lang?: Lang;
  yes: boolean;
  target: "auto" | "docker" | "native";
  model?: string;
  env?: string;
  build?: boolean;
  download?: boolean;
  write: boolean;
  help: boolean;
}

export interface ArgError {
  error: "unknown_flag" | "bad_value" | "missing_value";
  detail: string;
}

const WITH_VALUE = new Set(["--lang", "--target", "--model", "--env"]);

export function parseArgs(argv: string[]): Options | ArgError {
  const o: Options = { yes: false, target: "auto", write: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    let flag = argv[i]!;
    let value: string | undefined;
    const eq = flag.indexOf("=");
    if (flag.startsWith("--") && eq > 0) {
      value = flag.slice(eq + 1);
      flag = flag.slice(0, eq);
    }
    if (WITH_VALUE.has(flag) && value === undefined) {
      value = argv[++i];
      if (value === undefined) return { error: "missing_value", detail: flag };
    }
    switch (flag) {
      case "--lang":
        if (value !== "id" && value !== "en") return { error: "bad_value", detail: `--lang ${value}` };
        o.lang = value;
        break;
      case "--target":
        if (value !== "auto" && value !== "docker" && value !== "native") return { error: "bad_value", detail: `--target ${value}` };
        o.target = value;
        break;
      case "--model":
        o.model = value;
        break;
      case "--env":
        o.env = value;
        break;
      case "--yes":
      case "-y":
        o.yes = true;
        break;
      case "--build":
        o.build = true;
        break;
      case "--no-build":
        o.build = false;
        break;
      case "--download":
        o.download = true;
        break;
      case "--no-download":
        o.download = false;
        break;
      case "--no-write":
        o.write = false;
        break;
      case "--help":
      case "-h":
        o.help = true;
        break;
      default:
        return { error: "unknown_flag", detail: flag };
    }
  }
  return o;
}
