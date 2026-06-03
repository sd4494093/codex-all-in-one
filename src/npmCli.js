import { capture, commandWorks, run } from "./system.js";
import { info, ok, step } from "./ui.js";

export function getCommandVersion(command) {
  if (!commandWorks(command)) {
    return null;
  }

  return capture(command, ["--version"]) || "已安装";
}

export async function installOfficialNpmCli(definition, flags) {
  const existingVersion = getCommandVersion(definition.command);

  step(definition.installStep, definition.totalSteps, definition.installTitle);
  if (existingVersion) {
    ok(`已检测到 ${definition.displayName}: ${existingVersion}`);
    ok(`${definition.displayName} 已存在，跳过 npm install`);
    return;
  }

  info(`检查 npm 上的官方包: ${definition.packageName}`);
  await run("npm", ["view", definition.packageName, "version"], { ...flags, activityLabel: `检查 ${definition.displayName} 版本` });
  await run("npm", ["install", "-g", definition.packageName], { ...flags, activityLabel: `安装 ${definition.displayName}` });
  ok(`${definition.displayName} 包已安装`);
}

export async function verifyCli(definition, flags) {
  step(definition.verifyStep, definition.totalSteps, definition.verifyTitle);
  await run(definition.command, ["--version"], { ...flags, activityLabel: `验证 ${definition.displayName}` });
  ok(`${definition.command} 命令可用`);
}
