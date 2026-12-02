CREATE TYPE "WorkspaceSeason" AS ENUM ('autumn', 'spring', 'summer', 'winter');
ALTER TABLE "CompetitionGroup" ADD COLUMN "season" "WorkspaceSeason" NOT NULL DEFAULT 'autumn';
