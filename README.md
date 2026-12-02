# Roundframe

Roundframe lets teams, schools, clubs, and event organizers run scored quizzes and publish standings. Each workspace has its own organizers, cohorts, rosters, quizzes, and leaderboard settings. The interface supports English and Arabic, with light and dark appearance.

## Run locally

Requirements are Node.js 24.12 or later, npm, and Docker with Compose.

```sh
cp .env.example .env
# Set POSTGRES_PASSWORD and the matching DATABASE_URL password in .env.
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

Start the web and API processes in separate terminals that have loaded the same environment.

```sh
npm start --prefix apps/api
npm start --prefix apps/web
```

Open the owner setup link printed by the provisioning command. Run the command with another workspace name and owner email to provision a second workspace. An existing organizer who accepts a new invitation signs in with their current password and can switch between their workspaces.

## Run a quiz

- For roster entry, create cohorts, import or add participants, and send the workspace entry link and individual activation codes. Participants sign in with a six-digit PIN after activation.
- For guest entry, an owner creates a guest-link quiz and copies its direct link. A guest chooses a display name and resumes with the same browser. Guest results contribute only to that quiz's standings.
- Add questions to the quiz, choose the schedule and timer, and activate it. Organizers can review attempts and publish a live quiz leaderboard or workspace-wide standings. Published links show display names. Private results and roster data remain available to authorized workspace staff.

## Verification

```sh
TEST_DATABASE_URL="$DATABASE_URL" npm test --prefix apps/api
npx playwright install chromium
npm run test:browser
```

The API suite migrates and removes its own test schema. Run browser checks against a local synthetic-data server and a fixture provisioned with the same commands above. Set `ROUND_FRAME_TEST_ORIGIN`, `ROUND_FRAME_TEST_OWNER_EMAIL`, and `ROUND_FRAME_TEST_SETUP_LINK` to the local URL and a fresh, unclaimed owner invitation.

## Hosted pilot

Create independent web/API deployments and a new PostgreSQL project for Roundframe. Configure `PUBLIC_ORIGIN` on the API and `API_URL` on the web app, run the initial migration, then provision the pilot owner. Keep production credentials in hosting environment variables and share setup links privately. Choose a hosting plan that permits commercial use.
