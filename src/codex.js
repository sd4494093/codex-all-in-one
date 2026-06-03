import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { importWellauOpenAIKeysToCcSwitch, loginWellau } from "./auth.js";
import { queueApp, openQueuedApps } from "./appLauncher.js";
import { installCcSwitch } from "./ccSwitchInstaller.js";
import { installOfficialNpmCli, verifyCli } from "./npmCli.js";
import { assertNodeAndNpm } from "./runtime.js";
import { capture, commandWorks, downloadFile, runExecutable, runOptional, runStreaming } from "./system.js";
import { fail, info, ok, startTui, step, stopTui } from "./ui.js";

const TOTAL_STEPS = 8;
const CODEX_WINDOWS_MSIX_URL = "https://codexapp.agentsmirror.com/latest/win";
const CODEX_CLI = {
  totalSteps: TOTAL_STEPS,
  command: "codex",
  packageName: "@openai/codex",
  displayName: "Codex CLI",
  installStep: 2,
  installTitle: "安装官方 OpenAI Codex CLI",
  verifyStep: 3,
  verifyTitle: "验证 Codex CLI"
};

function codexWindowsPaths() {
  return [
    `${process.env.LOCALAPPDATA || ""}\\Programs\\Codex\\Codex.exe`,
    `${process.env.LOCALAPPDATA || ""}\\Codex\\Codex.exe`,
    `${process.env.ProgramFiles || "C:\\Program Files"}\\Codex\\Codex.exe`,
    `${process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)"}\\Codex\\Codex.exe`
  ].filter(Boolean);
}

function escapePowerShellSingleQuoted(value) {
  return value.replace(/'/g, "''");
}

function installedCodexWindowsPackage() {
  return capture("powershell.exe", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    "(Get-AppxPackage | Where-Object { $_.Name -eq 'OpenAI.Codex' -or $_.PackageFullName -like 'OpenAI.Codex_*' } | Select-Object -First 1 -ExpandProperty PackageFullName)"
  ], { shell: false });
}

function codexWindowsAppId() {
  return capture("powershell.exe", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    "(Get-StartApps | Where-Object { $_.Name -like '*Codex*' } | Select-Object -First 1 -ExpandProperty AppID)"
  ], { shell: false });
}

function installedCodexWindowsPath() {
  return codexWindowsPaths().find((path) => existsSync(path)) || null;
}

function installedCodexWindowsApp() {
  const path = installedCodexWindowsPath();
  if (path) {
    return { type: "path", value: path };
  }

  const packageName = installedCodexWindowsPackage();
  if (packageName) {
    return { type: "package", value: packageName };
  }

  return null;
}

function queueCodexWindowsApp(flags, installed) {
  if (installed?.type === "path") {
    queueApp(flags, installed.value);
    return;
  }

  const appId = codexWindowsAppId();
  if (appId) {
    queueApp(flags, `shell:AppsFolder\\${appId}`);
  }
}

async function ensureCodexDesktopWindows(flags) {
  const existing = installedCodexWindowsApp();
  if (existing) {
    ok(`已检测到 Codex Desktop，跳过安装: ${existing.value}`);
    queueCodexWindowsApp(flags, existing);
    return;
  }

  const msixPath = join(tmpdir(), "OpenAI.Codex.latest.msix");
  info("来源: Codex App Mirror R2");
  await downloadFile(CODEX_WINDOWS_MSIX_URL, msixPath, flags);
  await runExecutable("powershell.exe", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    `Add-AppxPackage -Path '${escapePowerShellSingleQuoted(msixPath)}'`
  ], { ...flags, activityLabel: "注册 Codex Desktop" });

  const installed = installedCodexWindowsApp();
  if (installed) {
    queueCodexWindowsApp(flags, installed);
    ok("Codex Desktop 已安装");
    return;
  }

  fail("Codex Desktop MSIX 安装后仍未检测到 Codex。请检查 Windows AppX/MSIX 安装策略。");
}

async function installCodexDesktop(flags) {
  step(4, TOTAL_STEPS, "安装 Codex Desktop");

  if (flags.skipApp) {
    info("检测到 --no-app，跳过 Codex Desktop。");
    return;
  }

  if (!commandWorks("codex")) {
    fail("PATH 中找不到 Codex CLI。");
  }

  if (process.platform === "win32") {
    const existing = installedCodexWindowsApp();
    if (existing) {
      ok(`已检测到 Codex Desktop，跳过下载和安装: ${existing.value}`);
      queueCodexWindowsApp(flags, existing);
      return;
    }
  }

  if (process.platform === "darwin" && existsSync("/Applications/Codex.app")) {
    ok("已检测到 /Applications/Codex.app，跳过下载和安装");
    queueApp(flags, "/Applications/Codex.app");
    return;
  }

  if (process.platform === "win32") {
    await ensureCodexDesktopWindows(flags);
    return;
  }

  info('执行官方 "codex app" 命令。');
  const result = await runStreaming("codex", ["app"], { ...flags, activityLabel: "安装 Codex Desktop" });
  if (result.error || result.status !== 0) {
    fail('无法自动完成 "codex app"。请打开官方 Codex 页面: https://developers.openai.com/codex/', result.status ?? 1);
  }

  ok("Codex Desktop 命令已完成");
  if (process.platform === "darwin" && existsSync("/Applications/Codex.app")) {
    await runOptional("osascript", ["-e", 'tell application "Codex" to quit'], { ...flags, quiet: true });
    queueApp(flags, "/Applications/Codex.app");
  }
}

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
  await importWellauOpenAIKeysToCcSwitch(session?.token, { dryRun: flags.dryRun, totalSteps: TOTAL_STEPS, stepIndex: 7 });
}

export async function installCodex(rawFlags, options = {}) {
  const flags = parseFlags(rawFlags);

  startTui({
    title: options.title ?? "Wellau Installer - Codex",
    subtitle: options.subtitle ?? "",
    steps: [
      "检查 Node.js 和 npm",
      "安装官方 OpenAI Codex CLI",
      "验证 Codex CLI",
      "安装 Codex Desktop",
      "安装 CC Switch",
      "登录 Wellau",
      "导入 KEY",
      "完成"
    ]
  });

  try {
    assertNodeAndNpm({ stepIndex: 1, totalSteps: TOTAL_STEPS });
    await installOfficialNpmCli(CODEX_CLI, flags);
    await verifyCli(CODEX_CLI, flags);
    await installCodexDesktop(flags);
    await installCcSwitch(flags, { stepIndex: 5, totalSteps: TOTAL_STEPS });
    await loginAndImportKeys(flags);

    step(8, TOTAL_STEPS, "完成");
    await openQueuedApps(flags);
    ok(options.completeMessage ?? "Codex 分支全部步骤已完成");
  } finally {
    stopTui();
  }
}
