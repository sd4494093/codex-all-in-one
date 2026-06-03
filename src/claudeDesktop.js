import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { queueApp } from "./appLauncher.js";
import { capture, downloadFile, run, runExecutable, runOptional } from "./system.js";
import { fail, info, ok, step } from "./ui.js";

const CLAUDE_MAC_DMG_URL = "https://claude.ai/api/desktop/darwin/universal/dmg/latest/redirect";
const CLAUDE_WINDOWS_X64_MSIX_URL = "https://claude.ai/api/desktop/win32/x64/msix/latest/redirect";
const CLAUDE_WINDOWS_ARM64_MSIX_URL = "https://claude.ai/api/desktop/win32/arm64/msix/latest/redirect";

function installedClaudeWindowsPath() {
  const candidates = [
    `${process.env.LOCALAPPDATA || ""}\\Programs\\Claude\\Claude.exe`,
    `${process.env.LOCALAPPDATA || ""}\\Claude\\Claude.exe`,
    `${process.env.LOCALAPPDATA || ""}\\AnthropicClaude\\Claude.exe`,
    `${process.env.ProgramFiles || "C:\\Program Files"}\\Claude\\Claude.exe`,
    `${process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)"}\\Claude\\Claude.exe`
  ].filter(Boolean);

  return candidates.find((path) => existsSync(path)) || null;
}

function escapePowerShellSingleQuoted(value) {
  return value.replace(/'/g, "''");
}

function installedClaudeWindowsPackage() {
  return capture("powershell.exe", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    "(Get-AppxPackage | Where-Object { $_.Name -like '*Claude*' -or $_.PackageFullName -like '*Claude*' } | Select-Object -First 1 -ExpandProperty PackageFullName)"
  ], { shell: false });
}

function claudeWindowsAppId() {
  return capture("powershell.exe", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    "(Get-StartApps | Where-Object { $_.Name -eq 'Claude' -or $_.Name -like '*Claude*' } | Select-Object -First 1 -ExpandProperty AppID)"
  ], { shell: false });
}

function installedClaudeWindowsApp() {
  const path = installedClaudeWindowsPath();
  if (path) {
    return { type: "path", value: path };
  }

  const packageName = installedClaudeWindowsPackage();
  if (packageName) {
    return { type: "package", value: packageName };
  }

  return null;
}

function queueClaudeWindowsApp(flags, installed) {
  if (installed?.type === "path") {
    queueApp(flags, installed.value);
    return;
  }

  const appId = claudeWindowsAppId();
  if (appId) {
    queueApp(flags, `shell:AppsFolder\\${appId}`);
  }
}

async function installClaudeDesktopMac(flags) {
  if (existsSync("/Applications/Claude.app")) {
    ok("已检测到 /Applications/Claude.app，跳过下载和安装");
    queueApp(flags, "/Applications/Claude.app");
    return;
  }

  const dmg = join(tmpdir(), "Claude-latest.dmg");
  const mountPoint = "/Volumes/Claude Installer";

  info("来源: Claude 官方下载页");
  await downloadFile(CLAUDE_MAC_DMG_URL, dmg, flags);
  await runOptional("hdiutil", ["detach", mountPoint], { ...flags, quiet: true });
  await run("rm", ["-rf", mountPoint], flags);
  await run("hdiutil", ["attach", dmg, "-nobrowse", "-quiet", "-mountpoint", mountPoint], flags);

  const appPath = flags.dryRun ? `${mountPoint}/Claude.app` : capture("find", [mountPoint, "-maxdepth", "2", "-type", "d", "-name", "Claude.app"]);
  if (!appPath) {
    await runOptional("hdiutil", ["detach", mountPoint], { ...flags, dryRun: false });
    fail("Claude 镜像中没有找到 Claude.app。");
  }

  const targetApp = `/Applications/${basename(appPath)}`;
  await run("sudo", ["rm", "-rf", targetApp], flags);
  await run("sudo", ["ditto", appPath, targetApp], flags);
  await run("hdiutil", ["detach", mountPoint, "-quiet"], flags);
  queueApp(flags, targetApp);
  ok("Claude Desktop 已安装");
}

async function installClaudeDesktopWindows(flags) {
  const existing = installedClaudeWindowsApp();
  if (existing) {
    ok(`已检测到 Claude Desktop，跳过下载和安装: ${existing.value}`);
    queueClaudeWindowsApp(flags, existing);
    return;
  }

  const url = process.arch === "arm64" ? CLAUDE_WINDOWS_ARM64_MSIX_URL : CLAUDE_WINDOWS_X64_MSIX_URL;
  const msixPath = join(tmpdir(), "Claude.latest.msix");

  info("来源: Claude 官方 MSIX 下载页");
  await downloadFile(url, msixPath, flags);
  await runExecutable("powershell.exe", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    `Add-AppxPackage -Path '${escapePowerShellSingleQuoted(msixPath)}'`
  ], { ...flags, activityLabel: "注册 Claude Desktop" });

  if (flags.dryRun) {
    ok("dry-run: Claude Desktop MSIX 安装命令已跳过");
    return;
  }

  const installed = installedClaudeWindowsApp();
  if (installed) {
    queueClaudeWindowsApp(flags, installed);
    ok("Claude Desktop 已安装");
    return;
  }

  fail("Claude Desktop MSIX 安装后仍未检测到 Claude。请检查 Windows AppX/MSIX 安装策略。");
}

export async function installClaudeDesktop(flags, { stepIndex, totalSteps }) {
  step(stepIndex, totalSteps, "安装 Claude Desktop");

  if (flags.skipApp) {
    info("检测到 --no-app，跳过 Claude Desktop。");
    ok("Claude Desktop 已跳过");
    return;
  }

  if (process.platform === "darwin") {
    await installClaudeDesktopMac(flags);
  } else if (process.platform === "win32") {
    await installClaudeDesktopWindows(flags);
  } else if (process.platform === "linux") {
    info("Claude Desktop 官方暂未提供 Linux 桌面安装包，跳过。");
    ok("Claude Desktop 已跳过");
  } else {
    fail(`暂不支持此系统安装 Claude Desktop: ${process.platform}`);
  }
}
