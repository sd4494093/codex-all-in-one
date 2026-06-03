import { mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { importAnthropicKeysToCcSwitch, importOpenAIKeysToCcSwitch } from "./ccSwitch.js";
import { listAnthropicKeys, listOpenAIKeys, unwrapApiResponse } from "./wellauApi.js";
import { info, isInteractive, ok, progress, promptPassword, promptText, startTui, step, stopTui, warn } from "./ui.js";

const LOGIN_URL = "https://wellau.com/api/v1/auth/login";
const REGISTER_URL = "https://wellau.com/register";
const KEYS_URL = "https://wellau.com/keys";
const AUTH_DIR = join(homedir(), ".wellau");
const AUTH_FILE = join(AUTH_DIR, "auth.json");

function extractToken(payload) {
  return payload?.token ||
    payload?.access_token ||
    payload?.accessToken ||
    payload?.data?.token ||
    payload?.data?.access_token ||
    payload?.data?.accessToken ||
    null;
}

async function importWellauKeysToCcSwitch(token, options = {}) {
  const total = options.totalSteps || 1;
  const index = options.stepIndex || 1;
  const stepTitle = options.stepTitle || "导入 KEY";
  step(index, total, stepTitle);
  const listKeys = options.platform === "anthropic" ? listAnthropicKeys : listOpenAIKeys;
  const importKeys = options.platform === "anthropic" ? importAnthropicKeysToCcSwitch : importOpenAIKeysToCcSwitch;

  if (options.dryRun) {
    progress("导入 key");
    return;
  }

  progress("导入 key");
  let keys;
  try {
    keys = await listKeys(token);
  } catch (error) {
    warn(`创建 key: ${KEYS_URL}`);
    return;
  }

  if (keys.length === 0) {
    warn(`创建 key: ${KEYS_URL}`);
    return;
  }

  try {
    const result = importKeys(keys, options);
    ok(`已导入 ${result.imported} 个`);
  } catch (error) {
    warn(`导入失败: ${error.message}`);
  }
}

export async function importWellauOpenAIKeysToCcSwitch(token, options = {}) {
  return importWellauKeysToCcSwitch(token, { ...options, platform: "openai" });
}

export async function importWellauAnthropicKeysToCcSwitch(token, options = {}) {
  return importWellauKeysToCcSwitch(token, { ...options, platform: "anthropic" });
}

export async function loginWellau(options = {}) {
  const total = options.totalSteps || 1;
  const index = options.stepIndex || 1;
  const stepTitle = options.stepTitle || "登录 Wellau";
  step(index, total, stepTitle);

  if (options.dryRun) {
    info("dry-run: 将提示输入邮箱和密码，并调用 Wellau 登录接口。");
    return;
  }

  if (!isInteractive()) {
    warn("当前不是交互式终端，跳过登录。之后可执行: wellau auth login");
    return;
  }

  while (true) {
    step(index, total, stepTitle);
    progress(`没有账号？注册地址: ${REGISTER_URL}`);
    const email = await promptText("Wellau 邮箱:");
    const password = await promptPassword("Wellau 密码:");

    if (!email || !password) {
      warn("邮箱和密码不能为空，请重新输入。");
      continue;
    }

    info("正在请求 Wellau 登录接口...");
    let response;
    try {
      response = await fetch(LOGIN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
    } catch (error) {
      warn(`网络请求失败: ${error.message}`);
      continue;
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const message = payload?.message || payload?.error || `HTTP ${response.status}`;
      warn(`Wellau 登录失败: ${message}。请重新输入。`);
      continue;
    }

    let data;
    try {
      data = unwrapApiResponse(payload);
    } catch {
      data = payload;
    }

    const token = extractToken(payload);
    mkdirSync(AUTH_DIR, { recursive: true });
    writeFileSync(AUTH_FILE, JSON.stringify({
      email,
      token,
      response: payload,
      loggedInAt: new Date().toISOString()
    }, null, 2));
    chmodSync(AUTH_FILE, 0o600);

    ok("登录成功");
    return {
      email,
      token: token || data?.token || data?.access_token || data?.accessToken
    };
  }
}

export async function loginCommand(flags) {
  startTui({
    title: "Wellau Installer - 登录",
    subtitle: "",
    steps: ["登录 Wellau", "导入 KEY"]
  });
  const dryRun = flags.includes("--dry-run");
  const session = await loginWellau({ dryRun, totalSteps: 2, stepIndex: 1 });
  await importWellauOpenAIKeysToCcSwitch(session?.token, { dryRun, totalSteps: 2, stepIndex: 2 });
  stopTui();
}
