import { pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

import { users } from "./auth";

/**
 * The Polaris tasks a person's timesheet has shown Meridian.
 *
 * Replicon has no catalogue Meridian can read on its own: it only learns a
 * task when the fill button reads a week that has a row on it. Keeping each
 * one it sees is what lets a project's buckets be picked from a list, with
 * Replicon's id attached, instead of typed out and matched by name later.
 */
export const polarisTasks = pgTable(
    "polaris_tasks",
    {
        userId: text("user_id")
            .notNull()
            .references(() => users.id, { onDelete: "cascade" }),

        /** The numeric tail of Replicon's task URN, "10891". */
        taskId: text("task_id").notNull(),

        /** "0220 - Scrum Meetings". */
        label: text("label").notNull(),

        /** "Gardner - Ongoing Support". */
        projectName: text("project_name"),

        /** "Gardner Inc." */
        clientName: text("client_name"),

        /** When a timesheet last showed it, so a stale one can be told apart. */
        seenAt: timestamp("seen_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
    },
    (table) => [primaryKey({ columns: [table.userId, table.taskId] })],
);
