<div align="center">

# 🎄 Joulupelit · Christmas Games

**Four Christmas arcade games for a school hallway kiosk, plus a shared top-10 that can't be faked in five minutes.**

*Neljä joulupeliä koulun käytävälle: kävele ohi, pelaa, kirjoita nimesi listalle.*

![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![D1](https://img.shields.io/badge/Database-D1%20(SQLite)-003B57?logo=sqlite&logoColor=white)
![Vanilla JS](https://img.shields.io/badge/Games-vanilla%20JS%20%2B%20Canvas-F7DF1E?logo=javascript&logoColor=black)
![No dependencies](https://img.shields.io/badge/runtime%20deps-0-2f9a6e)
![Languages](https://img.shields.io/badge/UI-suomi%20%7C%20English-c8102e)

### ▶ [Play it: joulupelit.kirills-portfolio.workers.dev](https://joulupelit.kirills-portfolio.workers.dev)

<img src="docs/screens/hub.jpg" alt="The game menu with four illustrated cards" width="820">

</div>

## The games

| | Game | How it plays |
|---|---|---|
| <img src="docs/screens/lahjatorni.jpg" width="260"> | **Lahjatorni**<br>*Gift Tower* | A crane swings a gift over the tower and the gift keeps its swing when you let go, so timing is everything. Dead centre is PERFECT, perfects in a row multiply up to x5, a golden gift gives a life back, three misses end the game. |
| <img src="docs/screens/lento.jpg" width="260"> | **Joulupukin lento**<br>*Santa's Flight* | Steer the sleigh over a Finnish village and drop gifts so they fly into the chimneys. Only houses with a lit candle want one; jackdaws and fireworks cost Christmas spirit, and every night is faster. |
| <img src="docs/screens/tehdas.jpg" width="260"> | **Tonttujen tehdas**<br>*Elf Factory* | Toys roll off the machine; send the front one into the sack whose wish card fits. Shifts add broken toys (let them go to repair), colour wishes and exact wishes. |
| <img src="docs/screens/duel.jpg" width="260"> | **Lumipallosota**<br>*Snowball Duel* | Hold to swing the power, release to throw. Crouch behind your snow fort to make snowballs, shoot parachute gifts for power-ups. Solo against ever sharper elves, or two players on one keyboard. |

Every game is a single HTML file with a `<canvas>`, written from scratch with no libraries and no images except the menu art.

## Built for a kiosk

Nobody stands next to a hallway screen to explain it, so each game is built to be found, learned and left alone:

- **Attract mode.** When idle, a bot plays the game behind the title, the rules and the top-10.
- **Walk-up controls.** One key, one click or one tap starts a game. Hints show on screen during the first seconds.
- **Idle reset.** 25 s without input during a game, or 30 s on the results screen, and the game goes back to its demo (a half-typed name is saved as *Nimetön*).
- **Top-10 with ranks.** Players type their name, get a rank title ("Joulupukin oma tonttu"…) and see how far the next rank is.
- **Finnish first, English one key away.** `L` or the FI | EN switch changes the language. `M` mutes. `F` toggles full screen. The choice is shared by every game.
- **Any screen.** Fixed 1000-unit height and a variable width, checked on 4:3 and 16:9.

## The shared leaderboard

The games and menu are static files. A small Cloudflare Worker serves them and answers `/api/*`, with scores stored in D1 (SQLite).

```mermaid
flowchart LR
  K[Kiosk / phone / laptop] -->|static files| W[Cloudflare Worker]
  K -->|/api/start, /api/score, /api/top| W
  W --> D[(D1: scores)]
  W -. ADMIN_KEY, SECRET .- S[Worker secrets]
```

| Endpoint | What it does |
|---|---|
| `POST /api/start {game}` | Starts a run and returns a signed **run token** (HMAC with the server's start time) |
| `POST /api/score {game, name, score, extra, token}` | Saves a result and returns the new top-10 and the result's place |
| `GET /api/top?game=…` | Top-10 of one game |
| `GET /api/records` | Best result per game (for the menu cards) |
| `POST /api/admin/check \| delete \| clear` | Moderation, `Authorization: Bearer <ADMIN_KEY>` |

Without a server (opened as a file, or the network is down), every game silently falls back to a local top-10 in `localStorage`.

### Anti-cheat

A browser game can never fully trust the client. These checks make a fake score slow and boring to produce, which is enough for a school:

- **Run tokens.** A score is only accepted with a token from `/api/start`, signed with a server secret and bound to one game. The **server's clock** measures how long the run lasted.
- **Plausibility limits.** Each game has `score ≤ base + perSec × seconds` and a similar limit for its second number (floors, gifts, rounds, toys). It also has a minimum run length. The limits sit above what a perfect autoplay bot reached in the real game (`src/lib.js`).
- **One result per run.** A token's nonce is a `UNIQUE` column, so replaying the same token is rejected.
- **Rate limit.** At most 20 results per 10 minutes from one IP. IPs are stored only as salted hashes.
- **Same-origin writes.** POSTs that carry another site's `Origin` are refused.
- **Name filter.** Names are trimmed to 12 letters or digits. Rude names in Finnish, English and Russian become *Tonttu*. The filter also catches leetspeak (`V1ttu`), stretched letters (`fuuuck`) and Cyrillic look-alikes, and is unit-tested against real names such as *Sukka*, *Tassu* and *Sebastian*.

### Moderation: `Ctrl + Shift + K`

On any game, `Ctrl+Shift+K` opens the admin panel: enter the admin password, then delete single entries (two clicks) or clear the whole board. The password is checked on the server; wrong passwords are counted and lock the IP for 15 minutes after 8 tries. With no server it falls back to the old local "press twice to clear" behaviour.

## Run it locally

```bash
npm install
npx wrangler d1 migrations apply joulupelit --local
printf 'SECRET="dev-secret"\nADMIN_KEY="dev-admin"\n' > .dev.vars
npm run dev            # http://localhost:8787
npm test               # name filter, limits and token tests (node --test)
```

Add `#debug` to a game URL (`/games/duel#debug`) to expose a test hook (`window.__duel`, `__tower`, `__lento`, `__tehdas`) that can fast-forward a run with the built-in bot.

## Deploy (Cloudflare, free tier)

```bash
npx wrangler login
npx wrangler d1 create joulupelit                    # put the printed database_id into wrangler.jsonc
npx wrangler d1 migrations apply joulupelit --remote
openssl rand -base64 32 | npx wrangler secret put SECRET
npx wrangler secret put ADMIN_KEY                    # the moderation password
npm run deploy                                       # https://joulupelit.<account>.workers.dev
```

## Project layout

```
public/
  index.html          menu (cards, keyboard navigation, loads a game into an iframe)
  games/*.html        the four games, one self-contained file each
  shared/online.js    shared top-10 client + moderation panel
  icons/              menu art
src/
  worker.js           /api routes, D1 queries, admin
  lib.js              limits per game, run tokens, name filter (pure, unit-tested)
migrations/           D1 schema
test/                 node:test unit tests
```

## Credits

Game design, code and the shared leaderboard by **Kirill Jegosin** ([@Ar7ti](https://github.com/Ar7ti)), built with Claude Code. The menu art was generated with the ChatGPT image model in a Finnish folk-print style and picked by hand. The fonts are Russo One and Rubik from Google Fonts.

MIT licensed.
