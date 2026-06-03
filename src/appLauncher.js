import { runOptional } from "./system.js";
import { info } from "./ui.js";

export function queueApp(flags, appPath) {
  if (!flags.appsToOpen) {
    flags.appsToOpen = [];
  }
  flags.appsToOpen.push(appPath);
}

export async function openQueuedApps(flags) {
  const uniqueApps = [...new Set(flags.appsToOpen || [])];
  if (uniqueApps.length === 0) {
    return;
  }

  info(`准备打开 ${uniqueApps.length} 个应用`);
  for (const app of uniqueApps) {
    if (flags.dryRun) {
      info(`dry-run: 将打开 ${app}`);
    } else if (process.platform === "win32") {
      await runOptional("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", `Start-Process '${app.replace(/'/g, "''")}'`], flags);
    } else {
      await runOptional("open", [app], flags);
    }
  }
}
