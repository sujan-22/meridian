/**
 * Filling a Polaris week from Meridian, decided before anything is sent.
 *
 * The browser hands over what Replicon already holds for the week - every
 * cell, including the empty ones a copied week leaves behind - and the tasks
 * those cells book to. This works out, cell by cell, what to write: which
 * existing cell each of Meridian's lands in, which need a cell or a row of
 * their own, which are already right, and which cannot be placed without
 * guessing.
 *
 * Pure: no network and no database, so every rule here is checked against
 * cells shaped like the ones Replicon really returns. Anything that would
 * surprise someone reading their timesheet - time replaced, a row added - is
 * in the plan for them to see before it happens.
 */

import type { PolarisGrid, PolarisRow } from "./polaris";
import { revisionGroupBody, type RepliconConfig } from "./replicon";
import { norm, sameClient, type RepliconTask } from "./replicon-tasks";
import type { EntryPortion } from "./timesheet";

/* ------------------------------------------------------------------ */
/* Reading what Replicon holds                                          */
/* ------------------------------------------------------------------ */

/** One cell of the week as Replicon holds it. */
export interface RepliconCell {
    /** The cell's full URN, which a save to the same cell reuses. */
    uri: string;
    /** `YYYY-MM-DD`. */
    day: string;
    /**
     * Null on a placeholder: the empty cell copying last week leaves on each
     * day that week had time, waiting to be typed into.
     */
    minutes: number | null;
    /** False when the time is kept some other way than as a duration. */
    plain: boolean;
    taskId: string | null;
    billable: boolean;
    billingRateUri: string | null;
    rowNumber: number | null;
    ticket: string | null;
    comment: string;
    /** "open" until the timesheet is submitted. */
    status: string | null;
    statusLabel: string | null;
}

export interface RepliconWeek {
    cells: RepliconCell[];
    /** The extension field tickets are written to, as the week shows it. */
    ticketFieldId: string | null;
}

function record(value: unknown): Record<string, unknown> | null {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function text(value: unknown): string | null {
    return typeof value === "string" && value.trim() ? value.trim() : null;
}

function int(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value)
        ? Math.round(value)
        : null;
}

function tail(uri: string | null, marker: string): string | null {
    if (!uri) {
        return null;
    }

    const at = uri.lastIndexOf(marker);

    return at === -1 ? null : uri.slice(at + marker.length) || null;
}

function dayOf(value: unknown): string | null {
    const date = record(value);
    const year = int(date?.year);
    const month = int(date?.month);
    const day = int(date?.day);

    if (!year || !month || !day) {
        return null;
    }

    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function duration(value: unknown): { minutes: number | null; plain: boolean } {
    const interval = record(value);

    if (!interval) {
        return { minutes: null, plain: true };
    }

    const hours = record(interval.hours);

    if (hours) {
        const minutes =
            (int(hours.hours) ?? 0) * 60 +
            (int(hours.minutes) ?? 0) +
            Math.round((int(hours.seconds) ?? 0) / 60);

        return { minutes, plain: true };
    }

    // A start-and-end pair, or something newer. Meridian never writes over
    // time it cannot read back.
    return { minutes: 0, plain: false };
}

/**
 * Reads `GetTimeEntryRevisionGroupsForUserAndDateRange`.
 *
 * Defensive throughout: it is somebody else's undocumented response, and a
 * cell that cannot be read is dropped rather than half-understood.
 */
export function parseRepliconCells(payload: unknown): RepliconWeek {
    const items = record(payload)?.d ?? payload;
    const cells: RepliconCell[] = [];
    let ticketFieldId: string | null = null;

    if (!Array.isArray(items)) {
        return { cells, ticketFieldId };
    }

    for (const raw of items) {
        const group = record(raw);
        const uri = text(group?.uri);
        const day = dayOf(group?.entryDate);

        if (!group || !uri || !day) {
            continue;
        }

        const metadata = new Map<string, Record<string, unknown>>();

        for (const item of Array.isArray(group.customMetadata)
            ? group.customMetadata
            : []) {
            const key = text(record(item)?.keyUri);
            const value = record(record(item)?.value);

            if (key && value) {
                metadata.set(key.slice(key.lastIndexOf(":") + 1), value);
            }
        }

        let ticket: string | null = null;

        for (const item of Array.isArray(group.extensionFieldValues)
            ? group.extensionFieldValues
            : []) {
            const field = record(item);
            const definition = record(field?.definition);
            const isTicket =
                text(definition?.slug) === "ticket" ||
                /ticket/i.test(text(definition?.displayText) ?? "");

            if (!isTicket) {
                continue;
            }

            ticket = text(field?.textValue);
            ticketFieldId ??= tail(
                text(definition?.uri),
                "object-extension-tag-definition:",
            );
        }

        const status = record(group.approvalStatus);
        const time = duration(group.interval);

        cells.push({
            uri,
            day,
            ...time,
            taskId: tail(text(metadata.get("task")?.uri), ":task:"),
            billable: metadata.get("is-billable")?.bool === true,
            billingRateUri: text(metadata.get("billing-rate")?.uri),
            rowNumber: int(metadata.get("row-number")?.number),
            ticket,
            comment: text(metadata.get("comments")?.text) ?? "",
            status: tail(text(status?.uri), "time-entry-status:"),
            statusLabel: text(status?.displayText),
        });
    }

    return { cells, ticketFieldId };
}

/* ------------------------------------------------------------------ */
/* Which Replicon task a Meridian row books to                          */
/* ------------------------------------------------------------------ */

export type TaskResolution =
    | {
          status: "found";
          taskId: string;
          task: RepliconTask | null;
          via: "recorded" | "label" | "project";
      }
    | { status: "ambiguous"; candidates: RepliconTask[] }
    | { status: "missing"; elsewhere: RepliconTask[] };

/** "0220 scrum meetings" -> "scrum meetings". */
function withoutCode(label: string): string {
    return label.replace(/^[a-z]*\d[a-z0-9]*\s+/, "");
}

/**
 * Finds the task a row books to among the ones on this week's timesheet.
 *
 * Evidence in order of strength: a Replicon task id recorded against the
 * project; then the task's label, which must belong to the row's client -
 * "1500 - Ongoing Support" exists for half the clients there are; then, when
 * a client has several tasks of that name, the project. Anything less than
 * one answer is reported with its candidates, never settled by picking one.
 */
export function resolveTask(
    row: Pick<
        PolarisRow,
        "task" | "taskId" | "clientName" | "clientShortName" | "projectName"
    >,
    tasks: readonly RepliconTask[],
): TaskResolution {
    if (row.taskId) {
        return {
            status: "found",
            taskId: row.taskId,
            task: tasks.find((task) => task.id === row.taskId) ?? null,
            via: "recorded",
        };
    }

    const wanted = norm(row.task);
    // A label typed without its code matches on the words; one typed with a
    // code has to match the code too, or "0221" would pass for "0220".
    const hasCode = withoutCode(wanted) !== wanted;
    const named = tasks.filter((task) => {
        const label = norm(task.label);

        return hasCode
            ? label === wanted
            : label === wanted || withoutCode(label) === wanted;
    });

    // Replicon sometimes files a project under whoever pays for it - the
    // Wyoming work is Accenture's there - so a project named for the client
    // counts as the client's too.
    const clientWords = [row.clientShortName, row.clientName]
        .map((name) => norm(name ?? ""))
        .filter((name) => name.length >= 4);
    const namesClient = (task: RepliconTask) => {
        const project = ` ${norm(task.projectName ?? "")} `;

        return clientWords.some((name) => project.includes(` ${name} `));
    };

    const forClient = named.filter(
        (task) =>
            sameClient(task, row.clientName) ||
            (row.clientShortName !== null &&
                sameClient(task, row.clientShortName)) ||
            namesClient(task),
    );

    if (forClient.length === 1) {
        return {
            status: "found",
            taskId: forClient[0].id,
            task: forClient[0],
            via: "label",
        };
    }

    if (forClient.length === 0) {
        return { status: "missing", elsewhere: named };
    }

    const project = norm(row.projectName);
    const exact = forClient.filter(
        (task) => norm(task.projectName ?? "") === project,
    );
    const close = forClient.filter((task) => {
        const name = norm(task.projectName ?? "");

        return name !== "" && (name.includes(project) || project.includes(name));
    });

    const decided =
        exact.length === 1 ? exact[0] : close.length === 1 ? close[0] : null;

    return decided
        ? { status: "found", taskId: decided.id, task: decided, via: "project" }
        : { status: "ambiguous", candidates: forClient };
}

/* ------------------------------------------------------------------ */
/* The plan                                                             */
/* ------------------------------------------------------------------ */

/** A part of a Meridian entry that a cell accounts for. */
export interface FillMark {
    id: string;
    portion: EntryPortion;
}

export interface FillTask {
    id: string;
    label: string;
    projectName: string | null;
    clientName: string | null;
}

export interface FillAction {
    /**
     * fill: into an empty cell a copied week left; replace: over time already
     * there; add: a cell Polaris did not have.
     */
    kind: "fill" | "replace" | "add";
    /** The row itself is new to this timesheet. */
    newRow: boolean;
    day: string;
    minutes: number;
    comment: string;
    previous: { minutes: number; comment: string } | null;
    task: FillTask;
    billable: boolean;
    ticket: string | null;
    rowNumber: number;
    /** What to tick off in Meridian once this cell is saved. */
    marks: FillMark[];
    /** The `PutTimeEntryRevisionGroup` body, ready to send. */
    body: ReturnType<typeof revisionGroupBody>;
}

export interface FillCellSummary {
    day: string;
    minutes: number;
    task: FillTask;
    billable: boolean;
    ticket: string | null;
}

export interface FillProblem {
    /** Which of Meridian's rows this is about, in words. */
    label: string;
    reason: string;
    minutes: number;
    /** For an ambiguous task, the ones it could have been. */
    candidates: string[];
}

export interface FillPlan {
    days: string[];
    /** Set when nothing may be written at all, saying why. */
    blocked: string | null;
    actions: FillAction[];
    /** Cells Polaris already has exactly right. */
    unchanged: Array<FillCellSummary & { marks: FillMark[] }>;
    /** Time in Polaris that Meridian has nothing for, left as it is. */
    kept: FillCellSummary[];
    problems: FillProblem[];
    minutes: {
        /** Everything Meridian tracked in the week. */
        tracked: number;
        /** What Polaris will hold of it once the plan has run. */
        placed: number;
    };
}

export interface FillInput {
    grid: PolarisGrid;
    week: RepliconWeek;
    tasks: readonly RepliconTask[];
    /** `urn:replicon-tenant:<tenant>:user:<n>`. */
    user: string;
    /** The seven days of the timesheet, `YYYY-MM-DD`. */
    days: readonly string[];
    /** Used when the week shows no ticket field of its own. */
    ticketFieldId?: string | null;
    newId?: () => string;
}

const USER = /^urn:replicon-tenant:([^:]+):user:(\d+)$/;

export function parseUser(uri: string): { tenant: string; userId: string } | null {
    const match = USER.exec(uri.trim());

    return match ? { tenant: match[1], userId: match[2] } : null;
}

function sameText(a: string, b: string): boolean {
    const clean = (value: string) => value.replace(/\r\n?/g, "\n").trim();

    return clean(a) === clean(b);
}

function ticketKey(ticket: string | null): string {
    return (ticket ?? "").trim().toLowerCase();
}

function identity(taskId: string, billable: boolean, ticket: string | null) {
    return `${taskId}|${billable ? "b" : "n"}|${ticketKey(ticket)}`;
}

function describeRow(row: PolarisRow): string {
    return [
        row.clientShortName ?? row.clientName,
        row.task,
        row.ticketNumber ? `#${row.ticketNumber}` : null,
        row.kind === "meeting" ? "meetings" : null,
        row.billing === "Billable" ? "billable" : "non-billable",
    ]
        .filter(Boolean)
        .join(" · ");
}

function joinComments(comments: readonly string[]): string {
    const seen = new Set<string>();
    const kept: string[] = [];

    for (const comment of comments) {
        const value = comment.trim();

        if (value && !seen.has(value)) {
            seen.add(value);
            kept.push(value);
        }
    }

    return kept.join("\n\n");
}

/** The row number most of an identity's cells sit on. */
function usualRow(cells: readonly RepliconCell[]): number | null {
    const counts = new Map<number, number>();

    for (const cell of cells) {
        if (cell.rowNumber !== null) {
            counts.set(cell.rowNumber, (counts.get(cell.rowNumber) ?? 0) + 1);
        }
    }

    let best: number | null = null;

    for (const [row, count] of counts) {
        if (
            best === null ||
            count > counts.get(best)! ||
            (count === counts.get(best)! && row < best)
        ) {
            best = row;
        }
    }

    return best;
}

function groupId(uri: string): string {
    return uri.slice(uri.lastIndexOf(":") + 1);
}

interface Wanted {
    taskId: string;
    task: FillTask;
    billable: boolean;
    ticket: string | null;
    /** By day. */
    cells: Map<string, { minutes: number; comments: string[]; marks: FillMark[] }>;
    order: number;
}

export function planPolarisFill(input: FillInput): FillPlan {
    const user = parseUser(input.user);

    if (!user) {
        throw new Error("That is not a Replicon user.");
    }

    const days = [...input.days];
    const inWeek = new Set(days);
    const newId = input.newId ?? (() => crypto.randomUUID());
    const catalogue = new Map(input.tasks.map((task) => [task.id, task]));
    const cells = input.week.cells.filter((cell) => inWeek.has(cell.day));

    const plan: FillPlan = {
        days,
        blocked: null,
        actions: [],
        unchanged: [],
        kept: [],
        problems: [],
        minutes: { tracked: 0, placed: 0 },
    };

    const describeTask = (id: string): FillTask => {
        const task = catalogue.get(id);

        return {
            id,
            label: task?.label ?? `Task ${id}`,
            projectName: task?.projectName ?? null,
            clientName: task?.clientName ?? null,
        };
    };

    for (const missing of input.grid.unmappable) {
        plan.minutes.tracked += missing.minutes;
        plan.problems.push({
            label: `${missing.clientName} · ${missing.projectName}`,
            reason:
                missing.missing === "meeting"
                    ? "Its meetings have no Polaris task. Set \"Polaris task for meetings\" on the project in Meridian."
                    : "It has no Polaris task. Set \"Polaris task\" on the project in Meridian.",
            minutes: missing.minutes,
            candidates: [],
        });
    }

    // Meridian's rows, settled onto Replicon's identity for a row: the task,
    // whether it bills, and the ticket. Two of Meridian's rows can be one of
    // Replicon's - a meeting booked to the project's own work task, say - so
    // they are merged here rather than written over each other.
    const wanted = new Map<string, Wanted>();

    input.grid.rows.forEach((row, order) => {
        const cellsInWeek = row.cells.filter((cell) => inWeek.has(cell.day));
        const minutes = cellsInWeek.reduce(
            (sum, cell) => sum + Math.round(cell.hours * 60),
            0,
        );

        if (minutes === 0) {
            return;
        }

        plan.minutes.tracked += minutes;

        const found = resolveTask(row, input.tasks);

        if (found.status !== "found") {
            const label = (task: RepliconTask) =>
                [task.label, task.projectName].filter(Boolean).join(" · ");

            plan.problems.push({
                label: describeRow(row),
                reason:
                    found.status === "ambiguous"
                        ? "Several tasks on this timesheet could be this one."
                        : found.elsewhere.length > 0
                          ? "This task is on the timesheet, but only for another client. Add the row for this client in Polaris, or copy a week that has it."
                          : "This task isn't on the timesheet. Add the row in Polaris, or copy a week that has it.",
                minutes,
                candidates:
                    found.status === "ambiguous"
                        ? found.candidates.map(label)
                        : found.elsewhere.map(label),
            });

            return;
        }

        const billable = row.billing === "Billable";
        const key = identity(found.taskId, billable, row.ticketNumber);
        const portion: EntryPortion = billable ? "billable" : "nonBillable";

        let target = wanted.get(key);

        if (!target) {
            target = {
                taskId: found.taskId,
                task: found.task
                    ? describeTask(found.taskId)
                    : {
                          id: found.taskId,
                          label: row.task,
                          projectName: row.projectName,
                          clientName: row.clientName,
                      },
                billable,
                ticket: row.ticketNumber,
                cells: new Map(),
                order,
            };

            wanted.set(key, target);
        }

        for (const cell of cellsInWeek) {
            const slot = target.cells.get(cell.day) ?? {
                minutes: 0,
                comments: [],
                marks: [],
            };

            slot.minutes += Math.round(cell.hours * 60);
            slot.comments.push(cell.comment);
            slot.marks.push(...cell.entryIds.map((id) => ({ id, portion })));
            target.cells.set(cell.day, slot);
        }
    });

    const closed = cells.find((cell) => cell.status && cell.status !== "open");

    if (closed) {
        plan.blocked = `This timesheet is ${(
            closed.statusLabel ?? closed.status ?? "closed"
        ).toLowerCase()}. Meridian only fills a timesheet that hasn't been submitted.`;

        return plan;
    }

    const existing = new Map<string, RepliconCell[]>();

    for (const cell of cells) {
        if (!cell.taskId) {
            continue;
        }

        const key = identity(cell.taskId, cell.billable, cell.ticket);

        existing.set(key, [...(existing.get(key) ?? []), cell]);
    }

    const config: RepliconConfig = {
        tenant: user.tenant,
        userId: user.userId,
        ticketFieldId: input.week.ticketFieldId ?? input.ticketFieldId ?? "",
    };

    let nextRow =
        Math.max(0, ...cells.map((cell) => cell.rowNumber ?? 0)) + 1;

    const ordered = [...wanted.entries()].sort(
        ([, a], [, b]) => a.order - b.order,
    );

    for (const [key, target] of ordered) {
        const theirs = existing.get(key) ?? [];
        const newRow = theirs.length === 0;
        const rowNumber = usualRow(theirs) ?? nextRow++;

        // A billable cell is written with the rate its row already carries;
        // copied rows sometimes carry none, and are written back the same.
        const billingRateUri = !target.billable
            ? null
            : newRow
              ? undefined
              : (theirs.find((cell) => cell.billingRateUri)?.billingRateUri ??
                null);

        if (target.ticket && !config.ticketFieldId) {
            const minutes = [...target.cells.values()].reduce(
                (sum, slot) => sum + slot.minutes,
                0,
            );

            plan.problems.push({
                label: `${target.task.label} · #${target.ticket}`,
                reason: "Polaris hasn't shown Meridian where tickets go yet. Copy a week with a ticket on it and run this again.",
                minutes,
                candidates: [],
            });

            continue;
        }

        const summary = (day: string, minutes: number): FillCellSummary => ({
            day,
            minutes,
            task: target.task,
            billable: target.billable,
            ticket: target.ticket,
        });

        for (const day of [...target.cells.keys()].sort()) {
            const slot = target.cells.get(day)!;
            const comment = joinComments(slot.comments);
            const onDay = theirs.filter((cell) => cell.day === day);
            const filled = onDay.filter((cell) => cell.minutes !== null);
            const placeholder = onDay.find((cell) => cell.minutes === null);

            let kind: FillAction["kind"];
            let uri: string | null;
            let cellRow = rowNumber;
            let previous: FillAction["previous"] = null;

            if (filled.length > 1) {
                plan.problems.push({
                    label: `${target.task.label}${target.ticket ? ` · #${target.ticket}` : ""}`,
                    reason: `Polaris has ${filled.length} entries for this row on ${day}, so Meridian left them alone.`,
                    minutes: slot.minutes,
                    candidates: [],
                });

                continue;
            }

            if (filled.length === 1) {
                const cell = filled[0];

                if (!cell.plain) {
                    plan.problems.push({
                        label: `${target.task.label}${target.ticket ? ` · #${target.ticket}` : ""}`,
                        reason: `Polaris holds ${day} as a start and end time, which Meridian doesn't write over.`,
                        minutes: slot.minutes,
                        candidates: [],
                    });

                    continue;
                }

                if (cell.minutes === slot.minutes && sameText(cell.comment, comment)) {
                    plan.unchanged.push({
                        ...summary(day, slot.minutes),
                        marks: slot.marks,
                    });
                    plan.minutes.placed += slot.minutes;

                    continue;
                }

                kind = "replace";
                uri = cell.uri;
                cellRow = cell.rowNumber ?? rowNumber;
                previous = { minutes: cell.minutes ?? 0, comment: cell.comment };
            } else if (placeholder) {
                kind = "fill";
                uri = placeholder.uri;
                cellRow = placeholder.rowNumber ?? rowNumber;
            } else {
                kind = "add";
                uri = null;
            }

            const body = revisionGroupBody(
                config,
                {
                    groupId: uri ? groupId(uri) : newId(),
                    taskId: target.taskId,
                    rowNumber: cellRow,
                    day,
                    hours: slot.minutes / 60,
                    billable: target.billable,
                    comment,
                    ticketNumber: target.ticket,
                    billingRateUri,
                },
                plan.actions.length + 1,
            );

            plan.actions.push({
                kind,
                newRow,
                day,
                minutes: slot.minutes,
                comment,
                previous,
                task: target.task,
                billable: target.billable,
                ticket: target.ticket,
                rowNumber: cellRow,
                marks: slot.marks,
                body,
            });
            plan.minutes.placed += slot.minutes;
        }
    }

    // Time already in Polaris that none of Meridian's cells account for. It
    // stays; the plan only lists it, so nobody wonders where it came from.
    for (const cell of cells) {
        if (cell.minutes === null || !cell.taskId) {
            continue;
        }

        const target = wanted.get(identity(cell.taskId, cell.billable, cell.ticket));

        if (target?.cells.has(cell.day)) {
            continue;
        }

        plan.kept.push({
            day: cell.day,
            minutes: cell.minutes,
            task: describeTask(cell.taskId),
            billable: cell.billable,
            ticket: cell.ticket,
        });
    }

    plan.actions.sort((a, b) => a.rowNumber - b.rowNumber || a.day.localeCompare(b.day));
    plan.kept.sort((a, b) => a.day.localeCompare(b.day));

    return plan;
}

/** The seven days of the timesheet starting on `start`, `YYYY-MM-DD`. */
export function weekDays(start: string): string[] {
    const [year, month, day] = start.split("-").map(Number);

    return Array.from({ length: 7 }, (_, offset) =>
        new Date(Date.UTC(year, month - 1, day + offset))
            .toISOString()
            .slice(0, 10),
    );
}

/**
 * The day an instant falls on in a named timezone.
 *
 * The fill is planned on the server, whose clock says nothing about where the
 * work was done; the browser says which zone it is in, and an evening's work
 * stays on its evening.
 */
export function zonedDayOf(timeZone: string): (date: Date) => string {
    const format = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    });

    return (date) => {
        const parts = format.formatToParts(date);
        const part = (type: string) =>
            parts.find((item) => item.type === type)?.value ?? "";

        return `${part("year")}-${part("month")}-${part("day")}`;
    };
}
