import { existsSync, mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { queueApp } from "./appLauncher.js";
import { capture, commandWorks, downloadFile, run, runOptional } from "./system.js";
import { fail, info, ok, step, warn } from "./ui.js";

const CC_SWITCH_REPO = "farion1231/cc-switch";
const CC_SWITCH_LATEST_API_URL = `https://api.github.com/repos/${CC_SWITCH_REPO}/releases/latest`;
const CC_SWITCH_LATEST_JSON_URL = `https://github.com/${CC_SWITCH_REPO}/releases/latest/download/latest.json`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ccSwitchMirrorUrls(url) {
  const mirrors = [];
  const encoded = encodeURIComponent(url);

  if (process.env.WELLAU_CC_SWITCH_MIRROR_BASE) {
    mirrors.push(`${process.env.WELLAU_CC_SWITCH_MIRROR_BASE.replace(/\/$/, "")}/${basename(url)}`);
  }

  mirrors.push(`https://gh-proxy.com/${url}`);
  mirrors.push(`https://gh.llkk.cc/${url}`);
  mirrors.push(`https://hub.gitmirror.com/${url}`);
  mirrors.push(`https://ghproxy.net/${url}`);
  mirrors.push(`https://download.fastgit.org/${url.replace("https://github.com/", "")}`);
  mirrors.push(`https://mirror.ghproxy.com/${encoded}`);

  return [url, ...mirrors];
}

async function fetchJsonWithRetry(url, { attempts = 3 } = {}) {
  let lastError = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "wellau-installer" }
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        info(`读取失败，重试 ${attempt + 1}/${attempts}: ${error.message}`);
        await sleep(1000 * attempt);
      }
    }
  }

  throw lastError;
}

async function fetchJsonFromUrls(urls) {
  let lastError = null;

  for (const url of urls) {
    try {
      return await fetchJsonWithRetry(url, { attempts: 2 });
    } catch (error) {
      lastError = error;
      warn(`读取失败，尝试备用源: ${error.message}`);
    }
  }

  throw lastError;
}

async function latestCcSwitchPlatformUrl(platformKey) {
  let metadata;
  try {
    metadata = await fetchJsonFromUrls(ccSwitchMirrorUrls(CC_SWITCH_LATEST_JSON_URL));
  } catch (error) {
    fail(`无法读取 CC Switch latest.json: ${error.message}`);
  }

  const url = metadata?.platforms?.[platformKey]?.url;
  if (!url) {
    fail(`CC Switch latest.json 中没有找到平台: ${platformKey}`);
  }
  return url;
}

async function latestCcSwitchAssetUrl(pattern, options = {}) {
  let release;
  try {
    release = await fetchJsonWithRetry(CC_SWITCH_LATEST_API_URL);
  } catch (error) {
    if (options.platformKey) {
      warn(`无法读取 CC Switch GitHub API，改用 latest.json: ${error.message}`);
      return latestCcSwitchPlatformUrl(options.platformKey);
    }

    fail(`无法读取 CC Switch 最新 release: ${error.message}`);
  }

  const regex = new RegExp(pattern);
  const asset = (release.assets || []).find((item) => regex.test(item.name));

  if (!asset) {
    if (options.platformKey) {
      warn(`GitHub API 中未找到 ${pattern}，改用 latest.json`);
      return latestCcSwitchPlatformUrl(options.platformKey);
    }
    fail(`未找到匹配的 CC Switch 安装包: ${pattern}`);
  }

  return asset.browser_download_url;
}

async function installCcSwitchMac(flags) {
  if (existsSync("/Applications/CC Switch.app")) {
    ok("已检测到 /Applications/CC Switch.app，跳过下载和安装");
    queueApp(flags, "/Applications/CC Switch.app");
    return;
  }

  const url = await latestCcSwitchAssetUrl("macOS\\.dmg$");
  const dmg = join(tmpdir(), basename(url));
  const mountPoint = "/Volumes/CC Switch Installer";

  info(`来源: GitHub Releases ${CC_SWITCH_REPO}`);
  await downloadFile(ccSwitchMirrorUrls(url), dmg, flags);
  await runOptional("hdiutil", ["detach", mountPoint], { ...flags, quiet: true });
  await run("rm", ["-rf", mountPoint], flags);
  await run("hdiutil", ["attach", dmg, "-nobrowse", "-quiet", "-mountpoint", mountPoint], flags);

  const appPath = flags.dryRun ? `${mountPoint}/CC Switch.app` : capture("find", [mountPoint, "-maxdepth", "2", "-type", "d", "-name", "*.app"]);
  if (!appPath) {
    await runOptional("hdiutil", ["detach", mountPoint], { ...flags, dryRun: false });
    fail("CC Switch 镜像中没有找到 .app。");
  }

  const targetApp = `/Applications/${basename(appPath)}`;
  await run("sudo", ["rm", "-rf", targetApp], flags);
  await run("sudo", ["ditto", appPath, targetApp], flags);
  await run("hdiutil", ["detach", mountPoint, "-quiet"], flags);
  queueApp(flags, targetApp);
  ok("CC Switch 已安装");
}

async function installCcSwitchLinux(flags) {
  if (commandWorks("cc-switch")) {
    ok("已检测到 cc-switch 命令，跳过下载和安装");
    return;
  }

  const appImagePath = join(homedir(), ".local/bin/cc-switch.AppImage");
  if (existsSync(appImagePath)) {
    ok(`已检测到 ${appImagePath}，跳过下载和安装`);
    return;
  }

  const machine = capture("uname", ["-m"]) || "";
  const arch = /^(x86_64|amd64)$/.test(machine) ? "x86_64" : /^(arm64|aarch64)$/.test(machine) ? "arm64" : null;
  if (!arch) {
    fail(`暂不支持此 Linux CPU 架构: ${machine}`);
  }

  if (commandWorks("dpkg", ["--version"])) {
    const url = await latestCcSwitchAssetUrl(`Linux-${arch}\\.deb$`);
    const path = join(tmpdir(), basename(url));
    await downloadFile(ccSwitchMirrorUrls(url), path, flags);
    await runOptional("sudo", ["dpkg", "-i", path], flags);
    return;
  }

  if (commandWorks("rpm", ["--version"])) {
    const url = await latestCcSwitchAssetUrl(`Linux-${arch}\\.rpm$`);
    const path = join(tmpdir(), basename(url));
    await downloadFile(ccSwitchMirrorUrls(url), path, flags);
    await run("sudo", ["rpm", "-Uvh", path], flags);
    return;
  }

  const url = await latestCcSwitchAssetUrl(`Linux-${arch}\\.AppImage$`);
  mkdirSync(join(homedir(), ".local/bin"), { recursive: true });
  await downloadFile(ccSwitchMirrorUrls(url), appImagePath, flags);
  await run("chmod", ["+x", appImagePath], flags);
  ok(`CC Switch AppImage 已安装到 ${appImagePath}`);
}

async function installCcSwitchWindows(flags) {
  const knownPaths = [
    `${process.env.ProgramFiles || "C:\\Program Files"}\\CC Switch\\CC Switch.exe`,
    `${process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)"}\\CC Switch\\CC Switch.exe`,
    `${process.env.LOCALAPPDATA || ""}\\Programs\\CC Switch\\CC Switch.exe`
  ].filter(Boolean);

  const existing = knownPaths.find((path) => existsSync(path));
  if (existing) {
    ok(`已检测到 CC Switch，跳过下载和安装: ${existing}`);
    queueApp(flags, existing);
    return;
  }

  const url = await latestCcSwitchAssetUrl("Windows\\.msi$", { platformKey: "windows-x86_64" });
  const installer = join(tmpdir(), basename(url));
  await downloadFile(ccSwitchMirrorUrls(url), installer, flags);
  await run("msiexec.exe", ["/i", installer, "/qn", "/norestart"], { ...flags, activityLabel: "安装 CC Switch" });
  ok("CC Switch 已安装");
}

export async function installCcSwitch(flags, { stepIndex, totalSteps }) {
  step(stepIndex, totalSteps, "安装 CC Switch");

  if (flags.skipCcSwitch) {
    info("检测到 --no-cc-switch，跳过 CC Switch。");
    ok("CC Switch 已跳过");
    return;
  }

  if (process.platform === "darwin") {
    await installCcSwitchMac(flags);
  } else if (process.platform === "linux") {
    await installCcSwitchLinux(flags);
  } else if (process.platform === "win32") {
    await installCcSwitchWindows(flags);
  } else {
    fail(`暂不支持此系统安装 CC Switch: ${process.platform}`);
  }
}
