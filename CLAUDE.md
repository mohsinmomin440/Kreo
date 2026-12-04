# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Kreo** is a Discord music bot with a Next.js web dashboard. The bot uses discord.js, Kazagumo, and Shoukaku with a Lavalink v4 node. The dashboard uses Next.js 16, React 19, and Discord OAuth. MongoDB stores persistent settings and music collections.

**Author:** Mohsin.Exe (source-available license, noncommercial use permitted)

## Architecture

```
Browser ── Discord OAuth ── Next.js dashboard
   │                              │
   │ signed Socket.IO ticket      │ private, authenticated HTTP
   ▼                              ▼
Socket.IO proxy ──────────── Bot bridge / cluster manager
                                   │
                         Discord bot ── Lavalink
                                   │
                                MongoDB
```

### Key Components

- **devrock.js** — Bot cluster manager and dashboard bridge (entry point). Starts `index.js` workers via `discord-hybrid-sharding`.
- **index.js** — Discord bot worker entry point
- **src/commands/** — Slash/prefix commands organized by category (Music, Config, Filters, Favourites, Playlists, Owner, Utility, Information)
- **src/events/** — Discord client, Lavalink node, and player event handlers
- **src/utils/** — Playback resolution, bridge auth, lyrics, voice health, player utils, dashboard playback
- **src/config.js** — Environment configuration loader
- **src/schema/** — Mongoose models (24/7, blacklist, ignore channels, liked tracks, logs, etc.)
- **dashboard/** — Next.js App Router dashboard with Discord OAuth, server management, playback controls

### Communication Flow

1. Dashboard authenticates user via Discord OAuth (NextAuth)
2. Dashboard issues short-lived Socket.IO tickets for real-time updates
3. Dashboard forwards actions via private HTTP bridge (requires `DASHBOARD_BRIDGE_SECRET`)
4. Bridge validates request, checks user permissions (voice channel, blacklist), forwards to correct cluster
5. Cluster executes on player, emits `DASHBOARD_EVENT` back to bridge via IPC
6. Bridge broadcasts to dashboard clients via Socket.IO rooms (`guild:${guildId}`)

## Development Commands

```bash
# Install dependencies (both bot and dashboard)
npm ci
npm ci --prefix dashboard

# Development (hot reload both)
npm run dev

# Bot only
npm run dev:bot

# Dashboard only
npm run dev:dash

# Production build + start
npm run build --prefix dashboard
npm start

# Run tests
npm test

# Lint dashboard
npm run lint --prefix dashboard

# Check service connections (Discord, MongoDB, Lavalink)
npm run check:services
```

## Configuration

Two environment files required:

**Root `.env`** (bot + bridge):
- `DISCORD_TOKEN` / `BOT_TOKEN`
- `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`
- `OWNER_IDS` (comma-separated Discord user IDs)
- `BOT_PREFIX` (default `>`)
- `MONGO_URI` / `MONGODB_URL`
- `LAVALINK_URL`, `LAVALINK_PASSWORD`, `LAVALINK_SECURE`, `LAVALINK_SOURCE`
- `DASHBOARD_BRIDGE_SECRET` (must match dashboard)
- `BRIDGE_PORT` (default 2000)
- `DASHBOARD_ALLOWED_ORIGINS`

**`dashboard/.env.local`**:
- `NEXTAUTH_URL`, `NEXTAUTH_SECRET`
- `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`
- `MONGO_URI`
- `DASHBOARD_API_URL`, `DASHBOARD_SOCKET_URL` (point to bridge)
- `DASHBOARD_BRIDGE_SECRET` (must match root)

## Testing

- Uses Node.js built-in test runner (`node --test`)
- Tests in `tests/` directory (e.g., `dashboard-bridge-playback.test.cjs`, `security.test.cjs`)
- Run single test: `node --test tests/specific-test.test.cjs`

## Key Implementation Details

### Bot Bridge (`devrock.js`)
- Express + Socket.IO server on `BRIDGE_PORT`
- CORS restricted to `DASHBOARD_ALLOWED_ORIGINS` + dashboard origin
- All `/api/*` routes (except `/health`) require `x-kreo-bridge-secret` header
- Cluster IPC for cross-shard player state and dashboard events

### Player State Serialization
- Cluster workers return fully serialized track data (with fallback metadata resolution)
- Bridge returns cluster data directly — **do not re-serialize** in bridge (see `GET /api/guild/:id`)

### Voice Health Monitor
- Monitors idle players, refreshes connections after threshold
- Uses `lastActivityTime` / `monitorStartTime` from player data
- Handles player destruction race conditions

### Autoplay
- Searches multiple engines in parallel (`ytmsearch`, `ytsearch`, `spsearch`, etc.)
- Filters duplicates and recent tracks
- Sets `autoplayInProgress` flag on player data to prevent concurrent runs

### Rate Limiting (Dashboard)
- In-memory Map with TTL cleanup
- Fixed: cleanup now collects expired keys before deletion to avoid iteration mutation

## Security Notes

- Never commit `.env` files or real credentials
- Bridge secret must be strong and shared only between bot and dashboard
- Dashboard validates user's Discord guild membership + voice channel access before forwarding actions
- Blacklist check on playback actions
- Owner commands restricted to `OWNER_IDS` only

## Project Structure

```
Kreo/
├── devrock.js              Bot cluster manager and dashboard bridge (entry point)
├── index.js                Discord bot worker entry point
├── src/
│   ├── commands/           Commands, one folder per category
│   │   ├── Music/          play, pause, skip, search, volume, etc.
│   │   ├── Filters/        8D Audio, BassBoost, NightCore, etc.
│   │   ├── Favourite/      like, unlike, playliked
│   │   ├── Playlist/       pl-create, pl-add, pl-play, etc.
│   │   ├── Config/         247, setprefix, ignore
│   │   ├── Owner/          blacklist, mutual, serverinfo
│   │   ├── Utility/        autofix, avatar, banner, membercount
│   │   └── Information/    help, ping, stats, invite, support
│   ├── events/
│   │   ├── Client/         interactionCreate, messageCreate, ready
│   │   ├── Node/           ready (Lavalink node events)
│   │   └── Players/        playerStart, playerUpdate
│   ├── loaders/            Command, event, node, and player loaders
│   ├── schema/             Mongoose models (247, blacklist, ignorechannel, liked, logs, noprefix, playlist, prefix, setup, userpreferences, vcstatus, autorole, voicerole)
│   ├── utils/
│   │   ├── config.js       Environment config loader
│   │   ├── bridgeAccess.js Playback member validation (voice channel, blacklist)
│   │   ├── dashboardPlayback Dashboard track resolution and voice refresh
│   │   ├── actionLogger.js   Action logging utility
│   │   ├── voiceHealthMonitor.js Voice connection recovery
│   │   ├── playerUtils.js    Player helper functions
│   │   ├── helpMenu.js       Command help display
│   │   ├── progressbar.js    Track progress bar utility
│   │   └── dashboardSocketAuth.js Socket.IO ticket verification
│   └── structures/
│       └── MusicClient.js    Custom client with extended features
├── tests/                  Automated regression checks
├── scripts/                Service connection verification
└── dashboard/
    ├── src/app/
    │   ├── api/              API routes (bot proxy, discord callbacks, settings)
    │   ├── dashboard/        Server management pages
    │   └── ...               Landing page, privacy, terms
    ├── src/components/     Shared UI components
    ├── src/lib/            Client-side utilities
    └── ...
```

## Running Tests

```bash
# Run all tests
npm test

# Run specific test file
node --test tests/security.test.cjs
node --test tests/dashboard-bridge-playback.test.cjs

# Tests use Node.js built-in test runner with mocked services
# Security tests verify bridge authorization, socket ticket validation, and playback access control
```

## License

Source-available under `LICENSE`. Commercial use, resale, and public redistribution of modified versions require written permission.