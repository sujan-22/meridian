/**
 * The current week, as it was last seen, kept in this browser.
 *
 * Opening the app meant looking at a grey box until the server answered -
 * most of a second when it had been left alone long enough to go cold, which
 * for an app with one user is most of the time. The week is now drawn from
 * here first and brought up to date when the answer arrives.
 *
 * It is a picture of what was on screen, never the record: nothing is saved
 * from it, and anything wrong with it is thrown away rather than repaired.
 * It belongs to one account, and signing out removes it.
 */

import type { ApolloClient } from "@apollo/client";

import {
    CalendarEventsDocument,
    EntriesDocument,
    PreferencesDocument,
    ProjectsDocument,
    type CalendarEventsQuery,
    type EntriesQuery,
    type PreferencesQuery,
    type ProjectsQuery,
} from "@/gql/graphql";

const KEY = "meridian.last-week";

export interface LastWeek {
    /** Whose week it is, so another account on this browser never sees it. */
    owner: string;
    range: { from: string; to: string };
    preferences: PreferencesQuery;
    projects: ProjectsQuery;
    entries: EntriesQuery;
    events: CalendarEventsQuery;
}

export function rememberLastWeek(week: LastWeek): void {
    try {
        localStorage.setItem(KEY, JSON.stringify(week));
    } catch {
        // Full or switched off. The app is only slower to open without it.
    }
}

export function forgetLastWeek(): void {
    try {
        localStorage.removeItem(KEY);
    } catch {
        // Nothing could have been stored either.
    }
}

/** Fills the cache from the last visit, unless it already holds something. */
export function restoreLastWeek(client: ApolloClient, owner: string): void {
    if (client.readQuery({ query: PreferencesDocument })) {
        return;
    }

    try {
        const stored = localStorage.getItem(KEY);

        if (!stored) {
            return;
        }

        const week = JSON.parse(stored) as LastWeek;

        if (week.owner !== owner) {
            forgetLastWeek();

            return;
        }

        client.writeQuery({
            query: PreferencesDocument,
            data: week.preferences,
        });
        client.writeQuery({ query: ProjectsDocument, data: week.projects });
        client.writeQuery({
            query: EntriesDocument,
            variables: week.range,
            data: week.entries,
        });
        client.writeQuery({
            query: CalendarEventsDocument,
            variables: week.range,
            data: week.events,
        });
    } catch {
        forgetLastWeek();
    }
}
