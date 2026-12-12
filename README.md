# Clash City BR — API

REST API that powers [Clash City BR](https://github.com/clashcitybr/clashcitybr.github.io): it syncs Clash of Clans war data from the official Supercell API, stores the history in MongoDB and serves rankings, player profiles, league rosters and push notifications to the web app.

> This is the backend. For screenshots, features and the full architecture, see the **[main project README](https://github.com/clashcitybr/clashcitybr.github.io)**.

## Tech stack

- **Node.js + Express**: REST API
- **Prisma ORM + MongoDB Atlas**: main data storage (members, wars, seasons, league rosters)
- **JSON files on disk**: lightweight auxiliary data (push subscriptions, defense stats, usage events, recommended attacks), written atomically through a temp file
- **Supercell Clash of Clans API**: war, member and player data (through a static-IP proxy)
- **web-push (VAPID)**: browser push notifications
- **Baileys**: automated alerts to the clan's WhatsApp group
- **PM2 on a Linux VM**: keeps the service running 24/7

## How it works

1. A scheduled job (every 15 minutes) calls the `/sincronizar-guerra` route, which fetches the current war from the Supercell API.
2. Each attack is stored in MongoDB through Prisma, without duplicates.
3. The frontend (static, on GitHub Pages) calls this API with `fetch` to show rankings, profiles and history.
4. At 00:05 (Brasília time) on the 1st of each month, the season is archived so the new ranking starts empty. Every close is saved as a new version of the month (old versions are never overwritten) and the members table is copied before it is reset.
5. Between the 1st and the 3rd of the month, at 20:00 (Brasília), one recap message of the closed month goes to the WhatsApp group, once the last war of that month has ended (on the 3rd it is sent anyway). Each month is sent at most once (tracked in `retrospectivas-avisadas.json`).
6. Write operations are protected by an Express middleware (`autenticarAdmin`): each admin has their own named key (`ADMIN_KEYS`), compared with `crypto.timingSafeEqual`, and every admin action is logged to `admin-log.jsonl` (who, what, when). CORS only allows the site's origin.

## Endpoints

🔒 = requires the `x-admin-key` header

**Members and clans**
| Method | Route | Description |
|---|---|---|
| GET | `/membros` | Members with war statistics (monthly ranking) |
| GET | `/membros-cla` | Live member list from Supercell |
| GET | `/membros-familia` | Members across all clans in the family |
| GET | `/clas/resumo` | Summary of each clan |

**Players**
| Method | Route | Description |
|---|---|---|
| GET | `/jogador/:tag` | Player profile (live Supercell data) |
| GET | `/jogador/:tag/guerras` | Player's war attacks |
| GET | `/jogador/:tag/evolucao` | Performance per season (for charts) |
| GET | `/jogador/:tag/conquistas` | Player achievements |
| GET | `/painel/:tag` | Personal dashboard data ("My Dashboard") |

**Wars and seasons**
| Method | Route | Description |
|---|---|---|
| GET | `/guerra-atual` | Current war |
| GET | `/guerras/:cla` | War history of a clan |
| GET | `/defesas` | Defense statistics |
| POST | `/sincronizar-guerra` 🔒 | Syncs the current war from Supercell (called by the scheduler) |
| POST | `/processar-warlog` 🔒 | Processes the war log |
| POST | `/fechar-temporada` 🔒 | Archives the previous month (`?forcar=1` saves a new version of a month already archived) |
| GET | `/historico/:mes/versoes` 🔒 | Saved versions of a month |
| POST | `/historico/:mes/restaurar/:versao` 🔒 | Shows an older version again (saved as a new version) |
| GET | `/copias-membros` 🔒 | Copies of the members table taken before each reset |
| GET | `/historico` | List of archived seasons |
| GET | `/historico/:mes` | Ranking of an archived month |
| GET | `/retrospectiva` | Month recap of the last closed month: podium, defense leader ("Muralha"), plus most 3-star attacks and best 3-star streak (not shown on the card) |
| GET | `/retrospectiva/:mes` | Same recap for a given closed month (`YYYY-MM`) |
| GET | `/capital/:cla` | Clan Capital data |

**League (CWL)**
| Method | Route | Description |
|---|---|---|
| GET | `/cwl/:cla` | League roster of a clan |
| POST | `/cwl/:cla` 🔒 | Saves the league roster |
| DELETE | `/cwl/:cla` 🔒 | Clears the league roster |

**Recommended attacks**
| Method | Route | Description |
|---|---|---|
| GET | `/ataques` | Recommended armies and hero equipment |
| GET | `/ataques/catalogo` 🔒 | Catalog used by the admin editor |
| POST | `/ataques/exercitos` 🔒 | Adds an army |
| PUT | `/ataques/exercitos/:id` 🔒 | Updates an army |
| DELETE | `/ataques/exercitos/:id` 🔒 | Removes an army |
| PUT | `/ataques/equipamentos` 🔒 | Updates hero equipment |

**Push notifications**
| Method | Route | Description |
|---|---|---|
| GET | `/vapid-public-key` | Public key for the browser subscription |
| POST | `/subscribe` | Subscribes a device |
| POST | `/subscribe/consultar` | Checks a subscription |
| DELETE | `/subscribe` | Removes a subscription |

**Other**
| Method | Route | Description |
|---|---|---|
| POST | `/uso` | Records anonymous usage events |
| GET | `/uso/resumo` 🔒 | Usage summary for the clan leader |
| GET | `/admin/verificar` 🔒 | Validates the admin key and returns the admin's name |
| GET | `/admin/registro` 🔒 | Latest admin actions (who, what, when) |
| GET | `/api/instagram` | Proxy for the clan's Instagram feed |

## Running locally

```bash
git clone https://github.com/clashcitybr/clash-city-br-api.git
cd clash-city-br-api
npm install
cp .env.example .env      # fill in your own values
npx prisma generate
npm start
```

You need:
- a MongoDB Atlas database
- a Clash of Clans API token from [developer.clashofclans.com](https://developer.clashofclans.com)
- a VAPID key pair (`npx web-push generate-vapid-keys`)

On the first run, scan the QR code shown in the terminal to connect WhatsApp. The session is saved locally and is never committed.

### Local development without Supercell (example data)

Runs against a MongoDB on your own machine, with fictional data, no WhatsApp and no Supercell token. Needs Docker.

```bash
npm install
cp .env.local.example .env      # local database + MODO_EXEMPLO=1
npm run banco:local             # MongoDB in Docker (replica set, required by Prisma)
npx prisma db push && npx prisma generate
npm run exemplos                # loads exemplos/guerra.json
npm start                       # http://localhost:3333
npm run exemplos:limpar         # deletes only the example data
```

- `npm run exemplos -- carregar path/to/ultima-guerra.json` loads any war saved in the Supercell format, such as a copy of the server's `ultima-guerra.json` ("war snapshot").
- Everything created is marked: player tags start with `#EXEMPLO` (letters that never appear in real tags) and other ids with `exemplo-`. The clean-up command deletes only those.
- The script refuses to run when `DATABASE_URL` is not a local `mongodb://` address (for example any `mongodb+srv://` Atlas URL). With `MODO_EXEMPLO=1` the server also refuses to start on a non-local database, does not connect to WhatsApp, and `/guerra-atual` returns the example war.
- To open the pages against it, point `BACKEND_URL` in the front's `config.js` to `http://localhost:3333` (only on your machine) and serve the page from an origin listed in `CORS_ORIGENS`.

## Project structure

```
server.js           Express app: routes, scheduled jobs, WhatsApp and push integration
liga-guerras.js     Clan War League (CWL) module: rounds, standings and alerts
lib/                Pure business rules, with no database, file or network access
  defesas.js        War defense rules ("Wall of the Month"): what counts as a held defense
  ranking.js        Single ranking criterion used by the live ranking, history and Hall of Fame
  notificacoes.js   Push subscription clean-up and notification preferences
  ataques.js        Validation of recommended armies (official copy-army links only)
  evolucao.js       Account progress between snapshots and achievement tiers
  clas.js           Translation of league names to Portuguese
  datas.js          Month and day helpers (Brasília time zone)
  admin.js          Admin keys (one per person), timing-safe check and action log
  cors.js           Allowed browser origins
  temporadas.js     Season close with versions and member copy
  exemplos.js       Example data for local development (local-database guard)
test/               Automated tests (Node's built-in test runner)
prisma/             Database schema
scripts/            Command-line tools (npm run exemplos)
exemplos/           Fictional war used as example data
```

The one-off maintenance scripts (`investigar-liga.js`, `recuperar-guerras.js`, `recuperar-defesas-ngrok.py`) stay in the root on purpose: they read and write files next to themselves on the server.

## Tests

```bash
npm test
```

The tests cover the rules that decide what users see: ranking order, which defenses count for the "Wall of the Month", the CWL standings and X-ray, army validation, push preferences and the admin key check. They need no database, token or internet connection.

They run automatically on every push and pull request through GitHub Actions (`.github/workflows/testes.yml`).

## Environment variables

See [`.env.example`](.env.example):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | MongoDB Atlas connection string |
| `CLASH_API_KEY` | Clash of Clans API token |
| `ADMIN_KEY` | Secret for admin routes |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Push notification keys |

## Author

Built by **Carlos Daniel** · [GitHub](https://github.com/CarlosdaniDev) · [LinkedIn](https://www.linkedin.com/in/carlos-daniel-5b49b11b2)
