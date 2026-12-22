/**
 * Planning a Polaris fill against what Replicon already holds.
 *
 *     pnpm check:polaris-fill
 *
 * Pure functions only - no database, no network. The Replicon payloads are
 * built to the shape the timesheet really returned (a copied week: empty
 * placeholder cells on the days last week had time), with the tenant, people
 * and ids replaced.
 */
import { buildPolarisGrid, type DayOf } from "../src/lib/polaris";
import {
    parseRepliconCells,
    planPolarisFill,
    resolveTask,
    weekDays,
    type FillInput,
} from "../src/lib/polaris-fill";
import { parseRepliconTasks } from "../src/lib/replicon-tasks";
import type { TimesheetEntry } from "../src/lib/timesheet";

let failed = 0;

function check(label: string, ok: boolean, detail = "") {
    if (!ok) failed += 1;
    console.log(
        `${ok ? "  ok  " : "FAIL  "}${label}${detail ? ` - ${detail}` : ""}`,
    );
}

const TENANT = "acme";
const USER = `urn:replicon-tenant:${TENANT}:user:7`;
const TICKET_FIELD = "0f0f0f0f-1111-4222-8333-444444444444";
const DAYS = weekDays("2026-12-19");

/* ---------------- Replicon-shaped fixtures ---------------- */

let uuid = 0;

function nextUuid(): string {
    uuid += 1;
    return `00000000-0000-4000-8000-${String(uuid).padStart(12, "0")}`;
}

function groupUri(id: string): string {
    return `urn:replicon-tenant:${TENANT}:time-entry-revision-group:${id}`;
}

/** One cell exactly as `GetTimeEntryRevisionGroupsForUserAndDateRange` has it. */
function group(cell: {
    day: string;
    task: string;
    row: number;
    billable: boolean;
    rate?: boolean;
    ticket?: string;
    minutes?: number;
    comment?: string;
    status?: "open" | "submitted";
    id?: string;
}) {
    const [year, month, day] = cell.day.split("-").map(Number);

    return {
        approvalStatus:
            cell.status === "submitted"
                ? {
                      displayText: "Waiting for Approval",
                      uri: "urn:replicon:time-entry-status:waiting",
                  }
                : {
                      displayText: "Not Submitted",
                      uri: "urn:replicon:time-entry-status:open",
                  },
        approvalStatus2: {
            displayText: "Non Approvable",
            uri: "urn:replicon:time-entry-status-2:non-approvable",
        },
        customMetadata: [
            ...(cell.rate
                ? [
                      {
                          keyUri: "urn:replicon:time-entry-metadata-key:billing-rate",
                          value: {
                              uri: "urn:replicon:project-specific-billing-rate",
                          },
                      },
                  ]
                : []),
            {
                keyUri: "urn:replicon:time-entry-metadata-key:is-billable",
                value: { bool: cell.billable },
            },
            {
                keyUri: "urn:replicon:time-entry-metadata-key:task",
                value: { uri: `urn:replicon-tenant:${TENANT}:task:${cell.task}` },
            },
            ...(cell.comment
                ? [
                      {
                          keyUri: "urn:replicon:time-entry-metadata-key:comments",
                          value: { text: cell.comment },
                      },
                  ]
                : []),
            {
                keyUri: "urn:replicon:widget-ui-metadata-key:row-number",
                // Replicon answers with a float.
                value: { number: cell.row + 0.0 },
            },
        ],
        entryDate: { day, month, year },
        extensionFieldValues: cell.ticket
            ? [
                  {
                      dataSensitivityClassUri: null,
                      definition: {
                          dataSensitivityClassUri:
                              "urn:replicon:data-sensitivity-class:unrestricted",
                          definitionTypeUri:
                              "urn:replicon:object-extension-definition-type:object-extension-type-text",
                          displayText: "Ticket #",
                          jsonValueType: null,
                          slug: "ticket",
                          uri: `urn:replicon-tenant:${TENANT}:object-extension-tag-definition:${TICKET_FIELD}`,
                      },
                      definitionTypeUri:
                          "urn:replicon:object-extension-definition-type:object-extension-type-text",
                      fileValue: null,
                      jsonValue: null,
                      numericValue: null,
                      revisionAudit: null,
                      tag: null,
                      textValue: cell.ticket,
                  },
              ]
            : [],
        integerId: 1000 + uuid,
        interval:
            cell.minutes === undefined
                ? null
                : {
                      hours: {
                          hours: Math.floor(cell.minutes / 60),
                          minutes: cell.minutes % 60,
                          seconds: 0,
                      },
                      timePair: null,
                  },
        timeAllocationTypeUris: [
            "urn:replicon:time-allocation-type:attendance",
            "urn:replicon:time-allocation-type:project",
        ],
        uri: groupUri(cell.id ?? nextUuid()),
        user: {
            displayText: "Person, Some",
            loginName: "someone",
            slug: "some-person",
            uri: USER,
        },
    };
}

/** One task exactly as `BulkGetProjectOrTaskDetails` has it. */
function taskDetail(id: string, label: string, project: string, client: string) {
    const code = /^(\w+) - /.exec(label)?.[1] ?? null;

    return {
        clientSchedule: [
            {
                clients: [
                    {
                        client: {
                            displayText: client,
                            name: client,
                            slug: "client",
                            uri: `urn:replicon-tenant:${TENANT}:client:1`,
                        },
                        costAllocationPercentage: 100.0,
                    },
                ],
                effectiveDate: null,
                endDate: null,
            },
        ],
        isClientSelectionRequired: false,
        program: {
            displayText: "Ongoing Support/Customer Care",
            name: "Ongoing Support/Customer Care",
            slug: "program",
            uri: `urn:replicon-tenant:${TENANT}:program:1`,
        },
        project: {
            code: "SOW1",
            displayText: project,
            name: project,
            slug: "project",
            uri: `urn:replicon-tenant:${TENANT}:project:1`,
        },
        taskAncestry: {
            parentTask: null,
            task: {
                code,
                displayText: label,
                name: label,
                parameterCorrelationId: null,
                uri: `urn:replicon-tenant:${TENANT}:task:${id}`,
            },
        },
        uri: `urn:replicon-tenant:${TENANT}:task:${id}`,
    };
}

const TASKS = parseRepliconTasks({
    d: [
        taskDetail("12432", "0220 - Scrum Meetings", "Millcraft Ongoing Support", "The MillCraft Paper Company, Inc"),
        taskDetail("12435", "1500 - Ongoing Support", "Millcraft Ongoing Support", "The MillCraft Paper Company, Inc"),
        taskDetail("10890", "0200 - Meetings", "Gardner - Ongoing Support", "Gardner Inc."),
        taskDetail("10891", "0220 - Scrum Meetings", "Gardner - Ongoing Support", "Gardner Inc."),
        taskDetail("10894", "1500 - Ongoing Support", "Gardner - Ongoing Support", "Gardner Inc."),
        taskDetail("12463", "1510 - Issue Resolution", "Copper State - Ongoing Support", "Copper State Bolt & Nut Co."),
        taskDetail("10649", "0200 - Meetings", "Copper State - Ongoing Support", "Copper State Bolt & Nut Co."),
        taskDetail("13029", "1500 - Ongoing Support", "SNDL Ongoing Support", "SNDL Inc."),
        taskDetail("11641", "3810 - CC - General Tasks", "Evenica Customer Care", "Evenica Corp."),
        taskDetail("11643", "3830 - CC - Internal Meetings", "Evenica Customer Care", "Evenica Corp."),
        taskDetail("1847", "3110 - Company Forum", "Evenica Admin", "Evenica Corp."),
        taskDetail("7648", "3940 - Evenica - Learning- Internal", "Evenica Training & Development", "Evenica Corp."),
        taskDetail("15966", "1500 - Ongoing Support", "Wyoming Ongoing Support - SOW 1359", "Accenture(Proquire) LLP"),
        taskDetail("9001", "3999 - Shared Name", "Evenica Admin", "Evenica Corp."),
        taskDetail("9002", "3999 - Shared Name", "Evenica Training & Development", "Evenica Corp."),
    ],
});

/* ---------------- Meridian-shaped fixtures ---------------- */

const toronto: DayOf = (date) =>
    new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Toronto",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(date);

const gardner = {
    id: "p-gardner",
    name: "Gardner - Ongoing Support",
    polarisTask: "1500 - Ongoing Support",
    polarisMeetingTask: "0200 - Meetings",
    client: { id: "c-gardner", name: "Gardner Inc.", shortName: "Gardner" },
};

const millcraft = {
    id: "p-millcraft",
    name: "Millcraft - Ongoing Support",
    polarisTask: "1500 - Ongoing Support",
    polarisMeetingTask: "Scrum Meetings",
    client: {
        id: "c-millcraft",
        name: "The MillCraft Paper Company, Inc.",
        shortName: "Millcraft",
    },
};

const csbn = {
    id: "p-csbn",
    name: "CSBN - Ongoing Support",
    polarisTask: "1510 - Issue Resolution",
    polarisMeetingTask: "0200 - Meetings",
    client: { id: "c-csbn", name: "CSBN", shortName: "CSBN" },
};

let seq = 0;

function entry(
    over: Partial<TimesheetEntry> & { minutes: number; day: string; at?: string },
): TimesheetEntry {
    const { minutes, day, at = "10:00", ...rest } = over;

    return {
        id: `e${seq++}`,
        description: "work",
        ticketNumber: null,
        kind: "WORK",
        billingType: "BILLABLE",
        // Toronto in December is five hours behind.
        startedAt: new Date(`${day}T${at}:00-05:00`).toISOString(),
        timesheetDurationMinutes: minutes,
        unbillablePercent: 0,
        project: gardner,
        ...rest,
    } as TimesheetEntry;
}

function plan(
    entries: TimesheetEntry[],
    groups: unknown[],
    extra: Partial<FillInput> = {},
) {
    uuid = 100;

    return planPolarisFill({
        grid: buildPolarisGrid(entries, toronto),
        week: parseRepliconCells({ d: groups }),
        tasks: TASKS,
        user: USER,
        days: DAYS,
        ...extra,
    });
}

type Body = {
    timeEntryRevisionGroup: {
        target: { parameterCorrelationId: string; uri: string | null };
        user: { uri: string };
        interval: unknown;
        timeAllocationTypeUris: string[];
        entryDate: { year: number; month: number; day: number };
        customMetadata: Array<{ keyUri: string; value: Record<string, unknown> }>;
        extensionFieldValues: unknown[];
    };
    unitOfWorkId: string;
};

function keysOf(body: unknown): string[] {
    return (body as Body).timeEntryRevisionGroup.customMetadata.map(
        (item) => item.keyUri.split(":").pop()!,
    );
}

function meta(body: unknown, key: string) {
    return (body as Body).timeEntryRevisionGroup.customMetadata.find((item) =>
        item.keyUri.endsWith(`:${key}`),
    )?.value;
}

/* ---------------- Reading Replicon ---------------- */

{
    const week = parseRepliconCells({
        d: [
            group({ id: "a", day: "2026-12-21", task: "10894", row: 11, billable: true, rate: true, ticket: "7644" }),
            group({ id: "b", day: "2026-12-22", task: "10894", row: 11, billable: true, rate: true, ticket: "7644", minutes: 105, comment: "earlier" }),
        ],
    });
    const [empty, full] = week.cells;

    check("both cells are read", week.cells.length === 2);
    check("a copied week's empty cell has no time, not zero", empty.minutes === null);
    check("a filled cell's time is read in minutes", full.minutes === 105, String(full.minutes));
    check("the row number comes back whole", empty.rowNumber === 11);
    check("the ticket is found by its field", empty.ticket === "7644");
    check("the ticket field is learned from the week", week.ticketFieldId === TICKET_FIELD, String(week.ticketFieldId));
    check("the rate is read", empty.billingRateUri === "urn:replicon:project-specific-billing-rate");
    check("the comment is read", full.comment === "earlier" && empty.comment === "");
    check("an unsubmitted week reads as open", empty.status === "open");
    check("the date is read", empty.day === "2026-12-21");
    check("the cell keeps its own uri", empty.uri === groupUri("a"));

    let threw = false;
    let garbage;

    try {
        garbage = parseRepliconCells({ d: [null, 3, { uri: 5 }, { uri: "x" }] });
    } catch {
        threw = true;
    }

    check(
        "a garbled payload yields nothing rather than throwing",
        !threw && garbage?.cells.length === 0,
    );
}

check(
    "a Polaris week runs Saturday to Friday",
    DAYS[0] === "2026-12-19" && DAYS[6] === "2026-12-25" && DAYS.length === 7,
    DAYS.join(","),
);
check(
    "and crosses a month end",
    weekDays("2026-01-31")[6] === "2026-02-06",
    weekDays("2026-01-31").join(","),
);

/* ---------------- Which task ---------------- */

{
    const row = (over: Partial<Parameters<typeof resolveTask>[0]>) => ({
        task: "1500 - Ongoing Support",
        taskId: null,
        clientName: "Gardner Inc.",
        clientShortName: "Gardner",
        projectName: "Gardner - Ongoing Support",
        ...over,
    });

    const found = (r: ReturnType<typeof resolveTask>) =>
        r.status === "found" ? r.taskId : r.status;

    check(
        "a shared label is narrowed to the row's client",
        found(resolveTask(row({}), TASKS)) === "10894",
    );
    check(
        "a recorded task id beats every inference",
        found(resolveTask(row({ taskId: "13029" }), TASKS)) === "13029",
    );
    check(
        "initials stand for the client they spell",
        found(
            resolveTask(
                row({
                    task: "1510 - Issue Resolution",
                    clientName: "CSBN",
                    clientShortName: "CSBN",
                    projectName: "CSBN - Ongoing Support",
                }),
                TASKS,
            ),
        ) === "12463",
    );
    check(
        "a client name with its spaces typed away still matches",
        found(
            resolveTask(
                row({
                    task: "0200 - Meetings",
                    clientName: "Copperstate",
                    clientShortName: null,
                    projectName: "Copperstate support",
                }),
                TASKS,
            ),
        ) === "10649",
    );
    check(
        "a label typed without its code matches on the words",
        found(
            resolveTask(
                row({
                    task: "Scrum Meetings",
                    clientName: "The MillCraft Paper Company, Inc.",
                    clientShortName: "Millcraft",
                    projectName: "Millcraft - Ongoing Support",
                }),
                TASKS,
            ),
        ) === "12432",
    );
    check(
        "a label typed with the wrong code does not",
        found(resolveTask(row({ task: "1501 - Ongoing Support" }), TASKS)) ===
            "missing",
    );

    const elsewhere = resolveTask(
        row({ clientName: "Zephyr", clientShortName: "Zephyr", projectName: "Zephyr" }),
        TASKS,
    );

    check(
        "another client's task of the same name is never borrowed",
        elsewhere.status === "missing" && elsewhere.elsewhere.length === 4,
        elsewhere.status,
    );
    check(
        "a project Replicon files under whoever pays is found by its name",
        found(
            resolveTask(
                row({
                    clientName: "Wyoming",
                    clientShortName: "Wyoming",
                    projectName: "Wyoming - Ongoing Support",
                }),
                TASKS,
            ),
        ) === "15966",
    );
    check(
        "a client Replicon only names in the task label is found by it",
        found(
            resolveTask(
                row({
                    task: "3810 - CC - General Tasks",
                    clientName: "CC",
                    clientShortName: "CC",
                    projectName: "CC - General",
                }),
                TASKS,
            ),
        ) === "11641",
    );

    // As letters "CC" is inside "Accenture", whose Wyoming task shares this
    // label. Only whole words count.
    const cc = resolveTask(
        row({
            clientName: "CC",
            clientShortName: "CC",
            projectName: "CC - General",
        }),
        TASKS,
    );

    check(
        "a short client name doesn't match inside another's",
        cc.status === "missing",
        cc.status === "found" ? cc.taskId : cc.status,
    );
    check(
        "two tasks of one name for one client are told apart by project",
        found(
            resolveTask(
                row({
                    task: "3999 - Shared Name",
                    clientName: "Evenica Corp.",
                    clientShortName: "Evenica",
                    projectName: "Evenica Training & Development",
                }),
                TASKS,
            ),
        ) === "9002",
    );

    const both = resolveTask(
        row({
            task: "3999 - Shared Name",
            clientName: "Evenica Corp.",
            clientShortName: "Evenica",
            projectName: "Something else",
        }),
        TASKS,
    );

    check(
        "and reported, not picked, when the project doesn't decide",
        both.status === "ambiguous" && both.candidates.length === 2,
        both.status,
    );
}

/* ---------------- The plan ---------------- */

// The capture: a copied week, then 15 minutes typed into row 11 on Monday.
const copied = () => [
    group({ id: "p-11-mon", day: "2026-12-21", task: "10894", row: 11, billable: true, rate: true, ticket: "7644" }),
    group({ id: "p-11-tue", day: "2026-12-22", task: "10894", row: 11, billable: true, rate: true, ticket: "7644" }),
    group({ id: "p-24-mon", day: "2026-12-21", task: "12432", row: 24, billable: true }),
    group({ id: "p-19-wed", day: "2026-12-23", task: "1847", row: 19, billable: false }),
    group({ id: "p-39-wed", day: "2026-12-23", task: "13029", row: 39, billable: true }),
];

{
    const result = plan(
        [
            entry({
                minutes: 15,
                day: "2026-12-21",
                ticketNumber: "7644",
                description: "Gardner 7644 - test the fill",
            }),
        ],
        copied(),
    );
    const action = result.actions[0];
    const body = action?.body as unknown as Body;

    check("one cell to write", result.actions.length === 1, String(result.actions.length));
    check("it fills the empty cell the copy left", action?.kind === "fill");
    check(
        "by saving to that cell's own uri",
        body?.timeEntryRevisionGroup.target.uri === groupUri("p-11-mon"),
        String(body?.timeEntryRevisionGroup.target.uri),
    );
    check("on that cell's row", action?.rowNumber === 11);
    check(
        "the body is shaped like Replicon's own save, key for key",
        JSON.stringify(Object.keys(body)) ===
            JSON.stringify(["timeEntryRevisionGroup", "unitOfWorkId"]) &&
            JSON.stringify(Object.keys(body.timeEntryRevisionGroup)) ===
                JSON.stringify([
                    "target",
                    "user",
                    "interval",
                    "timeAllocationTypeUris",
                    "entryDate",
                    "customMetadata",
                    "extensionFieldValues",
                ]) &&
            JSON.stringify(Object.keys(body.timeEntryRevisionGroup.target)) ===
                JSON.stringify(["parameterCorrelationId", "uri"]),
    );
    check(
        "with the metadata Replicon sent, in its order",
        JSON.stringify(keysOf(body)) ===
            JSON.stringify(["billing-rate", "is-billable", "task", "comments", "row-number"]),
        keysOf(body).join(","),
    );
    check(
        "fifteen minutes, as hours and minutes",
        JSON.stringify(body.timeEntryRevisionGroup.interval) ===
            JSON.stringify({ hours: { hours: 0, minutes: 15, seconds: 0 }, timePair: null }),
    );
    check(
        "on the right date",
        JSON.stringify(body.timeEntryRevisionGroup.entryDate) ===
            JSON.stringify({ year: 2026, month: 12, day: 21 }),
    );
    check(
        "for the right person",
        body.timeEntryRevisionGroup.user.uri === USER,
    );
    check(
        "with the ticket in the field the week showed",
        JSON.stringify(body.timeEntryRevisionGroup.extensionFieldValues) ===
            JSON.stringify([
                {
                    definition: {
                        uri: `urn:replicon-tenant:${TENANT}:object-extension-tag-definition:${TICKET_FIELD}`,
                    },
                    numericValue: null,
                    textValue: "7644",
                    tag: null,
                    jsonValue: null,
                },
            ]),
    );
    check(
        "and the day's description as the comment",
        meta(body, "comments")?.text === "Gardner 7644 - test the fill",
    );
    check(
        "the entry is ticked off once the cell is saved",
        action?.marks.length === 1 && action.marks[0].portion === "billable",
    );
    check(
        "the other empty cells are not mentioned",
        result.kept.length === 0 && result.problems.length === 0,
    );
    check(
        "every minute tracked is placed",
        result.minutes.tracked === 15 && result.minutes.placed === 15,
        JSON.stringify(result.minutes),
    );
}

// A day the row has no cell for, and a row the week doesn't have at all.
{
    const result = plan(
        [
            entry({ minutes: 60, day: "2026-12-23", ticketNumber: "7644" }),
            entry({ minutes: 90, day: "2026-12-23", ticketNumber: "9999" }),
        ],
        copied(),
    );

    const sameRow = result.actions.find((a) => a.ticket === "7644");
    const fresh = result.actions.find((a) => a.ticket === "9999");
    const targets = (a: typeof sameRow) =>
        (a?.body as unknown as Body).timeEntryRevisionGroup.target.uri;

    check("a day with no cell gets a new one", sameRow?.kind === "add");
    check("on the row it belongs to", sameRow?.rowNumber === 11 && sameRow.newRow === false);
    check(
        "sent without an id, for Replicon to issue one - it refuses ids it didn't make",
        targets(sameRow) === null &&
            (sameRow?.body as unknown as Body).timeEntryRevisionGroup.target
                .parameterCorrelationId.length > 0,
        String(targets(sameRow)),
    );
    check(
        "so too for a cell on a new row",
        targets(fresh) === null,
        String(targets(fresh)),
    );
    check("a ticket the week lacks is a new row", fresh?.newRow === true);
    check(
        "numbered after the last row",
        fresh?.rowNumber === 40,
        String(fresh?.rowNumber),
    );
    check(
        "a new billable row is billed at the project's rate",
        keysOf(fresh?.body)[0] === "billing-rate",
    );
}

// A client known by its initials books to the row Replicon spells out.
{
    const result = plan(
        [entry({ minutes: 45, day: "2026-12-22", project: csbn, ticketNumber: "209" })],
        [
            group({ id: "p-37-tue", day: "2026-12-22", task: "12463", row: 37, billable: true, rate: true, ticket: "209" }),
        ],
    );

    check(
        "CSBN's time fills Copper State Bolt & Nut's copied row",
        result.actions.length === 1 &&
            result.actions[0].kind === "fill" &&
            result.actions[0].rowNumber === 37,
        JSON.stringify(result.problems.map((p) => p.reason)),
    );
}

// A billable row copied without a rate is written back without one.
{
    const result = plan(
        [
            entry({
                minutes: 15,
                day: "2026-12-21",
                kind: "MEETING",
                project: millcraft,
                description: "Millcraft scrum",
            }),
        ],
        copied(),
    );
    const action = result.actions[0];

    check(
        "the scrum lands in the copied Millcraft row",
        action?.kind === "fill" && action.rowNumber === 24,
        `${action?.kind} ${action?.rowNumber}`,
    );
    check(
        "carrying no rate, as the row does",
        !keysOf(action?.body).includes("billing-rate") &&
            meta(action?.body, "is-billable")?.bool === true,
        keysOf(action?.body).join(","),
    );
}

// Non-billable time never carries a rate, even on a row that has one.
{
    const result = plan(
        [
            entry({
                minutes: 30,
                day: "2026-12-21",
                ticketNumber: "7644",
                billingType: "NON_BILLABLE",
            }),
        ],
        copied(),
    );
    const action = result.actions[0];

    check("non-billable is its own row", action?.newRow === true && action.billable === false);
    check(
        "and sends no rate",
        JSON.stringify(keysOf(action?.body)) ===
            JSON.stringify(["is-billable", "task", "comments", "row-number"]),
        keysOf(action?.body).join(","),
    );
    check("its entry is ticked off as the non-billable part", action?.marks[0]?.portion === "nonBillable");
}

// Time already in Polaris: replaced when it differs, left when it matches,
// kept when Meridian has nothing for it.
{
    const result = plan(
        [
            entry({ minutes: 165, day: "2026-12-21", ticketNumber: "7644", description: "build" }),
            entry({ minutes: 60, day: "2026-12-22", ticketNumber: "7644", description: "line one\n\nline two" }),
        ],
        [
            group({ id: "f-mon", day: "2026-12-21", task: "10894", row: 11, billable: true, rate: true, ticket: "7644", minutes: 120, comment: "build" }),
            group({ id: "f-tue", day: "2026-12-22", task: "10894", row: 11, billable: true, rate: true, ticket: "7644", minutes: 60, comment: "line one\r\n\r\nline two" }),
            group({ id: "f-wed", day: "2026-12-23", task: "1847", row: 19, billable: false, minutes: 30, comment: "forum" }),
        ],
    );

    const replaced = result.actions[0];

    check("a cell that differs is replaced", result.actions.length === 1 && replaced.kind === "replace");
    check(
        "in place, under its own uri",
        (replaced.body as unknown as Body).timeEntryRevisionGroup.target.uri === groupUri("f-mon"),
    );
    check(
        "with what it held shown alongside",
        replaced.previous?.minutes === 120 && replaced.previous.comment === "build",
    );
    check(
        "a cell that already matches is left alone",
        result.unchanged.length === 1 && result.unchanged[0].day === "2026-12-22",
    );
    check(
        "line endings don't count as a difference",
        result.unchanged[0]?.minutes === 60,
    );
    check(
        "and still ticked off, since Polaris has it",
        result.unchanged[0]?.marks.length === 1,
    );
    check(
        "time Meridian has nothing for is kept, and listed",
        result.kept.length === 1 &&
            result.kept[0].task.label === "3110 - Company Forum" &&
            result.kept[0].minutes === 30,
    );
}

// Two of Meridian's rows that are one of Replicon's are merged, not raced.
{
    // Spelled differently, so Meridian keeps them apart, but the same task.
    const sharedTask = { ...gardner, polarisMeetingTask: "1500 Ongoing Support" };
    const result = plan(
        [
            entry({ minutes: 60, day: "2026-12-21", project: sharedTask, description: "fix", at: "09:00" }),
            entry({ minutes: 15, day: "2026-12-21", project: sharedTask, kind: "MEETING", description: "standup", at: "08:45" }),
        ],
        [],
    );

    check(
        "one cell for the two",
        result.actions.length === 1 && result.actions[0].minutes === 75,
        result.actions.map((a) => a.minutes).join(","),
    );
    check(
        "carrying both descriptions",
        result.actions[0]?.comment.includes("fix") &&
            result.actions[0].comment.includes("standup"),
        JSON.stringify(result.actions[0]?.comment),
    );
    check("and ticking off both entries", result.actions[0]?.marks.length === 2);
    check(
        "an empty week starts numbering rows at one",
        result.actions[0]?.rowNumber === 1,
        String(result.actions[0]?.rowNumber),
    );
}

// What can't be placed is reported, never guessed.
{
    const result = plan(
        [
            entry({ minutes: 30, day: "2026-12-21", ticketNumber: "7644" }),
            entry({
                minutes: 45,
                day: "2026-12-21",
                project: {
                    id: "p-new",
                    name: "Zephyr",
                    polarisTask: "1500 - Ongoing Support",
                    polarisMeetingTask: null,
                    client: { id: "c-z", name: "Zephyr", shortName: "Zephyr" },
                },
            }),
            entry({
                minutes: 60,
                day: "2026-12-22",
                project: {
                    id: "p-unmapped",
                    name: "Mirage",
                    polarisTask: null,
                    polarisMeetingTask: null,
                    client: { id: "c-m", name: "Mirage", shortName: "Mirage" },
                },
            }),
        ],
        [
            group({ id: "d1", day: "2026-12-21", task: "10894", row: 11, billable: true, rate: true, ticket: "7644", minutes: 15 }),
            group({ id: "d2", day: "2026-12-21", task: "10894", row: 12, billable: true, rate: true, ticket: "7644", minutes: 15 }),
        ],
    );

    check("nothing is written", result.actions.length === 0, String(result.actions.length));
    check(
        "a doubled cell in Polaris is left alone",
        result.problems.some((p) => p.reason.includes("2 entries")),
    );
    check(
        "a task the timesheet only has for others is reported",
        result.problems.some((p) => p.label.startsWith("Zephyr") && p.candidates.length === 4),
    );
    check(
        "a project with no task is reported",
        result.problems.some((p) => p.label.includes("Mirage")),
    );
    check(
        "and none of it counts as placed",
        result.minutes.tracked === 135 && result.minutes.placed === 0,
        JSON.stringify(result.minutes),
    );
}

// A submitted week is not touched at all.
{
    const result = plan(
        [entry({ minutes: 30, day: "2026-12-21", ticketNumber: "7644" })],
        [group({ day: "2026-12-21", task: "10894", row: 11, billable: true, ticket: "7644", minutes: 30, status: "submitted" })],
    );

    check(
        "a submitted timesheet blocks the fill",
        result.blocked !== null && result.actions.length === 0,
        String(result.blocked),
    );
}

// Tickets need the field to go in.
{
    const entries = [entry({ minutes: 30, day: "2026-12-23", ticketNumber: "7644" })];
    const groups = [group({ day: "2026-12-23", task: "1847", row: 19, billable: false })];

    const unknown = plan(entries, groups);
    const known = plan(entries, groups, { ticketFieldId: TICKET_FIELD });

    check(
        "with no ticket field known, a ticketed row is reported",
        unknown.actions.length === 0 &&
            unknown.problems.some((p) => p.reason.includes("tickets go")),
    );
    check("given one, it is written", known.actions.length === 1);
}

// Only this timesheet's days.
{
    const result = plan(
        [
            entry({ minutes: 30, day: "2026-12-18", ticketNumber: "7644" }),
            entry({ minutes: 30, day: "2026-12-26", ticketNumber: "7644" }),
            entry({ minutes: 30, day: "2026-12-25", ticketNumber: "7644", at: "23:30" }),
        ],
        copied(),
    );

    check(
        "time outside the week is left out",
        result.actions.length === 1 && result.actions[0].day === "2026-12-25",
        result.actions.map((a) => a.day).join(","),
    );
    check("and isn't counted", result.minutes.tracked === 30, String(result.minutes.tracked));
}

// No cell is written twice in one run.
{
    const result = plan(
        [
            entry({ minutes: 30, day: "2026-12-21", ticketNumber: "7644" }),
            entry({ minutes: 30, day: "2026-12-22", ticketNumber: "7644" }),
            entry({ minutes: 30, day: "2026-12-23", ticketNumber: "7644" }),
            entry({ minutes: 30, day: "2026-12-23", ticketNumber: "1" }),
            entry({ minutes: 30, day: "2026-12-23", ticketNumber: "2" }),
        ],
        copied(),
    );
    const uris = result.actions
        .map((a) => (a.body as unknown as Body).timeEntryRevisionGroup.target.uri)
        .filter((uri): uri is string => uri !== null);
    const rows = result.actions.filter((a) => a.newRow).map((a) => a.rowNumber);

    check("every save goes to a different cell", new Set(uris).size === uris.length);
    check(
        "and each new row gets its own number",
        new Set(rows).size === rows.length && rows.length === 2,
        rows.join(","),
    );
}

let threw = false;

try {
    plan([], [], { user: "not-a-user" });
} catch {
    threw = true;
}

check("a user that isn't a Replicon user is refused", threw);

console.log(
    failed === 0 ? "\nthe Polaris fill plan holds" : `\n${failed} check(s) failed`,
);

process.exit(failed === 0 ? 0 : 1);
