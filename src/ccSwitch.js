import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

const CC_SWITCH_DB = join(homedir(), ".cc-switch", "cc-switch.db");
const WELLAU_BASE_URL = "https://api.wellau.com";
const require = createRequire(import.meta.url);

function providerIdForKey(key, appType, platform) {
  const hash = createHash("sha256").update(key).digest("hex").slice(0, 12);
  if (appType === "codex" && platform === "openai") {
    return `wellau-openai-${hash}`;
  }
  return `wellau-${appType}-${platform}-${hash}`;
}

function codexConfigToml() {
  return `model_provider = "OpenAI"
model = "gpt-5.5"
model_reasoning_effort = "high"
windows_wsl_setup_acknowledged = true
model_context_window = 1000000
model_auto_compact_token_limit = 900000

[model_providers.OpenAI]
name = "OpenAI"
base_url = "${WELLAU_BASE_URL}"
wire_api = "responses"
`;
}

function claudeSettingsConfig(key) {
  return {
    env: {
      ANTHROPIC_BASE_URL: WELLAU_BASE_URL,
      ANTHROPIC_AUTH_TOKEN: key.key
    }
  };
}

function codexSettingsConfig(key) {
  return {
    auth: {
      OPENAI_API_KEY: key.key
    },
    config: codexConfigToml()
  };
}

function buildProvider(key, target) {
  const name = key.name || target.defaultName;
  const id = providerIdForKey(key.key, target.appType, target.platform);
  return {
    id,
    appType: target.appType,
    name,
    settingsConfig: target.appType === "claude" ? claudeSettingsConfig(key) : codexSettingsConfig(key),
    websiteUrl: "https://wellau.com",
    category: "wellau",
    createdAt: Date.now(),
    icon: target.icon,
    meta: {
      providerType: `wellau_${target.platform}`,
      source: "wellau"
    }
  };
}

function createProvidersTableSql() {
  return `CREATE TABLE IF NOT EXISTS providers (
    id TEXT NOT NULL,
    app_type TEXT NOT NULL,
    name TEXT NOT NULL,
    settings_config TEXT NOT NULL,
    website_url TEXT,
    category TEXT,
    created_at INTEGER,
    sort_index INTEGER,
    notes TEXT,
    icon TEXT,
    icon_color TEXT,
    meta TEXT NOT NULL DEFAULT '{}',
    is_current BOOLEAN NOT NULL DEFAULT 0,
    in_failover_queue BOOLEAN NOT NULL DEFAULT 0,
    cost_multiplier TEXT NOT NULL DEFAULT '1.0',
    limit_daily_usd TEXT,
    limit_monthly_usd TEXT,
    provider_type TEXT,
    PRIMARY KEY (id, app_type)
  );`;
}

function openDatabase(path) {
  try {
    const { DatabaseSync } = require("node:sqlite");
    return new DatabaseSync(path);
  } catch (error) {
    throw new Error(`当前 Node.js 不支持内置 SQLite，请使用 Node.js v24.16.0 或更高版本: ${error.message}`);
  }
}

export function importKeysToCcSwitch(keys, target, options = {}) {
  if (options.dryRun) {
    return { imported: keys.length, dbPath: CC_SWITCH_DB };
  }

  const providers = keys.map((key) => buildProvider(key, target));
  if (providers.length === 0) {
    return { imported: 0, dbPath: CC_SWITCH_DB };
  }

  mkdirSync(dirname(CC_SWITCH_DB), { recursive: true });

  const db = openDatabase(CC_SWITCH_DB);
  try {
    db.exec("BEGIN");
    db.exec(createProvidersTableSql());

    const statement = db.prepare(`INSERT INTO providers (
      id, app_type, name, settings_config, website_url, category,
      created_at, sort_index, notes, icon, icon_color, meta, is_current, in_failover_queue
    ) VALUES (
      ?,
      ?,
      ?,
      ?,
      ?,
      ?,
      ?,
      NULL,
      NULL,
      ?,
      NULL,
      ?,
      0,
      0
    )
    ON CONFLICT(id, app_type) DO UPDATE SET
      name = excluded.name,
      settings_config = excluded.settings_config,
      website_url = excluded.website_url,
      category = excluded.category,
      icon = excluded.icon,
      meta = excluded.meta;`);

    for (const provider of providers) {
      statement.run(
        provider.id,
        provider.appType,
        provider.name,
        JSON.stringify(provider.settingsConfig),
        provider.websiteUrl,
        provider.category,
        provider.createdAt,
        provider.icon,
        JSON.stringify(provider.meta)
      );
    }

    db.exec("COMMIT");
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // The transaction may not have started if SQLite failed early.
    }
    throw new Error(`写入 CC Switch 数据库失败: ${error.message}`);
  } finally {
    db.close();
  }

  return {
    imported: providers.length,
    dbPath: CC_SWITCH_DB
  };
}

export function importOpenAIKeysToCcSwitch(keys, options = {}) {
  return importKeysToCcSwitch(keys, {
    appType: "codex",
    platform: "openai",
    defaultName: "Wellau OpenAI",
    icon: "openai"
  }, options);
}

export function importAnthropicKeysToCcSwitch(keys, options = {}) {
  return importKeysToCcSwitch(keys, {
    appType: "claude",
    platform: "anthropic",
    defaultName: "Wellau Claude",
    icon: "anthropic"
  }, options);
}
