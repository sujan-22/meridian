"use client";

import { useMutation, useQuery } from "@apollo/client/react";

import {
    PreferencesDocument,
    UpdatePreferencesDocument,
    type PreferencesFieldsFragment,
} from "@/gql/graphql";

/**
 * Used until the stored row arrives, so nothing renders against a half-built
 * layout on first paint. Mirrors the column defaults.
 */
export const DEFAULT_PREFERENCES: PreferencesFieldsFragment = {
    weekStartsOn: 1,
    showWeekend: false,
    dayStartHour: 9,
    dayEndHour: 17,
    calendarZoom: 1,
    dailyTargetMinutes: 450,
    weeklyTargetMinutes: 2250,
};

export function usePreferences() {
    const { data, loading } = useQuery(PreferencesDocument);

    return {
        preferences: data?.preferences ?? DEFAULT_PREFERENCES,
        // Only while there is nothing to show: cached preferences are being
        // refreshed in the background, not waited for.
        loading: loading && !data,
    };
}

/**
 * Saves preferences, applying them on screen before the server has them.
 *
 * Preferences have no id for the cache to match an answer against, so the
 * result is written over the stored copy by hand. Asking for them again
 * instead cost a second round trip: a zoom step took two before it moved.
 */
export function useSavePreferences() {
    const { preferences } = usePreferences();
    const [mutate, { loading }] = useMutation(UpdatePreferencesDocument);

    const save = (input: Partial<PreferencesFieldsFragment>) => {
        // Named because the defaults, unlike a stored row, carry no type.
        const next = {
            __typename: "Preferences",
            ...preferences,
            ...input,
        };

        return mutate({
            variables: { input },
            optimisticResponse: { updatePreferences: next },
            update: (cache, { data }) => {
                if (data) {
                    cache.writeQuery({
                        query: PreferencesDocument,
                        data: { preferences: data.updatePreferences },
                    });
                }
            },
        });
    };

    return { save, loading };
}
