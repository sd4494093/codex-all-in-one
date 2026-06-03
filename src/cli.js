import { installAll } from "./all.js";
import { loginCommand } from "./auth.js";
import { installClaude } from "./claude.js";
import { installCodex } from "./codex.js";
import { fail } from "./ui.js";

export function printUsage() {
  console.log(`用法:
  wellau codex install [--no-app] [--no-cc-switch] [--no-login] [--dry-run]
  wellau claude install [--no-app] [--no-cc-switch] [--no-login] [--dry-run]
  wellau all install [--no-app] [--no-cc-switch] [--no-login] [--dry-run]
  wellau auth login [--dry-run]
`);
}

export async function main(argv = process.argv.slice(2)) {
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h" || argv[0] === "help") {
    printUsage();
    return;
  }

  if (argv[0] === "codex" && argv[1] === "install") {
    await installCodex(argv.slice(2));
    return;
  }

  if (argv[0] === "auth" && argv[1] === "login") {
    await loginCommand(argv.slice(2));
    return;
  }

  if (argv[0] === "claude" && argv[1] === "install") {
    await installClaude(argv.slice(2));
    return;
  }

  if (argv[0] === "all" && argv[1] === "install") {
    await installAll(argv.slice(2));
    return;
  }

  fail(`未知命令: ${argv.join(" ")}`);
}
