/**
 * Putting entries into the weeks already on hand, and taking them out, without
 * asking for those weeks again.
 *
 * A new entry used to appear only once the whole week had been fetched a
 * second time. Every cached range knows its own bounds, so the entry can be
 * slotted into whichever of them it belongs to.
 */

import type { ApolloCache, Reference } from "@apollo/client";

const PENDING = "pending:";

let drafted = 0;

/** Stands in for the id until the server gives the entry a real one. */
export function pendingId(): string {
    drafted += 1;

    return `${PENDING}${drafted}`;
}

/** An entry the server has not named yet cannot be edited or moved. */
export function isPendingId(id: string): boolean {
    return id.startsWith(PENDING);
}

/** The bounds of a cached `entries({"from":…,"to":…})` field. */
export function rangeOfField(
    storeFieldName: string,
): { from: number; to: number } | null {
    const open = storeFieldName.indexOf("(");

    if (open === -1) {
        return null;
    }

    try {
        const args = JSON.parse(storeFieldName.slice(open + 1, -1)) as {
            from?: string;
            to?: string;
        };

        const from = Date.parse(args.from ?? "");
        const to = Date.parse(args.to ?? "");

        return Number.isNaN(from) || Number.isNaN(to) ? null : { from, to };
    } catch {
        return null;
    }
}

/**
 * Takes an entry or a meeting off every cached week.
 *
 * Off the lists first, and only then evicted. Eviction on its own does nothing
 * while a change is still optimistic - Apollo applies it to the provisional
 * layer, which never held the object - so a deleted block used to sit there
 * until the server had answered.
 */
export function removeFromCache(
    cache: ApolloCache,
    field: "entries" | "calendarEvents",
    item: { __typename?: string; id: string },
): void {
    cache.modify({
        fields: {
            [field](existing: readonly Reference[] = [], { readField }) {
                return existing.filter(
                    (held) => readField("id", held) !== item.id,
                );
            },
        },
    });

    cache.evict({ id: cache.identify(item) });
    cache.gc();
}

export function addEntryToCache(
    cache: ApolloCache,
    entry: { id: string; startedAt: string },
): void {
    const startedAt = Date.parse(entry.startedAt);

    cache.modify({
        fields: {
            entries(
                existing: readonly Reference[] = [],
                { storeFieldName, readField, toReference },
            ) {
                const range = rangeOfField(storeFieldName);

                if (!range || startedAt < range.from || startedAt > range.to) {
                    return existing;
                }

                const added = toReference({
                    __typename: "TimeEntry",
                    id: entry.id,
                });

                if (
                    !added ||
                    existing.some((item) => readField("id", item) === entry.id)
                ) {
                    return existing;
                }

                const startOf = (item: Reference) =>
                    Date.parse(readField<string>("startedAt", item) ?? "");

                // The server answers oldest first, and so does this.
                return [...existing, added].sort(
                    (a, b) => startOf(a) - startOf(b),
                );
            },
        },
    });
}
