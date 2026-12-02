# Roundframe

Roundframe is a full-stack quiz platform for teams, schools, clubs, and events. Organizers run timed quizzes from a private roster or a guest link, monitor attempts, and publish standings. Participants can resume a saved attempt after a refresh or a connection interruption.

[Live site](https://roundframe-quiz.vercel.app/) · [Product specs](#product-specs) · [System design](#system-design) · [API map](#api-map) · [Run locally](#run-locally)

The live site opens to the public welcome page. Organizer access is invitation-based. The screenshots use synthetic quiz data.

![Roundframe’s autumn welcome page with an illustrated window and organizer entry point](docs/images/welcome.webp)

## Product specs

| Area | Implemented behavior |
| --- | --- |
| Workspaces | Owners manage members, cohorts, and appearance. Organizers work within assigned cohorts. Workspace membership scopes administrative access. |
| Roster entry | Import up to 1,000 participant records per request from CSV or Excel. Use one-time activation codes and six-digit PINs for subsequent sign-in. |
| Guest entry | Share a quiz-specific link. A guest chooses a display name and can resume the attempt in the same browser. |
| Quiz authoring | Create multiple-choice and ordering questions, configure points, open and close times, and a per-attempt timer. Timed quizzes accept a limit from 1 to 1,440 minutes. |
| Attempt review | Monitor participation, inspect submitted answers, correct keys and regrade, and authorize a replacement or exclude an attempt from standings. |
| Results | Publish quiz results separately from the public leaderboard. Show provisional live standings, choose a tie policy, and export results as CSV or XLSX. |
| Cumulative standings | Aggregate eligible scores within one workspace. Guest scores count toward their own quiz board. Public boards use display names or aliases. |
| Accessibility and themes | English and Arabic with right-to-left layouts, light and dark modes, and four workspace seasons. Autumn leaves, spring petals, summer fireflies, and winter snow respect reduced motion and pause during timed quizzes. |

![Winter leaderboard displaying ranked results for a synthetic general-knowledge quiz](docs/images/leaderboard.webp)

## System design

```mermaid
flowchart LR
    Browser["Browser<br/>Organizer, participant, guest, or viewer"]
    Web["Next.js App Router<br/>UI, server rendering, and API rewrites"]
    API["NestJS modular REST API<br/>Auth, workspace, roster, quiz, and results"]
    DB[("PostgreSQL<br/>Accounts, quiz snapshots, attempts, and standings")]

    Browser -->|"HTTPS and session cookies"| Web
    Web -->|"Same-origin /api proxy and server-side reads"| API
    API -->|"Prisma, SQL, and transactions"| DB
```

The backend is a **modular monolith**. Auth, roster, and competition modules run in one NestJS service and share a PostgreSQL database. The UI and API deploy as separate Vercel projects, with PostgreSQL on Neon. The browser calls the web origin, and Next.js forwards requests under `/api` to the backend.

| Layer | Stack and code |
| --- | --- |
| Web | Next.js 16, React 19, and TypeScript. The App Router renders public entry pages and the staff workspace. CSS handles themes, RTL layouts, and decorative motion. [Web application](apps/web) |
| API | NestJS 11 on Node.js 24, Zod request schemas, and generated OpenAPI. The API owns access checks, deadlines, scoring, and publication. [API modules](apps/api/src) |
| Data | PostgreSQL, Prisma 6, and versioned SQL migrations. Transactions, row locks, foreign keys, and a partial unique index enforce attempt invariants. [Schema](apps/api/prisma/schema.prisma) · [Migrations](apps/api/prisma/migrations) |
| Verification | PostgreSQL-backed API tests and Playwright browser tests cover workspace isolation, guest entry, attempts, standings, and seasonal presentation. [API tests](apps/api/test) · [Browser tests](tests) |

### Data model

```mermaid
erDiagram
    WORKSPACE ||--o{ WORKSPACE_MEMBER : grants
    STAFF_ACCOUNT ||--o{ WORKSPACE_MEMBER : holds
    WORKSPACE ||--o{ WORKSPACE_INVITE : issues
    WORKSPACE ||--o{ COHORT : contains
    COHORT ||--o{ PARTICIPANT : enrolls
    WORKSPACE ||--o{ QUIZ : owns
    QUIZ ||--o{ QUIZ_COHORT : targets
    COHORT ||--o{ QUIZ_COHORT : qualifies
    QUIZ ||--o{ ATTEMPT : receives
    PARTICIPANT ||--o{ ATTEMPT : makes
    ATTEMPT ||--o{ ATTEMPT_QUESTION : stores
    ATTEMPT_QUESTION ||--o| ATTEMPT_ANSWER : records
```

The schema calls workspaces `CompetitionGroup`, cohorts `Grade`, participants `Student`, and quizzes `Competition`. `GuestAccess` binds a guest participant to one quiz and browser. The diagram focuses on the records that determine access and attempt state.

### Attempt flow

```mermaid
sequenceDiagram
    actor Participant
    participant Web as Next.js quiz player
    participant API as NestJS attempt service
    participant DB as PostgreSQL
    Participant->>Web: Start quiz
    Web->>API: POST /api/competitions/{id}/start
    API->>DB: Lock rows, check eligibility, snapshot and shuffle questions
    DB-->>API: Saved attempt and deadline
    API-->>Web: Server time and current question
    Participant->>Web: Answer or continue
    Web->>API: POST /api/attempts/{id}/answers
    API->>DB: Verify deadline and revision, save answer
    API-->>Web: Current server state
    opt Refresh or reconnect
        Web->>API: GET /api/attempts/{id}/status
        API-->>Web: Saved answer, position, and deadline
    end
    Participant->>Web: Submit quiz
    Web->>API: POST /api/attempts/{id}/submit
    API->>DB: Finalize and score in one transaction
    API-->>Web: Final attempt state
```

### Engineering decisions

- **Retry-safe attempts.** Start returns the existing valid attempt when retried. A partial unique index permits one valid attempt per participant and quiz. Authorized replacement invalidates the prior attempt and preserves it for review. [Attempt service](apps/api/src/competition/attempt.service.ts)
- **Server-owned time and revision checks.** The API uses database time to calculate deadlines. Repeating an identical answer revision returns the saved state. Stale revisions are rejected. The API finalizes overdue attempts during status, submission, or reporting requests. [Attempt service](apps/api/src/competition/attempt.service.ts)
- **Deterministic scoring.** Attempts store question snapshots and shuffled item order. Ordering questions support exact or position-based partial credit. Answer-key corrections use a controlled regrade path. [Competition service](apps/api/src/competition/competition.service.ts)
- **Scoped access.** Cookie sessions, database-backed rate limits, Argon2id credential hashes, and exact-origin checks protect the sign-in and mutation flows. Membership and cohort scope are enforced server-side. [Auth service](apps/api/src/auth/auth.service.ts) · [Request configuration](apps/api/src/bootstrap.ts)
- **Controlled publication.** Public leaderboard responses expose display names and scores. A revision token ties leaderboard publication to the standings that staff reviewed. Workspace standings exclude guest attempts. [Leaderboard service](apps/api/src/competition/leaderboard.ts)

## API map

The live [Swagger UI](https://roundframe-quiz-api.vercel.app/api/docs) and [OpenAPI JSON](https://roundframe-quiz-api.vercel.app/api/docs-json) provide request schemas and status codes. Locally, open `http://127.0.0.1:3001/api/docs`. The tables cover all 70 documented operations. Paths in braces are route parameters.

Protected requests use an HTTP-only cookie session. Administrative requests can select a workspace with `x-competition-group`, subject to membership and role checks. The API accepts browser mutations from its configured `PUBLIC_ORIGIN`.

<details>
<summary><strong>Authentication and entry · 12 operations</strong></summary>

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/auth/grades` | List cohorts available through the entry link. |
| GET | `/api/auth/grades/{gradeId}/students` | List eligible display names in a cohort. |
| GET | `/api/auth/workspace-appearance` | Read the season for an eligible workspace entry. |
| GET | `/api/auth/competition-entry/{id}` | Resolve quiz entry mode, workspace, and appearance. |
| POST | `/api/auth/activate` | Redeem a roster activation code and set a PIN. |
| POST | `/api/auth/login` | Sign in to a roster account. |
| POST | `/api/auth/staff-setup` | Redeem a workspace invitation. |
| POST | `/api/auth/staff-login` | Sign in as an owner or organizer. |
| POST | `/api/auth/guest/{quizId}` | Join or resume a guest identity for one quiz. |
| POST | `/api/auth/guest-logout` | End the guest session. |
| GET | `/api/auth/me` | Read the current session identity. |
| POST | `/api/auth/logout` | End the current account session. |

</details>

<details>
<summary><strong>Workspaces, cohorts, and rosters · 19 operations</strong></summary>

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/admin/groups` | List workspaces available to staff. |
| PATCH | `/api/admin/appearance` | Save a workspace season. |
| GET | `/api/admin/members` | List workspace members and roles. |
| POST | `/api/admin/members/invite` | Issue an owner or organizer invitation. |
| PATCH, DELETE | `/api/admin/members/{id}` | Update or remove a workspace membership. |
| GET, POST | `/api/admin/grades` | List or create cohorts. |
| PATCH, DELETE | `/api/admin/grades/{id}` | Rename or delete a cohort as permitted. |
| POST | `/api/admin/grades/{id}/archive` | Archive a cohort. |
| POST | `/api/admin/grades/{id}/restore` | Restore an archived cohort. |
| GET, POST | `/api/admin/students` | List or create roster participants. |
| PATCH, DELETE | `/api/admin/students/{id}` | Update or remove a roster participant. |
| POST | `/api/admin/students/import` | Import rows parsed from a spreadsheet. |
| POST | `/api/admin/students/{id}/reset-pin` | Reset a participant’s PIN and issue an activation code. |
| POST | `/api/admin/grades/{gradeId}/activation-handout` | Generate one-time activation codes for selected participants. |

</details>

<details>
<summary><strong>Quiz administration and attempt review · 17 operations</strong></summary>

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/api/admin/competitions` | List or create quizzes. |
| GET, PATCH, DELETE | `/api/admin/competitions/{id}` | Read, update, or delete a quiz as permitted. |
| POST | `/api/admin/competitions/{id}/activate` | Activate a quiz for its entry window. |
| POST | `/api/admin/competitions/{id}/close` | Close a quiz. |
| POST | `/api/admin/competitions/{id}/reopen` | Reopen an eligible quiz with a new closing time. |
| POST | `/api/admin/competitions/{id}/archive` | Archive a quiz. |
| POST | `/api/admin/competitions/{id}/publish` | Publish quiz results to participants. |
| GET | `/api/admin/competitions/{id}/monitoring` | Inspect participation and attempt statuses. |
| GET | `/api/admin/competitions/{id}/results` | Read scoped results and ranks. |
| GET | `/api/admin/competitions/{id}/results/export` | Download results in CSV or XLSX format. |
| GET | `/api/admin/attempts/{id}` | Review attempt details and answers. |
| POST | `/api/admin/attempts/{id}/flag` | Flag an attempt for review. |
| POST | `/api/admin/attempts/{id}/authorize-replacement` | Invalidate a prior attempt and authorize a replacement. |
| PUT | `/api/admin/attempts/{id}/leaderboard-exclusion` | Exclude or restore a completed score in the standings. |

</details>

<details>
<summary><strong>Participant quiz player · 8 operations</strong></summary>

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/student/dashboard` | List available quizzes and published results. |
| GET | `/api/student/competitions` | Alias for the participant quiz list. |
| GET | `/api/student/competitions/{id}` | Read entry and status information for one quiz. |
| POST | `/api/competitions/{id}/start` | Start a valid attempt or return its saved state. |
| GET | `/api/student/attempts/{id}` | Read or resume an owned attempt. |
| GET | `/api/attempts/{id}/status` | Alias for the saved attempt state. |
| POST | `/api/attempts/{id}/answers` | Save an answer revision and optionally advance. |
| POST | `/api/attempts/{id}/submit` | Submit and score an owned attempt. |

</details>

<details>
<summary><strong>Leaderboards and operations · 14 operations</strong></summary>

| Method | Path | Purpose |
| --- | --- | --- |
| GET, PUT | `/api/admin/leaderboards/all` | Preview cumulative standings or set visibility. |
| GET, PUT | `/api/admin/competitions/{id}/leaderboard` | Preview or configure a quiz leaderboard. |
| POST | `/api/admin/competitions/{id}/leaderboard/publish` | Publish the reviewed leaderboard revision. |
| POST | `/api/admin/competitions/{id}/leaderboard/unpublish` | Withdraw a public quiz leaderboard. |
| GET | `/api/leaderboards/all/visibility` | Read legacy default-workspace visibility. |
| GET | `/api/leaderboards/all` | Read published default-workspace standings. |
| GET | `/api/leaderboards/all/{groupId}/visibility` | Read visibility for the requested workspace. |
| GET | `/api/leaderboards/all/{groupId}` | Read that workspace’s published standings. |
| GET | `/api/leaderboards/{id}/appearance` | Read appearance for a public quiz leaderboard. |
| GET | `/api/leaderboards/{id}` | Read a published quiz leaderboard. |
| GET | `/health` | Check API liveness. |
| GET | `/ready` | Check API and database readiness. |

</details>

## Run locally

Use **Node.js 24.12 or later**, npm, and Docker Compose.

1. Copy `.env.example` to `.env`. Choose a local PostgreSQL password and set the matching value in both `POSTGRES_PASSWORD` and `DATABASE_URL`. Set `WORKSPACE_NAME` and `OWNER_EMAIL` for the first workspace.
2. Install dependencies, start PostgreSQL, build, and provision the owner.

   ```sh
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

3. Load the same `.env` in each terminal and run one service per terminal.

   ```sh
   npm start --prefix apps/api
   npm start --prefix apps/web
   ```

4. Open [localhost:3000](http://localhost:3000). Follow the printed one-time staff setup link to choose an owner password. Keep the link private.

### Run tests

Load `.env` before running these commands. Use a dedicated test workspace and a fresh owner setup link for Playwright.

```sh
TEST_DATABASE_URL="$DATABASE_URL" npm test --prefix apps/api

npx playwright install chromium
export ROUND_FRAME_TEST_ORIGIN="$PUBLIC_ORIGIN"
export ROUND_FRAME_TEST_OWNER_EMAIL="$OWNER_EMAIL"
export ROUND_FRAME_TEST_SETUP_LINK='<fresh owner setup link>'
npm run test:browser
```

The integration suite creates a temporary PostgreSQL schema. The browser suite uses synthetic data to exercise owner onboarding, quiz creation, guest resume and submission, leaderboard publication, RTL layouts, and motion preferences.

### Deploy

Use separate web and API projects rooted at `apps/web` and `apps/api`. Set `API_URL` on the web project and `PUBLIC_ORIGIN` on the API project to their corresponding HTTPS origins. Store database connection strings as API secrets. Apply Prisma migrations against the direct PostgreSQL connection, then use the pooled connection for API traffic. Verify `/ready` before sharing the site.
