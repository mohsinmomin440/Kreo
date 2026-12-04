const DEFAULT_TTL_MS = 60_000;
const BLACKLIST_TTL_MS = 30_000;
const USER_PREF_TTL_MS = 120_000;
const MAX_CACHE_ENTRIES = 5_000;

const clientStores = new WeakMap();

function getClientStores(client) {
  if (!client || (typeof client !== "object" && typeof client !== "function")) {
    return null;
  }

  let stores = clientStores.get(client);
  if (!stores) {
    stores = {
      guildConfig: new Map(),
      ignoreChannel: new Map(),
      blacklist: new Map(),
      noPrefix: new Map(),
      userPref: new Map(),
      logsChannel: new Map(),
      inflight: new Map(),
    };
    clientStores.set(client, stores);
  }
  return stores;
}

function findOneLean(Model, query, projection) {
  const result = projection !== undefined ? Model.findOne(query, projection) : Model.findOne(query);
  return result && typeof result.lean === "function" ? result.lean() : result;
}

function setBounded(map, key, value, ttlMs) {
  if (map.size >= MAX_CACHE_ENTRIES && !map.has(key)) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
  }
  map.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

async function cachedLookup(client, storeName, key, ttlMs, fetcher) {
  const stores = getClientStores(client);
  if (!stores) {
    return fetcher();
  }

  const map = stores[storeName];
  const cached = map.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const inflightKey = `${storeName}:${key}`;
  const pending = stores.inflight.get(inflightKey);
  if (pending) {
    return pending;
  }

  const request = (async () => {
    const value = await fetcher();
    setBounded(map, key, value, ttlMs);
    return value;
  })();

  stores.inflight.set(inflightKey, request);
  try {
    return await request;
  } finally {
    if (stores.inflight.get(inflightKey) === request) {
      stores.inflight.delete(inflightKey);
    }
  }
}

async function getCachedGuildConfig(client, guildId, fetcher) {
  if (!guildId) return null;
  return cachedLookup(client, "guildConfig", String(guildId), DEFAULT_TTL_MS, async () => {
    const data = await fetcher();
    return data
      ? {
          Prefix: data.Prefix || null,
          Volume: data.Volume,
        }
      : null;
  });
}

async function getCachedPrefix(clientOrGuildId, guildIdOrFetcher, maybeFetcher) {
  if (typeof clientOrGuildId === "string") {
    const Prefix = require("../schema/prefix");
    const data = await findOneLean(Prefix, { Guild: clientOrGuildId }, { Prefix: 1, _id: 0 });
    return data?.Prefix || ">";
  }

  const guildId = guildIdOrFetcher;
  const fetcher = maybeFetcher || (() => findOneLean(require("../schema/prefix"), { Guild: guildId }));
  const config = await getCachedGuildConfig(clientOrGuildId, guildId, fetcher);
  return config?.Prefix || null;
}

function invalidatePrefixCache(client, guildId) {
  const stores = getClientStores(client);
  if (!stores) return;
  if (guildId) {
    stores.guildConfig.delete(String(guildId));
  } else {
    stores.guildConfig.clear();
  }
}

async function getCachedIgnoreChannel(client, guildId, channelId, fetcher) {
  if (!guildId || !channelId) return false;
  const key = `${guildId}:${channelId}`;
  return cachedLookup(client, "ignoreChannel", key, DEFAULT_TTL_MS, async () => Boolean(await fetcher()));
}

function invalidateIgnoreCache(client, guildId) {
  const stores = getClientStores(client);
  if (!stores) return;
  if (!guildId) {
    stores.ignoreChannel.clear();
    return;
  }
  const prefix = `${guildId}:`;
  for (const key of stores.ignoreChannel.keys()) {
    if (key.startsWith(prefix)) {
      stores.ignoreChannel.delete(key);
    }
  }
}

async function getCachedBlacklist(client, userId, fetcher) {
  if (!userId) return false;
  return cachedLookup(client, "blacklist", String(userId), BLACKLIST_TTL_MS, async () => Boolean(await fetcher()));
}

function invalidateBlacklistCache(client, userId) {
  const stores = getClientStores(client);
  if (!stores) return;
  if (userId) {
    stores.blacklist.delete(String(userId));
  } else {
    stores.blacklist.clear();
  }
}

async function getCachedNoPrefix(client, userId, fetcher) {
  if (!userId) return null;
  const entry = await cachedLookup(client, "noPrefix", String(userId), DEFAULT_TTL_MS, async () => {
    const doc = await fetcher();
    if (!doc) return { active: false, expiresAt: null };
    return {
      active: Boolean(doc.noprefix),
      expiresAt: doc.expiresAt ? new Date(doc.expiresAt).getTime() : null,
    };
  });

  if (!entry?.active) return false;
  if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
    getClientStores(client)?.noPrefix.delete(String(userId));
    return false;
  }
  return true;
}

function invalidateNoPrefixCache(client, userId) {
  const stores = getClientStores(client);
  if (!stores) return;
  if (userId) {
    stores.noPrefix.delete(String(userId));
  } else {
    stores.noPrefix.clear();
  }
}

async function getCachedUserPref(client, userId, fetcher) {
  if (!userId) return null;
  return cachedLookup(client, "userPref", String(userId), USER_PREF_TTL_MS, async () => {
    const doc = await fetcher();
    return doc?.musicSource || null;
  });
}

function invalidateUserPrefCache(client, userId) {
  const stores = getClientStores(client);
  if (!stores) return;
  if (userId) {
    stores.userPref.delete(String(userId));
  } else {
    stores.userPref.clear();
  }
}

async function getCachedLogsChannel(client, guildId, fetcher) {
  if (!guildId) return null;
  return cachedLookup(client, "logsChannel", String(guildId), DEFAULT_TTL_MS, async () => {
    const doc = await fetcher();
    return doc?.Channel || null;
  });
}

function invalidateLogsCache(client, guildId) {
  const stores = getClientStores(client);
  if (!stores) return;
  if (guildId) {
    stores.logsChannel.delete(String(guildId));
  } else {
    stores.logsChannel.clear();
  }
}

module.exports = {
  findOneLean,
  getCachedGuildConfig,
  getCachedPrefix,
  invalidatePrefixCache,
  getCachedIgnoreChannel,
  invalidateIgnoreCache,
  getCachedBlacklist,
  invalidateBlacklistCache,
  getCachedNoPrefix,
  invalidateNoPrefixCache,
  getCachedUserPref,
  invalidateUserPrefCache,
  getCachedLogsChannel,
  invalidateLogsCache,
};
