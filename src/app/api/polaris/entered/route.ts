import { and, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import { timeEntries } from "@/db/schema";
import { preflight, reply } from "@/lib/polaris-api";
import { userForPolarisKey } from "@/lib/polaris-key";

export const runtime = "nodejs";

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** More than a week could ever hold; a guard, not a quota. */
const MOST = 2000;

export function OPTIONS(request: Request) {
    return preflight(request);
}

/**
 * Ticks off the entries a fill saved, the same as ticking them by hand on
 * the timesheet screen. Sent only for the cells Replicon accepted, so a fill
 * that stops halfway leaves Meridian saying exactly what got in.
 */
export async function POST(request: Request) {
    const userId = await userForPolarisKey(request.headers.get("authorization"));

    if (!userId) {
        return reply(
            request,
            {
                error: "This button's key doesn't work any more. Make a new button in Meridian's settings.",
            },
            401,
        );
    }

    let marks: unknown;

    try {
        marks = ((await request.json()) as { marks?: unknown }).marks;
    } catch {
        return reply(request, { error: "That wasn't JSON." }, 400);
    }

    if (!Array.isArray(marks) || marks.length > MOST) {
        return reply(request, { error: "Expected a list of entries." }, 400);
    }

    const billable = new Set<string>();
    const nonBillable = new Set<string>();

    for (const mark of marks) {
        const id = (mark as { id?: unknown })?.id;
        const portion = (mark as { portion?: unknown })?.portion;

        if (typeof id !== "string" || !UUID.test(id)) {
            return reply(request, { error: "That isn't an entry." }, 400);
        }

        if (portion === "billable") {
            billable.add(id);
        } else if (portion === "nonBillable") {
            nonBillable.add(id);
        } else {
            return reply(request, { error: "That isn't a portion." }, 400);
        }
    }

    const at = new Date();
    let marked = 0;

    for (const [ids, column] of [
        [billable, "timesheetEnteredAt"],
        [nonBillable, "nonBillableEnteredAt"],
    ] as const) {
        if (ids.size === 0) {
            continue;
        }

        const rows = await db
            .update(timeEntries)
            .set({ [column]: at })
            .where(
                and(
                    eq(timeEntries.userId, userId),
                    inArray(timeEntries.id, [...ids]),
                ),
            )
            .returning({ id: timeEntries.id });

        marked += rows.length;
    }

    return reply(request, { marked });
}
