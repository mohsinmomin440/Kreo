const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_EMOJI_PREFIX = "kreo_by_mohsin_";
const DEFAULT_ASSETS_DIR = path.join(__dirname, "..", "assets", "emojis");
const SUPPORTED_EXTENSIONS = new Set([".png", ".gif", ".webp", ".jpg", ".jpeg"]);
const VALID_EMOJI_NAME = /^[A-Za-z0-9_]{2,32}$/;

const aliases = { load: "loading", suffle: "shuffle", like: "favourite" };
const prefixes = [DEFAULT_EMOJI_PREFIX, "km_purple2_", "km_purple_", "sb_", ""];

function listEmojiAssets(assetsDir = DEFAULT_ASSETS_DIR, prefix = DEFAULT_EMOJI_PREFIX) {
  if (!assetsDir || !fs.existsSync(assetsDir)) return [];

  const entries = fs.readdirSync(assetsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const assets = [];
  for (const fileName of entries) {
    const ext = path.extname(fileName).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(ext)) continue;

    const rawBase = path.basename(fileName, path.extname(fileName));
    if (rawBase.endsWith("-source") || rawBase.includes("sprite")) continue;

    const key = rawBase.toLowerCase().replace(/[^a-z0-9_]+/g, "_");
    const name = `${prefix}${key}`;
    if (!VALID_EMOJI_NAME.test(name)) continue;

    assets.push({ key, name, filePath: path.join(assetsDir, fileName) });
  }
  return assets;
}

async function syncApplicationEmojis(emojiManager, options = {}) {
  const {
    assetsDir = DEFAULT_ASSETS_DIR,
    prefix = DEFAULT_EMOJI_PREFIX,
    logger,
    uploadDelayMs = 150,
  } = options;

  const existing = await emojiManager.fetch();
  const existingList = typeof existing?.values === "function" ? [...existing.values()] : [...(existing || [])];
  const byName = new Map(existingList.map((emoji) => [emoji.name, emoji]));
  const assets = listEmojiAssets(assetsDir, prefix);
  const missing = assets.filter((asset) => !byName.has(asset.name));

  let uploaded = 0;
  let failed = 0;

  if (missing.length > 0 && typeof emojiManager.create === "function") {
    logger?.log?.(`Syncing ${missing.length} missing application emojis (${prefix}*)...`, "event");

    for (const asset of missing) {
      try {
        const created = await emojiManager.create({
          attachment: asset.filePath,
          name: asset.name,
        });
        if (created && created.name) {
          byName.set(created.name, created);
        }
        uploaded++;
        if (uploadDelayMs > 0 && uploaded < missing.length) {
          await new Promise((resolve) => setTimeout(resolve, uploadDelayMs));
        }
      } catch (error) {
        failed++;
        logger?.log?.(`Failed to upload application emoji "${asset.name}": ${error.message}`, "warn");
      }
    }
  }

  return {
    emojis: [...byName.values()],
    uploaded,
    skipped: assets.length - missing.length,
    failed,
  };
}

function applyApplicationEmojis(target, emojis) {
  const byName = new Map([...emojis].map((emoji) => [emoji.name, emoji]));
  let count = 0;
  for (const key of Object.keys(target)) {
    const suffix = aliases[key] || key;
    const emoji = prefixes.map((prefix) => byName.get(prefix + suffix)).find(Boolean);
    if (!emoji || !/^\d{17,20}$/.test(emoji.id)) continue;
    target[key] = `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`;
    count++;
  }
  return count;
}

async function loadApplicationEmojis(client, options = {}) {
  try {
    const emojiManager = client?.application?.emojis;
    if (!emojiManager) throw new Error("Application emoji manager unavailable");

    const shouldSync = (client.cluster?.id ?? 0) === 0 && options.sync !== false;
    let emojiList;
    let uploaded = 0;
    let failed = 0;

    if (shouldSync) {
      const result = await syncApplicationEmojis(emojiManager, {
        logger: client.logger,
        ...options,
      });
      emojiList = result.emojis;
      uploaded = result.uploaded;
      failed = result.failed;
    } else {
      const fetched = await emojiManager.fetch();
      emojiList = [...fetched.values()];
    }

    const count = applyApplicationEmojis(client.emoji, emojiList);
    const syncNote = uploaded > 0 || failed > 0
      ? ` (uploaded ${uploaded}${failed > 0 ? `, failed ${failed}` : ""})`
      : "";
    client.logger.log(`Application emojis loaded: ${count} UI icons${syncNote}.`, "event");
  } catch {
    client.logger.log("Application emojis could not be loaded; using standard icons.", "warn");
  }
}

module.exports = {
  DEFAULT_EMOJI_PREFIX,
  DEFAULT_ASSETS_DIR,
  applyApplicationEmojis,
  listEmojiAssets,
  loadApplicationEmojis,
  syncApplicationEmojis,
};
