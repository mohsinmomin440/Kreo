const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadEsm } = require("./security.test.cjs");

test("progressbar loads cleanly and renders bounded progress bars", () => {
  const { progressbar } = require("../src/utils/progressbar");
  assert.match(progressbar({ queue: { current: null } }), /^\[ .+ \]$/);

  const mid = progressbar({
    queue: { current: { length: 100_000 } },
    shoukaku: { position: 50_000 },
  });
  assert.equal(typeof mid, "string");
  assert.ok(mid.length > 0);

  const pastEnd = progressbar({
    queue: { current: { length: 100_000 } },
    shoukaku: { position: 200_000 },
  });
  assert.equal(typeof pastEnd, "string");
  assert.ok(pastEnd.length > 0);
});

test("convertNumber handles values under 1000, numeric strings, default decimals, and >= 1T", () => {
  const { convertNumber, convertTime } = require("../src/utils/convert");
  assert.equal(convertNumber(500, 1), 500);
  assert.equal(convertNumber("1500", 1), "1.5K");
  assert.equal(convertNumber(1500), "2K");
  assert.equal(convertNumber(999_999, 0), "1M");
  assert.equal(convertNumber(1_000_000_000_000, 1), "1T");
  assert.equal(convertNumber(-5, 1), 0);
  assert.equal(convertTime(90_000), "01:30");
});

test("attemptAutoplay clears autoplayInProgress after a successful queue and play", async () => {
  const queue = [];
  Object.defineProperty(queue, "size", { get() { return this.length; } });
  queue.add = (track) => queue.push(track);

  let playCalls = 0;
  const player = {
    guildId: "autoplay-success-guild",
    playing: false,
    paused: false,
    loop: "none",
    queue,
    data: new Map([
      ["autoplay", true],
      ["lastTrack", { title: "First Song", author: "Artist", identifier: "first-id" }],
    ]),
    search: async () => ({
      tracks: [{ title: "Next Song", author: "Artist", identifier: "second-id", uri: "https://example.com/2" }],
    }),
    play: async () => {
      playCalls++;
    },
  };
  const client = {
    logger: { log() {} },
    manager: { players: new Map([["autoplay-success-guild", player]]) },
  };

  const { attemptAutoplay } = require("../src/utils/playerUtils");
  await attemptAutoplay(client, player);

  assert.equal(queue.length, 1);
  assert.equal(playCalls, 1);
  assert.equal(player.data.has("autoplayInProgress"), false);
});

test("per-client prefixCache caches lookups and supports invalidation", async () => {
  const {
    getCachedGuildConfig,
    invalidatePrefixCache,
    getCachedIgnoreChannel,
    invalidateIgnoreCache,
    getCachedBlacklist,
    invalidateBlacklistCache,
  } = require("../src/utils/prefixCache");

  const client = {};
  let prefixHits = 0;
  const fetchPrefix = async () => {
    prefixHits++;
    return { Prefix: "!", Volume: 55 };
  };

  assert.deepEqual(await getCachedGuildConfig(client, "g1", fetchPrefix), { Prefix: "!", Volume: 55 });
  assert.deepEqual(await getCachedGuildConfig(client, "g1", fetchPrefix), { Prefix: "!", Volume: 55 });
  assert.equal(prefixHits, 1);

  invalidatePrefixCache(client, "g1");
  await getCachedGuildConfig(client, "g1", fetchPrefix);
  assert.equal(prefixHits, 2);

  let ignoreHits = 0;
  const fetchIgnore = async () => {
    ignoreHits++;
    return { _id: "1" };
  };
  assert.equal(await getCachedIgnoreChannel(client, "g1", "c1", fetchIgnore), true);
  assert.equal(await getCachedIgnoreChannel(client, "g1", "c1", fetchIgnore), true);
  assert.equal(ignoreHits, 1);
  invalidateIgnoreCache(client, "g1");
  await getCachedIgnoreChannel(client, "g1", "c1", fetchIgnore);
  assert.equal(ignoreHits, 2);

  let blockHits = 0;
  const fetchBlock = async () => {
    blockHits++;
    return null;
  };
  assert.equal(await getCachedBlacklist(client, "u1", fetchBlock), false);
  assert.equal(await getCachedBlacklist(client, "u1", fetchBlock), false);
  assert.equal(blockHits, 1);
  invalidateBlacklistCache(client, "u1");
  await getCachedBlacklist(client, "u1", fetchBlock);
  assert.equal(blockHits, 2);
});

test("dashboard rateLimit evicts expired entries after cleanup interval even below 10k entries", async () => {
  delete globalThis.__kreoDashboardRateLimits;
  const { checkRateLimit } = await loadEsm("dashboard/src/lib/rateLimit.js");
  const realNow = Date.now;
  let fakeNow = 1_000_000;
  Date.now = () => fakeNow;
  try {
    checkRateLimit("expired-key", { limit: 5, windowMs: 1_000 });
    assert.equal(globalThis.__kreoDashboardRateLimits.has("expired-key"), true);

    fakeNow += 61_000;
    checkRateLimit("fresh-key", { limit: 5, windowMs: 1_000 });
    assert.equal(globalThis.__kreoDashboardRateLimits.has("expired-key"), false);
    assert.equal(globalThis.__kreoDashboardRateLimits.has("fresh-key"), true);
  } finally {
    Date.now = realNow;
    delete globalThis.__kreoDashboardRateLimits;
  }
});
