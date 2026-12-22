import { after } from "next/server";

import { rememberPolarisTasks } from "@/db/queries/polaris-tasks";
import { findEntriesBetween } from "@/db/queries/time-entries";
import { buildPolarisGrid } from "@/lib/polaris";
import { preflight, reply, toTimesheetEntry } from "@/lib/polaris-api";
import {
    parseRepliconCells,
    parseUser,
    planPolarisFill,
    weekDays,
    zonedDayOf,
} from "@/lib/polaris-fill";
import { userForPolarisKey } from "@/lib/polaris-key";
import { parseRepliconTasks } from "@/lib/replicon-tasks";

export const runtime = "nodejs";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Every timezone's day starts within fourteen hours of UTC's. */
const MARGIN_MS = 15 * 60 * 60 * 1000;

export function OPTIONS(request: Request) {
    return preflight(request);
}

/**
 * Plans a fill: what Meridian has for the week, set against what Replicon
 * holds, as a list of cells to write. Nothing is written here; the page that
 * asked shows the plan and sends the saves itself, once they are confirmed.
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

    let body: Record<string, unknown>;

    try {
        body = (await request.json()) as Record<string, unknown>;
    } catch {
        return reply(request, { error: "That wasn't JSON." }, 400);
    }

    const user = typeof body.user === "string" ? body.user : "";
    const weekStart = typeof body.weekStart === "string" ? body.weekStart : "";
    const timeZone = typeof body.timeZone === "string" ? body.timeZone : "";
    const ticketFieldId =
        typeof body.ticketFieldId === "string" ? body.ticketFieldId : null;

    if (!parseUser(user)) {
        return reply(request, { error: "That isn't a Replicon user." }, 400);
    }

    if (!DAY.test(weekStart) || Number.isNaN(Date.parse(weekStart))) {
        return reply(request, { error: "The week has to be a date." }, 400);
    }

    let dayOf: (date: Date) => string;

    try {
        dayOf = zonedDayOf(timeZone);
    } catch {
        return reply(request, { error: "That isn't a timezone." }, 400);
    }

    const days = weekDays(weekStart);
    const inWeek = new Set(days);
    const start = Date.parse(`${days[0]}T00:00:00Z`);

    const rows = await findEntriesBetween(
        userId,
        new Date(start - MARGIN_MS),
        new Date(start + 7 * 24 * 60 * 60 * 1000 + MARGIN_MS),
    );

    const entries = rows
        // A running timer isn't finished time yet.
        .filter((row) => row.endedAt !== null)
        .map(toTimesheetEntry)
        .filter((entry) => inWeek.has(dayOf(new Date(entry.startedAt))));

    const tasks = parseRepliconTasks(body.tasks);

    // What the week showed of Replicon's tasks becomes the list a project's
    // buckets are picked from. That is bookkeeping, so the plan doesn't wait
    // for it, and a failure to keep it costs the list an update and nothing
    // else.
    after(async () => {
        try {
            await rememberPolarisTasks(userId, tasks);
        } catch (error) {
            console.error("Could not keep the Polaris tasks", error);
        }
    });

    const plan = planPolarisFill({
        grid: buildPolarisGrid(entries, dayOf),
        week: parseRepliconCells(body.groups),
        tasks,
        user,
        days,
        ticketFieldId,
    });

    return reply(request, plan);
}
