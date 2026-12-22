/**
 * Splitting work around a meeting, and slotting new entries into cached weeks.
 *
 *     pnpm check:split
 *
 * Both change what a day adds up to, so what matters throughout is that no
 * time is lost and none is invented.
 */
import { InMemoryCache } from "@apollo/client";

import { EntriesDocument } from "../src/gql/graphql";
import type { TimeEntryFieldsFragment } from "../src/gql/graphql";
import {
    addEntryToCache,
    rangeOfField,
    removeFromCache,
} from "../src/lib/entry-cache";
import { newEntry } from "../src/lib/optimistic-entry";
import { canSplitAround, piecesAround } from "../src/lib/split-entry";

let failed = 0;

function check(label: string, ok: boolean, detail = "") {
    if (!ok) failed += 1;
    console.log(
        `${ok ? "  ok  " : "FAIL  "}${label}${detail ? ` - ${detail}` : ""}`,
    );
}

const at = (time: string, day = "2026-12-18") =>
    new Date(`${day}T${time}:00.000Z`);

const show = (pieces: ReturnType<typeof piecesAround>) =>
    pieces
        .map(
            ({ startedAt, endedAt }) =>
                `${startedAt.toISOString().slice(11, 16)}-${endedAt.toISOString().slice(11, 16)}`,
        )
        .join(" ");

function splits(
    label: string,
    entry: [string, string],
    gap: [string, string],
    expected: string,
) {
    const actual = show(
        piecesAround(at(entry[0]), at(entry[1]), at(gap[0]), at(gap[1])),
    );

    check(label, actual === expected, actual || "nothing left");
}

splits("a gap inside leaves both sides", ["09:00", "12:00"], ["10:00", "11:00"], "09:00-10:00 11:00-12:00");
splits("a gap at the start leaves the rest", ["09:00", "12:00"], ["09:00", "09:30"], "09:30-12:00");
splits("a gap at the end leaves the start", ["09:00", "12:00"], ["11:30", "12:00"], "09:00-11:30");
splits("a gap running past the end trims it", ["09:00", "12:00"], ["11:30", "13:00"], "09:00-11:30");
splits("a gap over everything leaves nothing", ["09:00", "10:00"], ["08:30", "10:30"], "");
splits("a gap elsewhere changes nothing", ["09:00", "10:00"], ["11:00", "12:00"], "09:00-10:00");
splits("a sliver is not rounded up into time", ["09:00", "12:00"], ["09:05", "10:00"], "10:00-12:00");

const work = {
    startedAt: at("09:00").toISOString(),
    endedAt: at("12:00").toISOString(),
};

check("work under a meeting can be split", canSplitAround(work, at("10:00"), at("11:00")));
check("work that only touches it cannot", !canSplitAround(work, at("12:00"), at("13:00")));
check("nor work entirely beneath it", !canSplitAround(work, at("08:00"), at("13:00")));
check("nor a running timer", !canSplitAround({ ...work, endedAt: null }, at("10:00"), at("11:00")));

// A new entry goes into the weeks it falls in, and no others.
{
    const project: TimeEntryFieldsFragment["project"] = {
        id: "p1",
        name: "Gardner",
        color: "#2444e5",
        defaultBillingType: "BILLABLE",
        polarisTask: null,
        polarisMeetingTask: null,
        polarisScrumTask: null,
        client: { id: "c1", name: "Gardner Inc.", shortName: "Gardner" },
    };

    const draft = (id: string, from: string, to: string) =>
        newEntry(
            id,
            {
                projectId: "p1",
                description: id,
                startedAt: at(from).toISOString(),
                endedAt: at(to).toISOString(),
            },
            project,
        );

    const cache = new InMemoryCache();

    const thisWeek = {
        from: "2026-12-14T00:00:00.000Z",
        to: "2026-12-20T23:59:59.999Z",
    };
    const nextWeek = {
        from: "2026-12-21T00:00:00.000Z",
        to: "2026-12-27T23:59:59.999Z",
    };

    cache.writeQuery({
        query: EntriesDocument,
        variables: thisWeek,
        data: {
            entries: [draft("a", "09:00", "10:00"), draft("c", "13:00", "14:00")],
        },
    });
    cache.writeQuery({
        query: EntriesDocument,
        variables: nextWeek,
        data: { entries: [] },
    });

    const added = draft("b", "10:30", "12:00");

    check("a new entry takes its project's billing", added.billingType === "BILLABLE");
    check("and is worth its hours at once", added.billedMinutes === 90 && added.billableMinutes === 90);

    // What a mutation does: the result is stored, then `update` runs.
    const store = () => {
        cache.writeQuery({
            query: EntriesDocument,
            variables: { from: "result", to: "result" },
            data: { entries: [added] },
        });
        addEntryToCache(cache, added);
    };

    const ids = (variables: typeof thisWeek) =>
        cache
            .readQuery({ query: EntriesDocument, variables })
            ?.entries.map((entry) => entry.id)
            .join("");

    store();
    check("it lands in its week, in time order", ids(thisWeek) === "abc", ids(thisWeek));
    check("and not in the next", ids(nextWeek) === "", ids(nextWeek));

    store();
    check("adding it twice keeps one", ids(thisWeek) === "abc", ids(thisWeek));

    // While the server is still being asked, the change lives in a layer of
    // its own - which is where eviction alone was silently ignored.
    const shown = () =>
        cache
            .readQuery({ query: EntriesDocument, variables: thisWeek }, true)
            ?.entries.map((entry) => entry.id)
            .join("");

    cache.recordOptimisticTransaction(
        (layer) => removeFromCache(layer, "entries", added),
        "deleting",
    );
    check("a deletion shows before the answer", shown() === "ac", shown());

    cache.removeOptimistic("deleting");
    check("and is undone if refused", shown() === "abc", shown());
}

check("a field without a range is left alone", rangeOfField("entries") === null);

console.log(failed ? `\n${failed} FAILED` : "\nno time lost, none invented");
process.exit(failed ? 1 : 0);
