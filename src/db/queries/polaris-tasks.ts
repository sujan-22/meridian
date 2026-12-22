import { asc, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { polarisTasks } from "@/db/schema";
import type { RepliconTask } from "@/lib/replicon-tasks";

export type PolarisTaskRow = typeof polarisTasks.$inferSelect;

/** A timesheet carries a few dozen rows at most; this is a guard, not a limit. */
const MOST_PER_CALL = 500;

/**
 * Keeps the tasks a timesheet just showed, refreshing ones already known -
 * Replicon renames tasks and moves them between projects, and the newest
 * reading is the one to trust.
 */
export async function rememberPolarisTasks(
    userId: string,
    tasks: readonly RepliconTask[],
): Promise<void> {
    const unique = new Map<string, RepliconTask>();

    for (const task of tasks.slice(0, MOST_PER_CALL)) {
        // A label that fell back to the id says nothing a list could show.
        if (/^\d+$/.test(task.id) && task.label && task.label !== task.id) {
            unique.set(task.id, task);
        }
    }

    if (unique.size === 0) {
        return;
    }

    await db
        .insert(polarisTasks)
        .values(
            [...unique.values()].map((task) => ({
                userId,
                taskId: task.id,
                label: task.label,
                projectName: task.projectName,
                clientName: task.clientName,
            })),
        )
        .onConflictDoUpdate({
            target: [polarisTasks.userId, polarisTasks.taskId],
            set: {
                label: sql`excluded.label`,
                projectName: sql`excluded.project_name`,
                clientName: sql`excluded.client_name`,
                seenAt: sql`now()`,
            },
        });
}

export async function findPolarisTasks(
    userId: string,
): Promise<PolarisTaskRow[]> {
    return db
        .select()
        .from(polarisTasks)
        .where(eq(polarisTasks.userId, userId))
        .orderBy(
            asc(polarisTasks.clientName),
            asc(polarisTasks.projectName),
            asc(polarisTasks.label),
        );
}
