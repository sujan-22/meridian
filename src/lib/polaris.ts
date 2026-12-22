/**
 * Turning a tracked week into the grid Polaris expects.
 *
 * Polaris keys a row by (project, task, billing, ticket) and puts hours in a
 * cell per day. That is very nearly the shape the timesheet already groups
 * into, with one difference that matters: the task is not a property of the
 * project alone. The same project books work to one task and its ceremonies
 * to another, so a scrum and the ticket it was about belong on different rows.
 *
 * Nothing here guesses. A project with no task mapped is reported as
 * unmappable rather than being filed somewhere plausible - a timesheet feeds
 * an invoice, and a confident wrong answer is worse than a blank.
 */

import {
    portionEntered,
    portionMinutes,
    type EntryPortion,
    type TimesheetEntry,
} from "./timesheet";

export type PolarisBilling = "Billable" | "Non Billable";

export interface PolarisCell {
    /** Local date, `YYYY-MM-DD`. */
    day: string;
    hours: number;
    entryIds: string[];
    /**
     * What goes in this cell's comment box: that day's descriptions, in the
     * order the work was done, a blank line between them - which is how the
     * timesheets typed in by hand read.
     */
    comment: string;
}

export interface PolarisRow {
    /** Stable across rebuilds, so a transfer can be resumed. */
    key: string;
    projectId: string;
    clientName: string;
    clientShortName: string | null;
    projectName: string;
    /** Meetings and work on one project book to different tasks. */
    kind: "work" | "meeting";
    task: string;
    /** Replicon's own id for the task, when it has been recorded. */
    taskId: string | null;
    billing: PolarisBilling;
    ticketNumber: string | null;
    cells: PolarisCell[];
    totalHours: number;
    /** What goes in the comment box, longest description first. */
    comment: string;
    /** Every part of this row is already ticked off in Meridian. */
    entered: boolean;
}

export interface PolarisUnmappable {
    projectId: string;
    projectName: string;
    clientName: string;
    /** Which task is missing: work entries, meetings, or both. */
    missing: "work" | "meeting";
    minutes: number;
}

export interface PolarisGrid {
    rows: PolarisRow[];
    unmappable: PolarisUnmappable[];
    totalHours: number;
}

/** Polaris takes hours to two decimals; everything here is quarter-aligned. */
function toHours(minutes: number): number {
    return Math.round((minutes / 60) * 100) / 100;
}

/** The day an instant falls on, as `YYYY-MM-DD`. */
export type DayOf = (date: Date) => string;

function dayKey(date: Date): string {
    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
    ].join("-");
}

function isMeeting(entry: TimesheetEntry): boolean {
    return entry.kind === "MEETING" || entry.kind === "meeting";
}

/**
 * The ceremonies a "Scrum Meetings" task is for. Meridian only knows an entry
 * is a meeting, so which meetings are scrums is read from what they were
 * called.
 */
const SCRUM =
    /\b(scrums?|stand-? ?ups?|daily|dailies|sprints?|retros?|retrospectives?|refinements?|grooming)\b/i;

export function isScrum(entry: Pick<TimesheetEntry, "description">): boolean {
    return SCRUM.test(entry.description);
}

export type PolarisBucket = "work" | "meeting" | "scrum";

/**
 * Which of a project's three tasks an entry books to.
 *
 * A scrum on a project with no scrum task is just a meeting: most projects
 * book every ceremony to one meetings task, and that is where these went
 * before there was a third.
 */
export function bucketFor(entry: TimesheetEntry): PolarisBucket {
    if (!isMeeting(entry)) {
        return "work";
    }

    return entry.project.polarisScrumTask?.trim() && isScrum(entry)
        ? "scrum"
        : "meeting";
}

/** The task an entry books to, which depends on what kind of entry it is. */
export function taskFor(entry: TimesheetEntry): string | null {
    const project = entry.project;

    switch (bucketFor(entry)) {
        case "scrum":
            return project.polarisScrumTask?.trim() || null;

        case "meeting":
            // Falling back to the work task would be a guess, and a wrong row
            // in Polaris is harder to notice than a missing one.
            return project.polarisMeetingTask?.trim() || null;

        default:
            return project.polarisTask?.trim() || null;
    }
}

/**
 * One Polaris bucket - a task label and, when it was picked from the list
 * Polaris has shown Meridian, Replicon's id for it.
 *
 * The id wins over the label when a fill places a row, so a label edited by
 * hand must not keep the id that belonged to the old one: that would go on
 * booking time to the task the label no longer names.
 */
export function nextPolarisBucket(
    label: string | null | undefined,
    id: string | null | undefined,
    current?: { label: string | null; id: string | null },
): { label: string | null; id: string | null } | undefined {
    if (label === undefined) {
        return undefined;
    }

    const nextLabel = label?.trim() || null;

    if (!nextLabel) {
        return { label: null, id: null };
    }

    if (id !== undefined) {
        const nextId = id?.trim() || null;

        return {
            label: nextLabel,
            id: nextId && /^\d+$/.test(nextId) ? nextId : null,
        };
    }

    return {
        label: nextLabel,
        id: current && current.label === nextLabel ? current.id : null,
    };
}

function taskIdFor(entry: TimesheetEntry): string | null {
    const project = entry.project;

    const id = {
        work: project.polarisTaskId,
        meeting: project.polarisMeetingTaskId,
        scrum: project.polarisScrumTaskId,
    }[bucketFor(entry)];

    return id?.trim() || null;
}

/**
 * One day's comment. Unlike the row's, these keep the order the work was done
 * in: a cell is read as an account of the day, not as a headline.
 */
function cellComment(
    parts: ReadonlyArray<{ at: number; description: string }>,
): string {
    const ordered = [...parts].sort((a, b) => a.at - b.at);
    const seen = new Set<string>();
    const lines: string[] = [];

    for (const part of ordered) {
        const text = part.description.trim();

        if (text && !seen.has(text)) {
            seen.add(text);
            lines.push(text);
        }
    }

    return lines.join("\n\n");
}

/**
 * The comment for a row.
 *
 * Longest first: when several sessions share a ticket the fullest description
 * is the one worth reading, and Polaris shows only the start of it.
 */
function buildComment(descriptions: readonly string[]): string {
    const unique = [
        ...new Set(descriptions.map((d) => d.trim()).filter(Boolean)),
    ];

    unique.sort((a, b) => b.length - a.length);

    return unique.join(" | ");
}

const PORTIONS: readonly EntryPortion[] = ["billable", "nonBillable"];

/**
 * `dayOf` says which day an entry belongs to. It defaults to the clock this
 * runs on, which is right in the browser; on a server it has to be the
 * person's own timezone, or an evening's work lands on the next day.
 */
export function buildPolarisGrid(
    entries: readonly TimesheetEntry[],
    dayOf: DayOf = dayKey,
): PolarisGrid {
    const rows = new Map<
        string,
        {
            row: Omit<
                PolarisRow,
                "cells" | "totalHours" | "comment" | "entered"
            >;
            cells: Map<
                string,
                Omit<PolarisCell, "comment"> & {
                    parts: Array<{ at: number; description: string }>;
                }
            >;
            descriptions: string[];
            entered: boolean[];
        }
    >();

    const unmappable = new Map<string, PolarisUnmappable>();

    for (const entry of entries) {
        const task = taskFor(entry);

        for (const portion of PORTIONS) {
            const minutes = portionMinutes(entry, portion);

            if (minutes <= 0) {
                continue;
            }

            if (!task) {
                const kind = isMeeting(entry) ? "meeting" : "work";
                const key = `${entry.project.id}:${kind}`;
                const existing = unmappable.get(key);

                unmappable.set(key, {
                    projectId: entry.project.id,
                    projectName: entry.project.name,
                    clientName: entry.project.client.name,
                    missing: kind,
                    minutes: (existing?.minutes ?? 0) + minutes,
                });

                continue;
            }

            const billing: PolarisBilling =
                portion === "billable" ? "Billable" : "Non Billable";

            // Exactly Polaris's own row identity.
            const ticket = entry.ticketNumber?.trim() || null;
            const key = [entry.project.id, task, billing, ticket ?? ""].join(
                "|",
            );

            let bucket = rows.get(key);

            if (!bucket) {
                bucket = {
                    row: {
                        key,
                        projectId: entry.project.id,
                        clientName: entry.project.client.name,
                        clientShortName:
                            entry.project.client.shortName?.trim() || null,
                        projectName: entry.project.name,
                        kind: isMeeting(entry) ? "meeting" : "work",
                        task,
                        taskId: taskIdFor(entry),
                        billing,
                        ticketNumber: ticket,
                    },
                    cells: new Map(),
                    descriptions: [],
                    entered: [],
                };

                rows.set(key, bucket);
            }

            const started = new Date(entry.startedAt);
            const day = dayOf(started);
            const cell = bucket.cells.get(day);
            const part = {
                at: started.getTime(),
                description: entry.description,
            };

            if (cell) {
                cell.hours = toHours(cell.hours * 60 + minutes);
                cell.entryIds.push(entry.id);
                cell.parts.push(part);
            } else {
                bucket.cells.set(day, {
                    day,
                    hours: toHours(minutes),
                    entryIds: [entry.id],
                    parts: [part],
                });
            }

            bucket.descriptions.push(entry.description);
            bucket.entered.push(portionEntered(entry, portion));
        }
    }

    const built: PolarisRow[] = [...rows.values()].map((bucket) => {
        const cells: PolarisCell[] = [...bucket.cells.values()]
            .sort((a, b) => a.day.localeCompare(b.day))
            .map(({ parts, ...cell }) => ({
                ...cell,
                comment: cellComment(parts),
            }));

        return {
            ...bucket.row,
            cells,
            totalHours:
                Math.round(cells.reduce((sum, c) => sum + c.hours, 0) * 100) /
                100,
            comment: buildComment(bucket.descriptions),
            entered: bucket.entered.every(Boolean),
        };
    });

    built.sort(
        (a, b) =>
            a.clientName.localeCompare(b.clientName) ||
            a.task.localeCompare(b.task) ||
            a.billing.localeCompare(b.billing) ||
            (a.ticketNumber ?? "").localeCompare(b.ticketNumber ?? ""),
    );

    return {
        rows: built,
        unmappable: [...unmappable.values()].sort(
            (a, b) => b.minutes - a.minutes,
        ),
        totalHours:
            Math.round(built.reduce((sum, r) => sum + r.totalHours, 0) * 100) /
            100,
    };
}
