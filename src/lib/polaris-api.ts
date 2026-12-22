import type { TimeEntryWithProject } from "@/db/queries/time-entries";
import type { TimesheetEntry } from "@/lib/timesheet";

/**
 * What the two fill endpoints share.
 *
 * They are called from Replicon's page, so they answer cross-origin - but
 * only to Replicon's own hosts, and only with a key. No cookie is involved in
 * either direction: Replicon's page never sees Meridian's session, and
 * Meridian never sees Replicon's.
 */
const REPLICON = /^https:\/\/[a-z0-9-]+\.replicon\.com$/;

export function corsHeaders(origin: string | null): Record<string, string> {
    const headers: Record<string, string> = { Vary: "Origin" };

    if (origin && REPLICON.test(origin)) {
        headers["Access-Control-Allow-Origin"] = origin;
        headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
        headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
        headers["Access-Control-Max-Age"] = "600";
    }

    return headers;
}

export function preflight(request: Request): Response {
    return new Response(null, {
        status: 204,
        headers: corsHeaders(request.headers.get("origin")),
    });
}

export function reply(request: Request, body: unknown, status = 200): Response {
    return Response.json(body, {
        status,
        headers: {
            ...corsHeaders(request.headers.get("origin")),
            "Cache-Control": "no-store",
        },
    });
}

/** A stored entry in the shape the timesheet helpers read, as GraphQL gives it. */
export function toTimesheetEntry(row: TimeEntryWithProject): TimesheetEntry {
    const iso = (value: Date | null) => (value ? value.toISOString() : null);

    return {
        id: row.id,
        description: row.description,
        ticketNumber: row.ticketNumber,
        kind: row.kind === "meeting" ? "MEETING" : "WORK",
        billingType: row.billingType === "billable" ? "BILLABLE" : "NON_BILLABLE",
        startedAt: row.startedAt.toISOString(),
        endedAt: iso(row.endedAt),
        durationSeconds: row.durationSeconds,
        timesheetDurationMinutes: row.timesheetDurationMinutes,
        unbillablePercent: row.unbillablePercent,
        timesheetEnteredAt: iso(row.timesheetEnteredAt),
        nonBillableEnteredAt: iso(row.nonBillableEnteredAt),
        project: {
            id: row.project.id,
            name: row.project.name,
            color: row.project.color,
            polarisTask: row.project.polarisTask,
            polarisMeetingTask: row.project.polarisMeetingTask,
            polarisTaskId: row.project.polarisTaskId,
            polarisMeetingTaskId: row.project.polarisMeetingTaskId,
            polarisScrumTask: row.project.polarisScrumTask,
            polarisScrumTaskId: row.project.polarisScrumTaskId,
            client: {
                id: row.project.client.id,
                name: row.project.client.name,
                shortName: row.project.client.shortName,
            },
        },
    };
}
