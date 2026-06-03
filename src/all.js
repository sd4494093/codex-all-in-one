import {
  importWellauAnthropicKeysToCcSwitch,
  importWellauOpenAIKeysToCcSwitch,
  loginWellau
} from "./auth.js";
import { installClaude } from "./claude.js";
import { installCodex } from "./codex.js";
import { startTui, stopTui } from "./ui.js";

function withExtraFlags(rawFlags, extraFlags) {
  return [...new Set([...rawFlags, ...extraFlags])];
}

export async function installAll(rawFlags) {
  await installCodex(withExtraFlags(rawFlags, ["--no-login"]), {
    title: "Wellau Installer - Codex 1/2",
    subtitle: "",
    completeMessage: "Codex 完成"
  });
  await installClaude(withExtraFlags(rawFlags, ["--no-login"]), {
    title: "Wellau Installer - Claude 2/2",
    subtitle: "",
    completeMessage: "Claude 完成"
  });

  if (rawFlags.includes("--no-login")) {
    return;
  }

  startTui({
    title: "Wellau Installer - 登录",
    subtitle: "",
    steps: [
      "登录 Wellau",
      "导入 OpenAI KEY",
      "导入 Anthropic KEY"
    ]
  });

  try {
    const dryRun = rawFlags.includes("--dry-run");
    const session = await loginWellau({ dryRun, totalSteps: 3, stepIndex: 1 });
    await importWellauOpenAIKeysToCcSwitch(session?.token, { dryRun, totalSteps: 3, stepIndex: 2, stepTitle: "导入 OpenAI KEY" });
    await importWellauAnthropicKeysToCcSwitch(session?.token, { dryRun, totalSteps: 3, stepIndex: 3, stepTitle: "导入 Anthropic KEY" });
  } finally {
    stopTui();
  }
}
