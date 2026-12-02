-- CreateEnum
CREATE TYPE "StudentStatus" AS ENUM ('PENDING_ACTIVATION', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "StaffStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('SUPER_ADMIN', 'SERVANT');

-- CreateEnum
CREATE TYPE "Theme" AS ENUM ('light', 'dark');

-- CreateTable
CREATE TABLE "Grade" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Grade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Student" (
    "id" UUID NOT NULL,
    "gradeId" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "displayLabel" TEXT NOT NULL,
    "status" "StudentStatus" NOT NULL DEFAULT 'PENDING_ACTIVATION',
    "activationCodeHash" TEXT,
    "activationCodeUsedAt" TIMESTAMPTZ(3),
    "pinHash" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Student_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminUser" (
    "id" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL DEFAULT 'SERVANT',
    "status" "StaffStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServantGrade" (
    "servantId" UUID NOT NULL,
    "gradeId" UUID NOT NULL,

    CONSTRAINT "ServantGrade_pkey" PRIMARY KEY ("servantId","gradeId")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "studentId" UUID,
    "staffId" UUID,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthLimit" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AuthLimit_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "Appearance" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "theme" "Theme" NOT NULL DEFAULT 'light',

    CONSTRAINT "Appearance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "actorType" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "eventType" TEXT NOT NULL,
    "metadataJson" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Grade_name_key" ON "Grade"("name");

-- CreateIndex
CREATE INDEX "Student_gradeId_status_idx" ON "Student"("gradeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Student_gradeId_displayLabel_key" ON "Student"("gradeId", "displayLabel");

-- CreateIndex
CREATE UNIQUE INDEX "AdminUser_username_key" ON "AdminUser"("username");

-- CreateIndex
CREATE INDEX "ServantGrade_gradeId_idx" ON "ServantGrade"("gradeId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_studentId_revokedAt_idx" ON "Session"("studentId", "revokedAt");

-- CreateIndex
CREATE INDEX "Session_staffId_revokedAt_idx" ON "Session"("staffId", "revokedAt");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "AuthLimit_expiresAt_idx" ON "AuthLimit"("expiresAt");

-- CreateIndex
CREATE INDEX "AuditLog_eventType_createdAt_idx" ON "AuditLog"("eventType", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_gradeId_fkey" FOREIGN KEY ("gradeId") REFERENCES "Grade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServantGrade" ADD CONSTRAINT "ServantGrade_servantId_fkey" FOREIGN KEY ("servantId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServantGrade" ADD CONSTRAINT "ServantGrade_gradeId_fkey" FOREIGN KEY ("gradeId") REFERENCES "Grade"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "Session" ADD CONSTRAINT "Session_exactly_one_owner"
  CHECK (num_nonnulls("studentId", "staffId") = 1);
CREATE UNIQUE INDEX "Session_one_current_student"
  ON "Session" ("studentId") WHERE "studentId" IS NOT NULL AND "revokedAt" IS NULL;
CREATE UNIQUE INDEX "Session_one_current_staff"
  ON "Session" ("staffId") WHERE "staffId" IS NOT NULL AND "revokedAt" IS NULL;
ALTER TABLE "Student" ADD CONSTRAINT "Student_credentials_match_status"
  CHECK (
    ("status" <> 'ACTIVE' OR ("pinHash" IS NOT NULL AND "activationCodeUsedAt" IS NOT NULL))
    AND ("status" <> 'PENDING_ACTIVATION' OR ("pinHash" IS NULL AND "activationCodeUsedAt" IS NULL))
    AND ("status" = 'PENDING_ACTIVATION' OR "activationCodeHash" IS NULL)
  );
ALTER TABLE "Appearance" ADD CONSTRAINT "Appearance_singleton" CHECK ("id" = 1);

-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('MCQ', 'SORTING');

-- CreateEnum
CREATE TYPE "Difficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD');

-- CreateEnum
CREATE TYPE "SortingMode" AS ENUM ('PARTIAL', 'EXACT');

-- CreateEnum
CREATE TYPE "CompetitionStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'ACTIVE', 'CLOSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "TiePolicy" AS ENUM ('SCORE_THEN_TIME', 'SCORE_ONLY');

-- CreateEnum
CREATE TYPE "AttemptStatus" AS ENUM ('AWAITING_START', 'IN_PROGRESS', 'SUBMITTED', 'TIMED_OUT', 'INVALIDATED');

-- CreateTable
CREATE TABLE "Question" (
    "id" UUID NOT NULL,
    "gradeId" UUID NOT NULL,
    "type" "QuestionType" NOT NULL,
    "difficulty" "Difficulty" NOT NULL,
    "explanation" TEXT NOT NULL DEFAULT '',
    "imageUrl" TEXT,
    "tags" TEXT[],
    "text" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "items" JSONB NOT NULL,
    "correctOrder" UUID[],
    "sortingMode" "SortingMode" NOT NULL,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Question_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Competition" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "tiePolicy" "TiePolicy" NOT NULL DEFAULT 'SCORE_THEN_TIME',
    "instructions" TEXT NOT NULL,
    "opensAt" TIMESTAMPTZ(3) NOT NULL,
    "closesAt" TIMESTAMPTZ(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "status" "CompetitionStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Competition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetitionGrade" (
    "id" UUID NOT NULL,
    "competitionId" UUID NOT NULL,
    "gradeId" UUID NOT NULL,
    "blueprint" JSONB NOT NULL,

    CONSTRAINT "CompetitionGrade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetitionQuestion" (
    "competitionGradeId" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "snapshot" JSONB,

    CONSTRAINT "CompetitionQuestion_pkey" PRIMARY KEY ("competitionGradeId","questionId")
);

-- CreateTable
CREATE TABLE "Attempt" (
    "id" UUID NOT NULL,
    "competitionId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "gradeId" UUID NOT NULL,
    "replacesAttemptId" UUID,
    "status" "AttemptStatus" NOT NULL,
    "startedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "finishedAt" TIMESTAMPTZ(3),
    "submittedAt" TIMESTAMPTZ(3),
    "position" INTEGER NOT NULL DEFAULT 0,
    "percentage" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "score" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "maxScore" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "incorrectCount" INTEGER NOT NULL DEFAULT 0,
    "unansweredCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Attempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttemptQuestion" (
    "id" UUID NOT NULL,
    "attemptId" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "itemOrder" UUID[],

    CONSTRAINT "AttemptQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttemptAnswer" (
    "attemptQuestionId" UUID NOT NULL,
    "itemIds" UUID[],
    "revision" INTEGER NOT NULL,
    "savedAt" TIMESTAMPTZ(3) NOT NULL,
    "lockedAt" TIMESTAMPTZ(3),
    "earnedPoints" DECIMAL(12,2),

    CONSTRAINT "AttemptAnswer_pkey" PRIMARY KEY ("attemptQuestionId")
);

-- CreateIndex
CREATE INDEX "Question_gradeId_archived_type_difficulty_idx" ON "Question"("gradeId", "archived", "type", "difficulty");

-- CreateIndex
CREATE INDEX "Competition_status_closesAt_idx" ON "Competition"("status", "closesAt");

-- CreateIndex
CREATE INDEX "CompetitionGrade_gradeId_idx" ON "CompetitionGrade"("gradeId");

-- CreateIndex
CREATE UNIQUE INDEX "CompetitionGrade_competitionId_gradeId_key" ON "CompetitionGrade"("competitionId", "gradeId");

-- CreateIndex
CREATE UNIQUE INDEX "CompetitionQuestion_competitionGradeId_position_key" ON "CompetitionQuestion"("competitionGradeId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "Attempt_replacesAttemptId_key" ON "Attempt"("replacesAttemptId");

-- CreateIndex
CREATE INDEX "Attempt_competitionId_gradeId_status_expiresAt_idx" ON "Attempt"("competitionId", "gradeId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "Attempt_studentId_status_expiresAt_idx" ON "Attempt"("studentId", "status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AttemptQuestion_attemptId_position_key" ON "AttemptQuestion"("attemptId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "AttemptQuestion_attemptId_questionId_key" ON "AttemptQuestion"("attemptId", "questionId");

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_gradeId_fkey" FOREIGN KEY ("gradeId") REFERENCES "Grade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionGrade" ADD CONSTRAINT "CompetitionGrade_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "Competition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionGrade" ADD CONSTRAINT "CompetitionGrade_gradeId_fkey" FOREIGN KEY ("gradeId") REFERENCES "Grade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionQuestion" ADD CONSTRAINT "CompetitionQuestion_competitionGradeId_fkey" FOREIGN KEY ("competitionGradeId") REFERENCES "CompetitionGrade"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompetitionQuestion" ADD CONSTRAINT "CompetitionQuestion_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "Competition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_gradeId_fkey" FOREIGN KEY ("gradeId") REFERENCES "Grade"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_replacesAttemptId_fkey" FOREIGN KEY ("replacesAttemptId") REFERENCES "Attempt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttemptQuestion" ADD CONSTRAINT "AttemptQuestion_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "Attempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttemptQuestion" ADD CONSTRAINT "AttemptQuestion_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttemptAnswer" ADD CONSTRAINT "AttemptAnswer_attemptQuestionId_fkey" FOREIGN KEY ("attemptQuestionId") REFERENCES "AttemptQuestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "Attempt_one_valid_per_student_competition"
  ON "Attempt" ("competitionId", "studentId") WHERE status <> 'INVALIDATED';
ALTER TABLE "Competition" ADD CONSTRAINT "Competition_valid_window"
  CHECK ("opensAt" < "closesAt" AND "durationMinutes" > 0);
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_valid_lifecycle"
  CHECK (
    (status <> 'AWAITING_START' OR ("replacesAttemptId" IS NOT NULL AND "startedAt" IS NULL AND "expiresAt" IS NULL))
    AND (status NOT IN ('IN_PROGRESS', 'SUBMITTED', 'TIMED_OUT') OR ("startedAt" IS NOT NULL AND "expiresAt" IS NOT NULL AND "expiresAt" >= "startedAt"))
    AND (status NOT IN ('SUBMITTED', 'TIMED_OUT') OR "finishedAt" IS NOT NULL)
    AND (status <> 'SUBMITTED' OR "submittedAt" IS NOT NULL)
    AND (status <> 'TIMED_OUT' OR "finishedAt" = "expiresAt")
    AND "position" >= 0
  );
ALTER TABLE "Question" ADD CONSTRAINT "Question_positive_points" CHECK ("points" > 0);
ALTER TABLE "AttemptAnswer" ADD CONSTRAINT "AttemptAnswer_positive_revision" CHECK ("revision" > 0);

ALTER TABLE "Competition"
  ADD COLUMN "sharedQuestions" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "leaderboardTiePolicy" "TiePolicy",
  ADD COLUMN "leaderboardAliasKey" UUID NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN "leaderboardScopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "publicLeaderboard" JSONB;

ALTER TABLE "Question" ALTER COLUMN "gradeId" DROP NOT NULL;
ALTER TABLE "Question" ADD COLUMN "competitionId" UUID;
ALTER TABLE "Question" ADD CONSTRAINT "Question_competitionId_fkey"
  FOREIGN KEY ("competitionId") REFERENCES "Competition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Question" ADD CONSTRAINT "Question_exactly_one_owner"
  CHECK (num_nonnulls("gradeId", "competitionId") = 1);
CREATE INDEX "Question_competitionId_idx" ON "Question"("competitionId");

CREATE TABLE "OverallLeaderboard" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "published" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "OverallLeaderboard_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "AdminUser"
  ALTER COLUMN "passwordHash" DROP NOT NULL,
  ADD COLUMN "setupCodeHash" TEXT,
  ADD COLUMN "setupCodeExpiresAt" TIMESTAMPTZ(3);

BEGIN;
CREATE TABLE "CompetitionGroup" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    CONSTRAINT "CompetitionGroup_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CompetitionGroup_name_key" ON "CompetitionGroup"("name");
INSERT INTO "CompetitionGroup" ("id", "name") VALUES ('00000000-0000-4000-8000-000000000001', 'System workspace');

ALTER TABLE "Grade" ADD COLUMN "groupId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "AdminUser" ADD COLUMN "groupId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Competition" ADD COLUMN "groupId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001',
    ADD COLUMN "timerEnabled" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN "hasStarted" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Competition" c SET "hasStarted" = true WHERE EXISTS (
    SELECT 1 FROM "Attempt" a WHERE a."competitionId" = c.id AND a."startedAt" IS NOT NULL
);
ALTER TABLE "OverallLeaderboard" ADD COLUMN "groupId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Attempt" ADD COLUMN "timerEnabled" BOOLEAN NOT NULL DEFAULT true;

DROP INDEX "Grade_name_key";
CREATE UNIQUE INDEX "Grade_groupId_name_key" ON "Grade"("groupId", "name");
INSERT INTO "OverallLeaderboard" ("id", "published") VALUES (1, false) ON CONFLICT ("id") DO NOTHING;
CREATE UNIQUE INDEX "OverallLeaderboard_groupId_key" ON "OverallLeaderboard"("groupId");
CREATE INDEX "Competition_groupId_status_closesAt_idx" ON "Competition"("groupId", "status", "closesAt");
CREATE SEQUENCE "OverallLeaderboard_id_seq";
ALTER SEQUENCE "OverallLeaderboard_id_seq" OWNED BY "OverallLeaderboard"."id";
ALTER TABLE "OverallLeaderboard" ALTER COLUMN "id" SET DEFAULT nextval('"OverallLeaderboard_id_seq"');
SELECT setval('"OverallLeaderboard_id_seq"', GREATEST(COALESCE(MAX("id"), 0) + 1, 2), false) FROM "OverallLeaderboard";

ALTER TABLE "Grade" ADD CONSTRAINT "Grade_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "CompetitionGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AdminUser" ADD CONSTRAINT "AdminUser_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "CompetitionGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Competition" ADD CONSTRAINT "Competition_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "CompetitionGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OverallLeaderboard" ADD CONSTRAINT "OverallLeaderboard_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "CompetitionGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;

ALTER TABLE "Competition" ADD COLUMN "reopenedAt" TIMESTAMPTZ(3);
ALTER TABLE "Attempt" ADD COLUMN "leaderboardExcluded" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "CompetitionGroup" ADD COLUMN "archivedAt" TIMESTAMPTZ(3);
ALTER TABLE "Grade" ADD COLUMN "archivedAt" TIMESTAMPTZ(3);

ALTER TABLE "CompetitionGroup" ADD COLUMN "rosterKey" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX "CompetitionGroup_rosterKey_key" ON "CompetitionGroup" ("rosterKey");
ALTER TABLE "Grade" ADD COLUMN "guestOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Competition" ADD COLUMN "guestEntry" BOOLEAN NOT NULL DEFAULT false;
DROP TABLE "Appearance";
DROP TYPE "Theme";
CREATE TABLE "WorkspaceMember" (
    "groupId" UUID NOT NULL REFERENCES "CompetitionGroup"(id) ON DELETE CASCADE ON UPDATE CASCADE,
    "staffId" UUID NOT NULL REFERENCES "AdminUser"(id) ON DELETE CASCADE ON UPDATE CASCADE,
    role "StaffRole" NOT NULL,
    PRIMARY KEY ("groupId", "staffId")
);
CREATE INDEX "WorkspaceMember_staffId_idx" ON "WorkspaceMember" ("staffId");
CREATE TABLE "WorkspaceInvite" (
    "tokenHash" TEXT PRIMARY KEY,
    "groupId" UUID NOT NULL REFERENCES "CompetitionGroup"(id) ON DELETE CASCADE ON UPDATE CASCADE,
    email TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    role "StaffRole" NOT NULL,
    "gradeIds" UUID[] NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "WorkspaceInvite_groupId_email_idx" ON "WorkspaceInvite" ("groupId", email);
CREATE TABLE "GuestAccess" (
    "competitionId" UUID NOT NULL REFERENCES "Competition"(id) ON DELETE CASCADE ON UPDATE CASCADE,
    "browserHash" TEXT NOT NULL,
    "studentId" UUID NOT NULL UNIQUE REFERENCES "Student"(id) ON DELETE CASCADE ON UPDATE CASCADE,
    PRIMARY KEY ("competitionId", "browserHash")
);
