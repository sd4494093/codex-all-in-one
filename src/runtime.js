import { capture, commandWorks } from "./system.js";
import { fail, ok, step } from "./ui.js";

export const MIN_NODE_MAJOR = 24;

export function assertNodeAndNpm({ stepIndex, totalSteps }) {
  step(stepIndex, totalSteps, "检查本机 Node.js 和 npm");
  const nodeMajor = Number(process.versions.node.split(".")[0]);

  if (nodeMajor < MIN_NODE_MAJOR) {
    fail(`需要 Node.js ${MIN_NODE_MAJOR}+，当前版本是 ${process.version}`);
  }

  if (!commandWorks("npm")) {
    fail("需要 npm，但当前 PATH 中找不到 npm。");
  }

  ok(`Node.js ${process.version}`);
  ok(`npm ${capture("npm", ["--version"]) || "可用"}`);
}
