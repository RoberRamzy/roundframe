# Roundframe

Roundframe is a workspace-based quiz platform for teams, schools, clubs, and events. Create a quiz, invite a roster or share a guest link, and publish standings when your group is ready.

![Roundframe's autumn welcome screen](docs/images/welcome.webp)

## What it does

| Feature | How it works |
| --- | --- |
| Workspaces and cohorts | Owners manage workspace settings and invite organizers. Organizers can manage the cohorts assigned to them. |
| Roster entry | Import participants from Excel or CSV, issue one-time activation codes, and let participants return with a six-digit PIN. |
| Guest entry | An owner can share a quiz link. Guests choose a display name and can resume their attempt in the same browser. |
| Quizzes and review | Set the schedule and timer, add multiple-choice or ordering questions, and review submitted attempts. Authorized staff can correct answer keys and manage replacement attempts. |
| Live and cumulative standings | Publish an individual quiz board or cumulative workspace standings. Shared boards display participant aliases. Guest scores contribute only to their individual quiz. |
| Appearance | Owners choose Spring, Summer, Autumn, or Winter. Visitors can use light or dark mode in English or Arabic. Winter snowfall respects reduced motion and pauses during a timed attempt. |

![Winter leaderboard for a synthetic general-knowledge quiz](docs/images/leaderboard.webp)

## How it works

1. **Set up a workspace.** Provision an owner, send invitations to organizers, and create cohorts if you plan to enroll a roster.
2. **Create and share a quiz.** Add questions, choose an entry mode, set the schedule, and activate the quiz. Participants enter through a roster invitation or a guest link.
3. **Review and publish.** The API saves answers and scores completed attempts. Authorized staff can review outcomes and publish standings. A live leaderboard is marked provisional until results are published.

## System design

```mermaid
flowchart LR
    User["Participant, guest, or organizer"]
    Web["Next.js and React<br/>Web interface"]
    API["NestJS REST API<br/>Workspace access, attempts, scoring, and publication"]
    DB[("PostgreSQL<br/>Workspaces, rosters, quizzes, and scores")]

    User -->|Browser| Web
    Web -->|Same-origin API proxy| API
    API -->|Prisma and transactions| DB
```

The API checks workspace membership and cohort permissions on protected requests. It controls attempt deadlines, saves answers with revision checks, and calculates scores from question snapshots. Public leaderboard endpoints expose standings only when published. Per-workspace seasons are saved in PostgreSQL. The browser keeps each visitor's language, light or dark preference, and seasonal-effects setting.

| Location | Stack and responsibility |
| --- | --- |
| [`apps/web`](apps/web) | Next.js App Router, React, TypeScript, and CSS. Provides the welcome screens, quiz player, staff tools, and leaderboards. |
| [`apps/api`](apps/api) | NestJS, Zod, Prisma, and PostgreSQL. Owns sessions, permissions, scheduling, persistence, scoring, and publication. |
| [`apps/api/prisma`](apps/api/prisma) | Database schema, migrations, and workspace provisioning. |
| [`tests`](tests) and [`apps/api/test`](apps/api/test) | Playwright browser tests and PostgreSQL-backed API tests. |

## Run locally

Use Node.js 24.12 or later, npm, and Docker with Compose.

```sh
cp .env.example .env
# Set POSTGRES_PASSWORD and the matching password in DATABASE_URL.
set -a
. ./.env
set +a

npm ci
npm run setup
docker compose up -d --wait
npm run build
npm run db:migrate --prefix apps/api
npm run workspace:provision --prefix apps/api
```

Run the following commands in separate terminals, with the same `.env` loaded in both.

```sh
npm start --prefix apps/api
npm start --prefix apps/web
```

Visit [localhost:3000](http://localhost:3000) or follow the owner setup link printed by the provisioning command. Use a new, unclaimed owner link for browser tests.

## Verify

```sh
TEST_DATABASE_URL="$DATABASE_URL" npm test --prefix apps/api
npx playwright install chromium

export ROUND_FRAME_TEST_ORIGIN=http://localhost:3000
export ROUND_FRAME_TEST_OWNER_EMAIL="$OWNER_EMAIL"
export ROUND_FRAME_TEST_SETUP_LINK="<fresh owner setup link>"
npm run test:browser
```

The API tests create and remove a separate schema. The browser tests create a synthetic quiz in the workspace provided for testing.

## Deployment

Roundframe is ready to run locally. A hosted pilot needs a dedicated PostgreSQL database, separate web and API deployments, and a hosting plan that permits commercial use. Set `PUBLIC_ORIGIN` to the web origin and `API_URL` to the API origin, apply migrations, and provision the first owner. Share the one-time setup link privately.
