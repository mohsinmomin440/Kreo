const { Kazagumo, KazagumoTrack } = require("kazagumo");
const { Connectors, LoadType, Constants } = require("shoukaku");
const { State } = Constants;
const Prefix = require("../schema/prefix");
const { sessionRecoveryStructures } = require("../utils/lavalinkSessionRecovery");

const searchEngines = {
  DEEZER: "dzsearch",
  SPOTIFY: "spsearch",
  YOUTUBE: "ytsearch",
  JIO_SAAVAN: "jssearch",
  APPLE_MUSIC: "amsearch",
  YOUTUBE_MUSIC: "ytmsearch"
};

const fallbackEngines = ["ytmsearch", "amsearch", "spsearch", "ytsearch"];
const SEARCH_RESOLVE_TIMEOUT_MS = 4000;
const SEARCH_CACHE_TTL_MS = 30_000;
const MAX_SEARCH_CACHE_ENTRIES = 200;

function resolveWithTimeout(node, query, timeoutMs = SEARCH_RESOLVE_TIMEOUT_MS) {
  const work = Promise.resolve().then(() => node.rest.resolve(query)).catch(() => null);
  if (typeof setTimeout !== "function" || typeof clearTimeout !== "function") {
    return work;
  }
  let timer;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
    timer.unref?.();
  });
  return Promise.race([work, timeoutPromise]).finally(() => clearTimeout(timer));
}

module.exports = function loadPlayerManager(client) {
  const manager = new Kazagumo(
    {
      defaultSearchEngine: client.config.node_source,
      send: (guildId, payload) => {
        const guild = client.guilds.cache.get(guildId);
        if (guild) guild.shard.send(payload);
      }
    },
    new Connectors.DiscordJS(client),
    client.config.nodes,
    {
      ...client.config.node_options,
      structures: sessionRecoveryStructures(client, client.config.node_options?.structures),
    }
  );

  manager.searchEngines = searchEngines;
  manager.defaultSearchEngine = client.config.node_source;

  const searchCache = new Map();
  const volumeCache = new Map();
  const VOLUME_CACHE_TTL_MS = 60_000;

  function getCachedSearch(cacheKey) {
    const entry = searchCache.get(cacheKey);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      searchCache.delete(cacheKey);
      return null;
    }
    return entry.res;
  }

  function setCachedSearch(cacheKey, res) {
    if (searchCache.size >= MAX_SEARCH_CACHE_ENTRIES && !searchCache.has(cacheKey)) {
      searchCache.delete(searchCache.keys().next().value);
    }
    searchCache.set(cacheKey, {
      res,
      expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
    });
  }

  const createPlayer = manager.createPlayer.bind(manager);
  manager.createPlayer = async function (options) {
    if (options.volume === undefined) {
      let volume = 80;
      const cached = volumeCache.get(options.guildId);
      if (cached && cached.expiresAt > Date.now()) {
        volume = cached.volume;
      } else {
        const saved = await Prefix.findOne({ Guild: options.guildId }).lean();
        const parsed = Number(saved?.Volume);
        volume = Number.isFinite(parsed) && parsed > 0 ? Math.min(100, Math.round(parsed)) : 80;
        if (volumeCache.size >= 5000) volumeCache.delete(volumeCache.keys().next().value);
        volumeCache.set(options.guildId, { volume, expiresAt: Date.now() + VOLUME_CACHE_TTL_MS });
      }
      options = { ...options, volume };
    }
    const player = await createPlayer(options);
    client.voiceHealthMonitor?.startMonitoring(player);
    return player;
  };

  manager.invalidateGuildVolume = function (guildId) {
    if (guildId) volumeCache.delete(guildId);
    else volumeCache.clear();
  };

  manager.search = async function (query, options = {}) {
    if (typeof query !== "string" || !query.trim()) return { type: "SEARCH", tracks: [] };
    query = query.trim();
    const nodes = [...this.shoukaku.nodes.values()]
      .filter((node) => node.state === State.CONNECTED)
      .sort((a, b) => Number(b.name === options.nodeName) - Number(a.name === options.nodeName));
    if (!nodes.length) return { type: "SEARCH", tracks: [] };

    const isUrl = /^https?:\/\//.test(query);

    if (isUrl) {
      const cachedUrlRes = getCachedSearch(`url:${query}`);
      if (cachedUrlRes) {
        const result = processSearchResult(cachedUrlRes, options.requester);
        if (result.tracks.length) return result;
      }

      for (const node of nodes) {
        const directRes = await resolveWithTimeout(node, query);
        if (directRes && directRes.loadType !== LoadType.ERROR) {
          const result = processSearchResult(directRes, options.requester);
          if (result.tracks.length) {
            setCachedSearch(`url:${query}`, directRes);
            return result;
          }
        }
      }

      if (query.includes('youtube.com') || query.includes('youtu.be')) {
        const videoId = query.match(/(?:v=|\/)([a-zA-Z0-9_-]{11})/)?.[1];
        if (videoId) {
          query = `intitle:${videoId}`;
        }
      }
    }

    let searchEngineList = [options.engine || this.defaultSearchEngine];
    searchEngineList = [...new Set([...searchEngineList, ...fallbackEngines])];

    for (const engine of searchEngineList) {
      const searchQuery = `${engine}:${query}`;
      const cachedRes = getCachedSearch(searchQuery);
      if (cachedRes) {
        const result = processSearchResult(cachedRes, options.requester);
        if (result.tracks.length) return result;
      }

      for (const node of nodes) {
        const res = await resolveWithTimeout(node, searchQuery);
        if (res && res.loadType !== LoadType.ERROR && res.data) {
          const result = processSearchResult(res, options.requester);
          if (result.tracks.length) {
            setCachedSearch(searchQuery, res);
            return result;
          }
        }
      }
    }

    return { type: "SEARCH", tracks: [] };
  };

  function processSearchResult(res, requester) {
    switch (res.loadType) {
      case LoadType.TRACK:
        return {
          type: "TRACK",
          tracks: [new KazagumoTrack(res.data, requester)]
        };
      case LoadType.PLAYLIST:
        return {
          type: "PLAYLIST",
          playlistName: res.data.info.name,
          tracks: res.data.tracks.map((track) => new KazagumoTrack(track, requester))
        };
      case LoadType.SEARCH:
        return {
          type: "SEARCH",
          tracks: res.data.map((track) => new KazagumoTrack(track, requester))
        };
      default:
        return { type: "SEARCH", tracks: [] };
    }
  }

  client.manager = manager;
  return manager;
};
