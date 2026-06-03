import { spawn, spawnSync } from "node:child_process";
import { beginActivity, endActivity, info, fail, isTuiActive, setProgress } from "./ui.js";

export function displayCommand(cmd, cmdArgs) {
  return [cmd, ...cmdArgs].join(" ");
}

function compactProgress(text) {
  return text
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .pop();
}

function stdioForOptions(options = {}) {
  if (options.quiet) {
    return "ignore";
  }

  return isTuiActive() ? ["ignore", "pipe", "pipe"] : "inherit";
}

function executeProcess(cmd, cmdArgs, options = {}) {
  const stdio = stdioForOptions(options);

  return new Promise((resolve) => {
    const child = spawn(cmd, cmdArgs, {
      stdio,
      shell: options.shell ?? process.platform === "win32"
    });
    let stdout = "";
    let stderr = "";
    let settled = false;

    const settle = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(result);
    };

    child.stdout?.on("data", (chunk) => {
      const text = chunk.toString();
      stdout += text;
      if (options.showOutput) {
        const latest = compactProgress(text);
        if (latest) {
          setProgress(latest);
        }
      }
    });

    child.stderr?.on("data", (chunk) => {
      const text = chunk.toString();
      stderr += text;
      if (options.showOutput) {
        const latest = compactProgress(text);
        if (latest) {
          setProgress(latest);
        }
      }
    });

    child.on("error", (error) => {
      settle({ status: 1, error, stdout, stderr });
    });

    child.on("close", (code) => {
      settle({ status: code ?? 0, stdout, stderr });
    });
  });
}

function failForResult(display, result, code = result.status ?? 1) {
  if (result.error) {
    fail(`执行失败 "${display}": ${result.error.message}`, code);
  }

  const stderr = typeof result.stderr === "string" ? result.stderr.trim() : "";
  fail(stderr ? `命令失败: ${display}\n${stderr}` : `命令失败: ${display}`, code);
}

export async function run(cmd, cmdArgs, options = {}) {
  const display = displayCommand(cmd, cmdArgs);
  info(`执行命令: ${display}`);

  if (options.dryRun) {
    return { status: 0 };
  }

  beginActivity(options.activityLabel || display);
  const result = await executeProcess(cmd, cmdArgs, options);
  endActivity();
  if ((result.error || result.status !== 0) && !options.allowFailure) {
    failForResult(display, result);
  }

  return result;
}

export async function runOptional(cmd, cmdArgs, options = {}) {
  const display = displayCommand(cmd, cmdArgs);
  if (!options.quiet) {
    info(`执行命令: ${display}`);
  }

  if (options.dryRun) {
    return { status: 0 };
  }

  beginActivity(options.activityLabel || display);
  const result = await executeProcess(cmd, cmdArgs, options);
  endActivity();
  return result;
}

export async function runExecutable(file, fileArgs = [], options = {}) {
  const display = displayCommand(file, fileArgs);
  if (!options.quiet) {
    info(`执行命令: ${display}`);
  }

  if (options.dryRun) {
    return { status: 0 };
  }

  beginActivity(options.activityLabel || display);
  const result = await executeProcess(file, fileArgs, { ...options, shell: false });
  endActivity();
  if ((result.error || result.status !== 0) && !options.allowFailure) {
    failForResult(display, result);
  }

  return result;
}

export async function runStreaming(cmd, cmdArgs, options = {}) {
  const display = displayCommand(cmd, cmdArgs);
  if (!options.quiet) {
    info(`执行命令: ${display}`);
  }

  if (options.dryRun) {
    return { status: 0 };
  }

  beginActivity(options.activityLabel || display);
  const result = await executeProcess(cmd, cmdArgs, options);
  endActivity();
  return result;
}

export function capture(cmd, cmdArgs, options = {}) {
  const result = spawnSync(cmd, cmdArgs, {
    encoding: "utf8",
    shell: options.shell ?? process.platform === "win32"
  });

  if (result.status !== 0) {
    return null;
  }

  return result.stdout.trim();
}

export function commandWorks(cmd, cmdArgs = ["--version"]) {
  const result = spawnSync(cmd, cmdArgs, {
    stdio: "ignore",
    shell: process.platform === "win32"
  });

  return result.status === 0;
}

export async function downloadFile(url, output, flags) {
  const urls = Array.isArray(url) ? url : [url];

  if (flags.dryRun) {
    info(`dry-run: 下载 ${urls[0]}`);
    return { status: 0 };
  }

  if (!isTuiActive()) {
    let lastError = "";
    for (const candidate of urls) {
      const result = await runOptional("curl", ["-fL", candidate, "-o", output], flags);
      if (!result.error && result.status === 0) {
        return { status: 0 };
      }
      lastError = typeof result.stderr === "string" ? result.stderr.trim() : "";
    }
    fail(`下载失败: ${urls[urls.length - 1]}\n${lastError}`);
  }

  return downloadWithFallback(urls, output);
}

function downloadOne(url, output) {
  info(`下载: ${url}`);
  setProgress("开始下载...");

  return new Promise((resolve) => {
    const child = spawn("curl", ["-fL", "--progress-bar", url, "-o", output], {
      shell: process.platform === "win32"
    });
    let stderr = "";

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      stderr += text;
      const compact = compactProgress(text);
      if (compact) {
        setProgress(`下载进度: ${compact}`);
      }
    });

    child.stdout.on("data", (chunk) => {
      const text = chunk.toString().trim();
      if (text) {
        setProgress(text);
      }
    });

    child.on("close", (code) => {
      resolve({ status: code ?? 0, stderr });
    });
  });
}

async function downloadWithFallback(urls, output) {
  let lastError = "";

  for (let index = 0; index < urls.length; index += 1) {
    const result = await downloadOne(urls[index], output);
    if (result.status === 0) {
      setProgress(`下载完成: ${output}`);
      return { status: 0 };
    }

    lastError = result.stderr?.trim() || "";
    if (index < urls.length - 1) {
      setProgress("下载失败，切换备用源...");
    }
  }

  fail(`下载失败: ${urls[urls.length - 1]}\n${lastError}`);
}
