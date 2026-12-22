CREATE TABLE "polaris_tasks" (
	"user_id" text NOT NULL,
	"task_id" text NOT NULL,
	"label" text NOT NULL,
	"project_name" text,
	"client_name" text,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "polaris_tasks_user_id_task_id_pk" PRIMARY KEY("user_id","task_id")
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "polaris_scrum_task" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "polaris_scrum_task_id" text;--> statement-breakpoint
ALTER TABLE "polaris_tasks" ADD CONSTRAINT "polaris_tasks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;