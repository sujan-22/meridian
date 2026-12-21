/**
 * Making room for a meeting inside work that was logged straight through it.
 *
 * A morning on one ticket with a half-hour call in the middle is really two
 * stretches of the ticket with the call between them. Both the server and the
 * week's optimistic answer work the pieces out here, so what is drawn before
 * the reply is what the reply will say.
 */

import { QUARTER_MINUTES, SECONDS_PER_MINUTE } from "./duration";

export interface Stretch {
    startedAt: Date;
    endedAt: Date;
}

/** Anything shorter rounds to no quarter hours at all. */
const SHORTEST_MS = (QUARTER_MINUTES / 2) * SECONDS_PER_MINUTE * 1000;

/**
 * What is left of an entry once `from`-`to` is taken out of it: two stretches
 * when the gap falls inside, one when it only covers an end, none when it
 * covers the lot.
 *
 * A sliver of a few minutes is dropped rather than kept, because the shortest
 * thing that can be billed is a quarter hour and keeping it would round it up
 * to one - adding time to the day that was never worked.
 */
export function piecesAround(
    startedAt: Date,
    endedAt: Date,
    from: Date,
    to: Date,
): Stretch[] {
    const before: Stretch = {
        startedAt,
        endedAt: from < endedAt ? from : endedAt,
    };

    const after: Stretch = {
        startedAt: to > startedAt ? to : startedAt,
        endedAt,
    };

    return [before, after].filter(
        (piece) =>
            piece.endedAt.getTime() - piece.startedAt.getTime() >= SHORTEST_MS,
    );
}

/** Whether an entry has work under the gap, and would survive losing it. */
export function canSplitAround(
    entry: { startedAt: string; endedAt?: string | null },
    from: Date,
    to: Date,
): boolean {
    if (!entry.endedAt) {
        return false;
    }

    const startedAt = new Date(entry.startedAt);
    const endedAt = new Date(entry.endedAt);

    return (
        startedAt < to &&
        endedAt > from &&
        piecesAround(startedAt, endedAt, from, to).length > 0
    );
}
