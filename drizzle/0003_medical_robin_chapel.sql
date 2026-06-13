CREATE TYPE "public"."bracket_round" AS ENUM('R16', 'QF', 'SF', 'final');--> statement-breakpoint
CREATE TYPE "public"."group_label" AS ENUM('A', 'B', 'C', 'D', 'E', 'F', 'G', 'H');--> statement-breakpoint
CREATE TYPE "public"."match_round" AS ENUM('group', 'R16', 'QF', 'SF', 'final');--> statement-breakpoint
CREATE TABLE "bracket_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"round" "bracket_round" NOT NULL,
	"slot_index" integer NOT NULL,
	"team_a_id" uuid,
	"team_b_id" uuid,
	"next_slot_id" uuid,
	"next_slot_side" text,
	"match_id" uuid,
	"winner_team_id" uuid
);
--> statement-breakpoint
CREATE TABLE "group_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"user_team_id" uuid NOT NULL,
	"seed_pos" integer NOT NULL,
	"played" integer DEFAULT 0 NOT NULL,
	"won" integer DEFAULT 0 NOT NULL,
	"drawn" integer DEFAULT 0 NOT NULL,
	"lost" integer DEFAULT 0 NOT NULL,
	"goals_for" integer DEFAULT 0 NOT NULL,
	"goals_against" integer DEFAULT 0 NOT NULL,
	"points" integer DEFAULT 0 NOT NULL,
	"rank" integer
);
--> statement-breakpoint
CREATE TABLE "tournament_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"label" "group_label" NOT NULL
);
--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "stats" jsonb;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "round" "match_round" DEFAULT 'group' NOT NULL;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "bracket_slot_id" uuid;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "match_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bracket_slots" ADD CONSTRAINT "bracket_slots_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bracket_slots" ADD CONSTRAINT "bracket_slots_team_a_id_user_teams_id_fk" FOREIGN KEY ("team_a_id") REFERENCES "public"."user_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bracket_slots" ADD CONSTRAINT "bracket_slots_team_b_id_user_teams_id_fk" FOREIGN KEY ("team_b_id") REFERENCES "public"."user_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bracket_slots" ADD CONSTRAINT "bracket_slots_winner_team_id_user_teams_id_fk" FOREIGN KEY ("winner_team_id") REFERENCES "public"."user_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_slots" ADD CONSTRAINT "group_slots_group_id_tournament_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."tournament_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_slots" ADD CONSTRAINT "group_slots_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_slots" ADD CONSTRAINT "group_slots_user_team_id_user_teams_id_fk" FOREIGN KEY ("user_team_id") REFERENCES "public"."user_teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_groups" ADD CONSTRAINT "tournament_groups_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bracket_slots_room_round_idx_uq" ON "bracket_slots" USING btree ("room_id","round","slot_index");--> statement-breakpoint
CREATE UNIQUE INDEX "group_slots_group_team_uq" ON "group_slots" USING btree ("group_id","user_team_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tournament_groups_room_label_uq" ON "tournament_groups" USING btree ("room_id","label");--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_group_id_tournament_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."tournament_groups"("id") ON DELETE cascade ON UPDATE no action;