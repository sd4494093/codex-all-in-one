import { importWellauAnthropicKeysToCcSwitch, loginWellau } from "./auth.js";
import { openQueuedApps } from "./appLauncher.js";
import { installClaudeDesktop } from "./claudeDesktop.js";
import { installCcSwitch } from "./ccSwitchInstaller.js";
import { installOfficialNpmCli, verifyCli } from "./npmCli.js";
import { assertNodeAndNpm } from "./runtime.js";
import { info, ok, startTui, step, stopTui } from "./ui.js";

const TOTAL_STEPS = 8;
const CLAUDE_CLI = {
  totalSteps: TOTAL_STEPS,
  command: "claude",
  packageName: "@anthropic-ai/claude-code",
  displayName: "Claude Code CLI",
  installStep: 2,
  installTitle: "安装官方 Anthropic Claude Code CLI",
  verifyStep: 3,
  verifyTitle: "验证 Claude Code CLI"
};

function parseFlags(rawFlags) {
  return {
    dryRun: rawFlags.includes("--dry-run"),
    skipApp: rawFlags.includes("--no-app"),
    skipCcSwitch: rawFlags.includes("--no-cc-switch"),
    skipLogin: rawFlags.includes("--no-login"),
    appsToOpen: []
  };
}

async function loginAndImportKeys(flags) {
  if (flags.skipLogin) {
    step(6, TOTAL_STEPS, "跳过 Wellau 登录");
    info("检测到 --no-login。");
    ok("Wellau 登录已跳过");
    step(7, TOTAL_STEPS, "跳过导入 KEY");
    info("检测到 --no-login。");
    ok("KEY 导入已跳过");
    return;
  }

  const session = await loginWellau({ dryRun: flags.dryRun, totalSteps: TOTAL_STEPS, stepIndex: 6 });
  await importWellauAnthropicKeysToCcSwitch(session?.token, { dryRun: flags.dryRun, totalSteps: TOTAL_STEPS, stepIndex: 7 });
}

export async function installClaude(rawFlags, options = {}) {
  const flags = parseFlags(rawFlags);

  startTui({
    title: options.title ?? "Wellau Installer - Claude",
    subtitle: options.subtitle ?? "",
    steps: [
      "检查 Node.js 和 npm",
      "安装官方 Anthropic Claude Code CLI",
      "验证 Claude Code CLI",
      "安装 Claude Desktop",
      "安装 CC Switch",
      "登录 Wellau",
      "导入 KEY",
      "完成"
    ]
  });

  try {
    assertNodeAndNpm({ stepIndex: 1, totalSteps: TOTAL_STEPS });
    await installOfficialNpmCli(CLAUDE_CLI, flags);
    await verifyCli(CLAUDE_CLI, flags);
    await installClaudeDesktop(flags, { stepIndex: 4, totalSteps: TOTAL_STEPS });
    await installCcSwitch(flags, { stepIndex: 5, totalSteps: TOTAL_STEPS });
    await loginAndImportKeys(flags);

    step(8, TOTAL_STEPS, "完成");
    await openQueuedApps(flags);
    ok(options.completeMessage ?? "Claude 分支全部步骤已完成");
  } finally {
    stopTui();
  }
}
