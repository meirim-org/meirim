# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Meirim.org is an Israeli civic engagement platform that makes urban planning information accessible to citizens. It consists of three parts: a **crawler** (data collection from Israeli planning authorities), a **backend API** (Express.js), and a **frontend** (React). The server and client are separate packages in this monorepo (no workspace tooling).

## Common Commands

The server runs on Node 18. The client is built with Node 14 (`.nvmrc`).

### Server (from `server/`)
```bash
npm install                    # Install dependencies
npm start                      # Start API server on port 3001
npm run serve                  # Start the production API server on port 80
npm run crawl                  # Run the plan crawler
npm run watch                  # Start with nodemon (auto-reload)
npm run lint                   # ESLint with auto-fix on the whole server folder
npm test                       # Run all tests (Mocha, requires the test database below)
npm run test:integration       # Run integration tests in watch mode
```

Run a single test file:
```bash
NODE_ENV=test ./node_modules/.bin/mocha ./tests/unit/some_test.js --exit --require ./tests/setup.js --timeout 40000
```

Database migrations (from `server/`):
```bash
npx knex migrate:latest
```

The server doesn't start without `session.secret` and `cypher.secret`, and the crawler jobs also need `coralogix.apikey` and `coralogix.serviceName`. Set them in `server/config/local.json` (any value works for development).

### Client (from `client/`)
```bash
npm install          # Install dependencies
npm start            # Dev server on port 3000 (proxies /api to localhost:3001)
npm run build        # Production build
npx cypress open     # Open Cypress E2E test UI
```

### Test Database Setup
Tests require MySQL on port **33060** (intentionally non-standard to prevent accidental use of dev DB), with a database named `test_meirim`:
```bash
# --platform is needed on Apple Silicon, since mysql:5.7 has no ARM image
docker run --name meirim-test-db --platform linux/amd64 -p 33060:3306 -e MYSQL_ROOT_PASSWORD=password -d mysql:5.7
# once MySQL is up:
docker exec meirim-test-db mysql -uroot -ppassword -e "CREATE DATABASE test_meirim character set UTF8 collate utf8_bin; SET GLOBAL sql_mode=(SELECT REPLACE(@@sql_mode,'ONLY_FULL_GROUP_BY,',''));"
```

## Architecture

### Monorepo Structure
- `server/` — Express API + crawler + data pipeline (CommonJS/Node.js)
- `client/` — React 17 SPA (Create React App via react-app-rewired)
- `cli/` — CLI install scripts
- `docs/` — Project documentation

### Server Architecture
- **Entry points**: `server/bin/api` (dev, port 3001), `server/bin/serve` (production, port 80, also serves `/health` and `/version`). Neither serves the frontend
- **Routes**: `server/api/apiRoutes.js`. `bin/serve` mounts them under `/api`, `bin/api` at the root (the client's dev proxy removes `/api`)
- **Controllers**: `server/api/controller/` — business logic. Routes use `wrap()` (responds with `status`, `data`, `pagination` and `me`) or `publicWrapper()` (responds with the data alone). **Neither checks who is signed in**:
  - The base controller's `read`, `create`, `patch` and `delete` ask the model's `canRead`, `canCreate` and `canEdit`. Reading and creating are refused unless the model allows them, and `canEdit` must be defined for `patch` and `delete`
  - `browse` and custom methods check nothing by themselves, so check `req.session.person` where it matters
- **Models**: `server/api/model/` — Bookshelf.js ORM models extending `base_model.js`
- **Services**: `server/api/service/` — email, geocoding, database connection
- **Libraries**: `server/api/lib/` — config, logging (Winston), session, encryption, image processing
- **Database**: MySQL 5.7 with Knex migrations (`server/migrations/`) and Bookshelf ORM
- **Config**: `server/config/default.json` base config, override with `server/config/local.json` (not committed)

### Crawler Architecture
Crawlers live in `server/bin/` and scrape Israeli planning data sources:
- `iplan` — main plan crawler (Kavim Kchulim/iplan national database)
- `fetch_tree_permit` — tree permit scrapers from multiple municipalities
- `complete_mavat_data` — enriches plans from Mavat (Ministry of Interior) using Puppeteer
- `send_emails` / `send_emails_trees` — alert delivery
- `plan_status_change` — monitors plan status transitions
- `aggregate_views` — analytics aggregation

Data source scrapers are in `server/api/lib/mavat/` (national planning authority) and `server/api/lib/trees/` (tree permits: Tel Aviv, Haifa, Jerusalem, Hod Hasharon, Ramat Gan, Beer Sheva and Yavne, plus KKL and the regional forestry offices).

### Client Architecture
- **State management**: Redux Toolkit with slices in `client/src/redux/` (plan, search, tree, comments, user, etc.) + Redux Persist
- **Routing**: React Router v5, with the routes in `client/src/App.js`
- **UI**: Material-UI v4 with custom theme (`client/src/theme.js`) + Styled Components
- **Maps**: Mapbox GL and Leaflet/React Leaflet
- **API proxy**: `client/src/setupProxy.js` forwards `/api/*` to `localhost:3001` in development, without the `/api` prefix
- **Locale**: Hebrew support in `client/src/locale/`

### Testing
- **Backend**: Mocha + Chai + Sinon + Nock. Tests in `server/tests/integration/` and `server/tests/unit/`. Setup in `server/tests/setup.js`
- **Frontend E2E**: Cypress. Config in `client/cypress.json`

## Code Style

Both server and client use **tabs for indentation**, single quotes, semicolons required, Unix line breaks. The server ESLint extends `eslint:recommended`; the client extends `eslint:recommended` + `plugin:react/recommended` + `prettier`.
