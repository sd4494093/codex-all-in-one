import readline from "node:readline";

export const color = {
  reset: "\x1b[0m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  dim: "\x1b[2m",
  bold: "\x1b[1m"
};

let tui = null;
let tuiHeartbeat = null;
const spinnerFrames = ["◐", "◓", "◑", "◒"];

export function paint(value, colorName) {
  return `${color[colorName]}${value}${color.reset}`;
}

function stripAnsi(value) {
  return String(value).replace(/\x1b\[[0-9;]*m/g, "");
}

function charWidth(char) {
  const code = char.codePointAt(0);
  if (
    code >= 0x1100 &&
    (code <= 0x115f ||
      code === 0x2329 ||
      code === 0x232a ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe19) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6))
  ) {
    return 2;
  }

  return 1;
}

function visibleLength(value) {
  let width = 0;
  for (const char of stripAnsi(value)) {
    width += charWidth(char);
  }
  return width;
}

function truncatePlain(value, width) {
  let output = "";
  let used = 0;
  for (const char of stripAnsi(value)) {
    const next = charWidth(char);
    if (used + next > width) {
      break;
    }
    output += char;
    used += next;
  }
  return output;
}

function fit(value, width) {
  const text = String(value);
  const len = visibleLength(text);
  if (len <= width) {
    return text + " ".repeat(width - len);
  }

  const truncated = truncatePlain(text, Math.max(0, width - 1));
  return truncated + "…";
}

function line(content, width) {
  return `${paint("│", "cyan")} ${fit(content, width - 4)} ${paint("│", "cyan")}`;
}

function border(left, fill, right, width) {
  return paint(`${left}${fill.repeat(Math.max(0, width - 2))}${right}`, "cyan");
}

function setCurrentProgress(message) {
  if (!tui) {
    return;
  }
  tui.progress.push(stripAnsi(message));
  tui.progress = tui.progress.slice(-5);
}

function activeStep() {
  if (!tui?.active) {
    return null;
  }

  return tui.steps[tui.current] || null;
}

function formatElapsed(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) {
    return `${seconds}秒`;
  }
  return `${minutes}分${String(seconds).padStart(2, "0")}秒`;
}

function updateActivityMessage() {
  if (!tui?.activityLabel || !tui?.activityStartedAt) {
    return;
  }

  const suffix = tui.activityProgress || `已耗时 ${formatElapsed(Date.now() - tui.activityStartedAt)}`;
  tui.activityMessage = `${tui.activityLabel}  ${suffix}`;

  const item = activeStep();
  if (item?.status === "active") {
    item.detail = tui.activityMessage;
  }
}

export function isTuiActive() {
  return Boolean(tui?.active);
}

function startTuiHeartbeat() {
  if (tuiHeartbeat) {
    clearInterval(tuiHeartbeat);
  }

  tuiHeartbeat = setInterval(() => {
    if (tui?.active) {
      tui.frame = (tui.frame + 1) % spinnerFrames.length;
      updateActivityMessage();
      renderTui();
    }
  }, 250);
  tuiHeartbeat.unref?.();
}

function stopTuiHeartbeat() {
  if (tuiHeartbeat) {
    clearInterval(tuiHeartbeat);
    tuiHeartbeat = null;
  }
}

export function startTui({ title, subtitle, steps }) {
  if (!isInteractive()) {
    banner(title, subtitle);
    return;
  }

  tui = {
    active: true,
    title,
    subtitle,
    steps: steps.map((label) => ({ label, status: "pending", detail: "" })),
    current: 0,
    progress: [],
    frame: 0,
    activityLabel: "",
    activityStartedAt: 0,
    activityMessage: "",
    activityProgress: ""
  };

  process.stdout.write("\x1b[?25l");
  process.once("SIGINT", () => {
    stopTuiHeartbeat();
    process.stdout.write("\x1b[?25h\n");
    process.exit(130);
  });
  startTuiHeartbeat();
  renderTui();
}

export function stopTui() {
  if (!tui?.active) {
    return;
  }

  renderTui();
  process.stdout.write("\x1b[?25h");
  stopTuiHeartbeat();
  tui = null;
}

export function setProgress(message) {
  if (!tui?.active) {
    return;
  }

  if (tui.activityLabel) {
    tui.activityProgress = stripAnsi(message);
    updateActivityMessage();
    renderTui();
    return;
  }

  setCurrentProgress(message);
  renderTui();
}

export function beginActivity(message) {
  if (!tui?.active) {
    return;
  }

  tui.activityLabel = stripAnsi(message);
  tui.activityStartedAt = Date.now();
  tui.activityProgress = "";
  updateActivityMessage();
  renderTui();
}

export function endActivity() {
  if (!tui?.active) {
    return;
  }

  tui.activityLabel = "";
  tui.activityStartedAt = 0;
  tui.activityMessage = "";
  tui.activityProgress = "";
  const item = activeStep();
  if (item?.status === "active") {
    item.detail = "";
  }
  renderTui();
}

export function renderTui() {
  if (!tui?.active) {
    return;
  }

  const width = Math.max(72, Math.min(process.stdout.columns || 100, 120));
  const lines = [];
  let promptRow = null;
  let promptColumn = null;

  lines.push(border("╭", "─", "╮", width));
  lines.push(line(paint(tui.title, "bold"), width));
  if (tui.subtitle) {
    lines.push(line(paint(tui.subtitle, "dim"), width));
  }
  lines.push(border("├", "─", "┤", width));

  for (const item of tui.steps) {
    const icon = item.status === "done" ? paint("✓", "green") :
      item.status === "active" ? paint(spinnerFrames[tui.frame % spinnerFrames.length], "cyan") :
      item.status === "warn" ? paint("!", "yellow") :
      item.status === "error" ? paint("×", "red") :
      paint("○", "dim");
    const shouldShowDetail = (item.status === "active" || item.status === "warn" || item.status === "error") && item.detail;
    const detail = shouldShowDetail ? paint(`  ${item.detail}`, "dim") : "";
    lines.push(line(`${icon} ${item.label}${detail}`, width));
  }

  if (tui.prompt) {
    lines.push(border("├", "─", "┤", width));
    lines.push(line(tui.prompt.mask ? `${tui.prompt.label} ${"*".repeat(tui.prompt.value.length)}` : `${tui.prompt.label} ${tui.prompt.value}`, width));
    promptRow = lines.length;
    promptColumn = 3 + visibleLength(tui.prompt.label) + (tui.prompt.value.length || 0);
  } else if (tui.progress.length > 0 && !tui.activityMessage) {
    lines.push(border("├", "─", "┤", width));
    for (const item of tui.progress.slice(-5)) {
      lines.push(line(item, width));
    }
  }
  lines.push(border("╰", "─", "╯", width));

  process.stdout.write(`\x1b[H\x1b[2J${lines.join("\n")}`);
  if (promptRow && promptColumn) {
    process.stdout.write(`\x1b[${promptRow};${promptColumn}H`);
  }
}

export function banner(title, subtitle) {
  if (tui?.active) {
    tui.title = title;
    tui.subtitle = subtitle;
    renderTui();
    return;
  }

  const width = Math.max(46, visibleLength(title) + 8);
  console.log("");
  console.log(border("╭", "─", "╮", width));
  console.log(line(title, width));
  if (subtitle) {
    console.log(line(paint(subtitle, "dim"), width));
  }
  console.log(border("╰", "─", "╯", width));
}

export function step(index, total, message) {
  if (tui?.active) {
    tui.current = index - 1;
    tui.steps[tui.current] ||= { label: message, status: "pending", detail: "" };
    tui.steps[tui.current].label = message;
    tui.steps[tui.current].status = "active";
    tui.steps[tui.current].detail = "";
    tui.progress = [];
    tui.activityLabel = "";
    tui.activityStartedAt = 0;
    tui.activityMessage = "";
    tui.activityProgress = "";
    renderTui();
    return;
  }

  console.log("");
  console.log(`${paint("▸", "cyan")} ${paint(`[${index}/${total}]`, "cyan")} ${paint(message, "bold")}`);
}

export function info(message) {
  if (tui?.active) {
    if (tui.steps[tui.current]) {
      tui.steps[tui.current].detail = "";
    }
    renderTui();
    return;
  }

  console.log(`  ${paint("•", "yellow")} ${message}`);
}

export function progress(message) {
  if (tui?.active) {
    setProgress(message);
    return;
  }

  console.log(`  ${paint("•", "yellow")} ${message}`);
}

export function ok(message) {
  if (tui?.active) {
    if (tui.steps[tui.current]) {
      tui.steps[tui.current].status = "done";
      tui.steps[tui.current].detail = message;
    }
    renderTui();
    return;
  }

  console.log(`  ${paint("✓", "green")} ${message}`);
}

export function warn(message) {
  if (tui?.active) {
    if (tui.steps[tui.current]) {
      tui.steps[tui.current].status = "warn";
      tui.steps[tui.current].detail = message;
    }
    setProgress(message);
    return;
  }

  console.log(`  ${paint("!", "yellow")} ${message}`);
}

export function fail(message, code = 1) {
  if (tui?.active) {
    if (tui.steps[tui.current]) {
      tui.steps[tui.current].status = "error";
      tui.steps[tui.current].detail = message;
    }
    setProgress(`错误: ${message}`);
    stopTuiHeartbeat();
    process.stdout.write("\x1b[?25h\n");
  }

  console.error(`${paint("错误:", "red")} ${message}`);
  process.exit(code);
}

export function isInteractive() {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

export function promptText(question) {
  if (tui?.active) {
    return promptInTui(question, { mask: false });
  }

  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    rl.question(`  ${paint("?", "cyan")} ${question} `, (answer) => {
      rl.close();
      if (tui?.active) {
        process.stdout.write("\x1b[?25l");
        renderTui();
      }
      resolve(answer.trim());
    });
  });
}

export function promptPassword(question) {
  if (tui?.active) {
    return promptInTui(question, { mask: true });
  }

  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true
    });

    rl.stdoutMuted = false;
    rl._writeToOutput = function writeToOutput(value) {
      if (rl.stdoutMuted && value !== "\r\n" && value !== "\n" && value !== "\r") {
        rl.output.write("*");
      } else {
        rl.output.write(value);
      }
    };

    rl.question(`  ${paint("?", "cyan")} ${question} `, (answer) => {
      rl.close();
      process.stdout.write("\n");
      if (tui?.active) {
        process.stdout.write("\x1b[?25l");
        renderTui();
      }
      resolve(answer);
    });
    rl.stdoutMuted = true;
  });
}

function promptInTui(question, { mask }) {
  return new Promise((resolve) => {
    const label = `${question} `;
    let value = "";

    tui.prompt = { label, value, mask };
    renderTui();
    process.stdout.write("\x1b[?25h");

    const onData = (chunk) => {
      const input = chunk.toString("utf8");
      for (const char of input) {
        if (char === "\u0003") {
          process.stdout.write("\x1b[?25h\n");
          process.exit(130);
        }

        if (char === "\r" || char === "\n") {
          process.stdin.off("data", onData);
          if (process.stdin.isTTY) {
            process.stdin.setRawMode(false);
          }
          process.stdout.write("\x1b[?25l");
          tui.prompt = null;
          renderTui();
          resolve(mask ? value : value.trim());
          return;
        }

        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
        } else if (char >= " ") {
          value += char;
        }
      }

      tui.prompt.value = value;
      renderTui();
    };

    if (process.stdin.isTTY) {
      process.stdin.setRawMode(true);
    }
    process.stdin.resume();
    process.stdin.on("data", onData);
  });
}
