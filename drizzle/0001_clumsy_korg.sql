CREATE TYPE "public"."match_phase" AS ENUM('groups', 'knockouts');--> statement-breakpoint
DROP INDEX "user_teams_room_user_uq";--> statement-breakpoint
ALTER TABLE "user_teams" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "user_teams" ALTER COLUMN "chemistry_score" SET DEFAULT 110;--> statement-breakpoint
ALTER TABLE "player_editions" ADD COLUMN "raw_position" text;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "match_phase" "match_phase";--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "tournament_seed" text;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "draft_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "current_match_order" integer;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "playback_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "simulated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "awards" jsonb;--> statement-breakpoint
ALTER TABLE "user_teams" ADD COLUMN "display_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_teams" ADD COLUMN "is_bot" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_teams" ADD COLUMN "source_team_id" uuid;--> statement-breakpoint
ALTER TABLE "user_teams" ADD COLUMN "source_world_cup_id" uuid;--> statement-breakpoint
ALTER TABLE "user_teams" ADD COLUMN "retries_used" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_teams" ADD CONSTRAINT "user_teams_source_team_id_teams_id_fk" FOREIGN KEY ("source_team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_teams" ADD CONSTRAINT "user_teams_source_world_cup_id_world_cups_id_fk" FOREIGN KEY ("source_world_cup_id") REFERENCES "public"."world_cups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_teams_room_user_uq" ON "user_teams" USING btree ("room_id","user_id") WHERE "user_teams"."user_id" is not null;