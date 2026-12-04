const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const baseEmojis = require("../src/emojis");
const {
  DEFAULT_EMOJI_PREFIX,
  DEFAULT_ASSETS_DIR,
  applyApplicationEmojis,
  listEmojiAssets,
  loadApplicationEmojis,
  syncApplicationEmojis,
} = require("../src/utils/applicationEmojis");

test("every emoji in src/emojis.js has a valid local PNG asset and valid kreo_by_mohsin_ name", () => {
  const assets = listEmojiAssets(DEFAULT_ASSETS_DIR, DEFAULT_EMOJI_PREFIX);
  const byKey = new Map(assets.map((asset) => [asset.key, asset]));

  assert.equal(assets.length, 32);
  for (const asset of assets) {
    assert.match(asset.name, /^kreo_by_mohsin_[a-z0-9_]+$/);
    assert.ok(asset.name.length <= 32, `${asset.name} exceeds Discord's 32-character limit`);
    const stat = fs.statSync(asset.filePath);
    assert.ok(stat.size > 0 && stat.size <= 256 * 1024, `${asset.name} exceeds 256KB Discord limit`);
  }

  const aliasMap = { load: "loading", suffle: "shuffle", like: "favourite" };
  for (const key of Object.keys(baseEmojis)) {
    const expectedKey = aliasMap[key] || key;
    assert.ok(byKey.has(expectedKey), `Missing local PNG asset for "${key}" (expected ${expectedKey}.png)`);
  }
});

test("applyApplicationEmojis prefers kreo_by_mohsin_ over legacy prefixes and preserves aliases", () => {
  const target = { ...baseEmojis };
  const count = applyApplicationEmojis(target, [
    { name: "sb_check", id: "1546515896732754031" },
    { name: "km_purple2_check", id: "1546795892240285788" },
    { name: "kreo_by_mohsin_check", id: "1546899999999999999" },
    { name: "km_purple2_loading", id: "1546795896929259610", animated: true },
    { name: "kreo_by_mohsin_search", id: "1546899999999999998" },
    { name: "kreo_by_mohsin_crown", id: "1546899999999999997" },
  ]);

  assert.equal(target.check, "<:kreo_by_mohsin_check:1546899999999999999>");
  assert.equal(target.load, "<a:km_purple2_loading:1546795896929259610>");
  assert.equal(target.loading, target.load);
  assert.equal(target.search, "<:kreo_by_mohsin_search:1546899999999999998>");
  assert.equal(target.crown, "<:kreo_by_mohsin_crown:1546899999999999997>");
  assert.equal(count, 5);
});

test("syncApplicationEmojis uploads only missing emojis and tolerates per-item upload failures", async () => {
  const tempDir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "kreo-emoji-test-"));
  try {
    fs.writeFileSync(path.join(tempDir, "check.png"), Buffer.from([1, 2, 3]));
    fs.writeFileSync(path.join(tempDir, "search.png"), Buffer.from([4, 5, 6]));
    fs.writeFileSync(path.join(tempDir, "crown.png"), Buffer.from([7, 8, 9]));

    const createdCalls = [];
    const logs = [];
    const manager = {
      async fetch() {
        return new Map([
          ["100000000000000001", { id: "100000000000000001", name: "kreo_by_mohsin_check" }],
        ]);
      },
      async create({ attachment, name }) {
        createdCalls.push({ attachment, name });
        if (name === "kreo_by_mohsin_crown") {
          throw new Error("Simulated rate-limit failure");
        }
        return { id: "100000000000000002", name };
      },
    };

    const result = await syncApplicationEmojis(manager, {
      assetsDir: tempDir,
      uploadDelayMs: 0,
      logger: { log: (msg, lvl) => logs.push({ msg, lvl }) },
    });

    assert.equal(result.skipped, 1);
    assert.equal(result.uploaded, 1);
    assert.equal(result.failed, 1);
    assert.deepEqual(
      createdCalls.map((c) => c.name),
      ["kreo_by_mohsin_crown", "kreo_by_mohsin_search"]
    );
    assert.ok(logs.some((entry) => entry.lvl === "warn" && entry.msg.includes("kreo_by_mohsin_crown")));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("loadApplicationEmojis syncs on cluster 0, skips upload on worker clusters, and updates client.emoji", async () => {
  const tempDir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "kreo-emoji-load-"));
  try {
    fs.writeFileSync(path.join(tempDir, "search.png"), Buffer.from([1, 2, 3]));
    let createCalls = 0;

    const clientCluster1 = {
      cluster: { id: 1 },
      emoji: { ...baseEmojis },
      logger: { log() {} },
      application: {
        emojis: {
          async fetch() {
            return new Map([
              ["200000000000000001", { id: "200000000000000001", name: "kreo_by_mohsin_search" }],
            ]);
          },
          async create() {
            createCalls++;
            return { id: "200000000000000099", name: "kreo_by_mohsin_search" };
          },
        },
      },
    };

    await loadApplicationEmojis(clientCluster1, { assetsDir: tempDir, uploadDelayMs: 0 });
    assert.equal(createCalls, 0);
    assert.equal(clientCluster1.emoji.search, "<:kreo_by_mohsin_search:200000000000000001>");

    const clientCluster0 = {
      cluster: { id: 0 },
      emoji: { ...baseEmojis },
      logger: { log() {} },
      application: {
        emojis: {
          async fetch() {
            return new Map();
          },
          async create({ name }) {
            createCalls++;
            return { id: "200000000000000002", name };
          },
        },
      },
    };

    await loadApplicationEmojis(clientCluster0, { assetsDir: tempDir, uploadDelayMs: 0 });
    assert.equal(createCalls, 1);
    assert.equal(clientCluster0.emoji.search, "<:kreo_by_mohsin_search:200000000000000002>");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
