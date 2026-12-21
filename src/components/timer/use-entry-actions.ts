"use client";

import { useMutation } from "@apollo/client/react";

import { toast } from "@/components/ui/toast";
import {
    CalendarEventsDocument,
    CreateTimeEntryDocument,
    DeleteTimeEntryDocument,
    SplitTimeEntryDocument,
    UpdateTimeEntryDocument,
    type CreateTimeEntryInput,
    type TimeEntryFieldsFragment,
    type UpdateTimeEntryInput,
} from "@/gql/graphql";
import {
    addEntryToCache,
    pendingId,
    removeFromCache,
} from "@/lib/entry-cache";
import {
    newEntry,
    optimisticEntry,
    type EntryProject,
    type ProjectPatch,
} from "@/lib/optimistic-entry";
import { piecesAround } from "@/lib/split-entry";

/**
 * `reopen` is offered when the failure took a form's contents with it. That
 * message stays up until it is dealt with: letting it time out would throw
 * away whatever had been typed.
 */
function reportFailure(action: string, error: unknown, reopen?: () => void) {
    const message =
        error instanceof Error ? error.message : "Something went wrong";

    const id = toast.add({
        title: `Could not ${action}`,
        description: message,
        type: "error",
        ...(reopen && {
            timeout: 0,
            actionProps: {
                children: "Reopen",
                onClick: () => {
                    toast.close(id);
                    reopen();
                },
            },
        }),
    });
}

/**
 * The ways an entry changes, each answering before the server does.
 *
 * Every one is applied to the cache immediately and reconciled when the
 * mutation lands - a dragged block has to arrive where it was dropped, not a
 * round trip later. A new entry goes in under a stand-in id until the server
 * names it. If the server refuses, Apollo takes the change back out on its own
 * and the message explains why.
 */
export function useEntryActions() {
    const [createEntryMutation] = useMutation(CreateTimeEntryDocument);
    const [updateEntryMutation] = useMutation(UpdateTimeEntryDocument);
    const [splitEntryMutation] = useMutation(SplitTimeEntryDocument);
    const [deleteEntryMutation] = useMutation(DeleteTimeEntryDocument);

    return {
        /** `project` is the whole of the one named in `input`, to draw it with. */
        createEntry: async (
            input: CreateTimeEntryInput,
            project: EntryProject,
            reopen?: () => void,
        ) => {
            try {
                await createEntryMutation({
                    variables: { input },
                    optimisticResponse: {
                        createTimeEntry: newEntry(pendingId(), input, project),
                    },
                    update: (cache, { data }) => {
                        if (data) {
                            addEntryToCache(cache, data.createTimeEntry);
                        }
                    },
                });

                toast.add({ title: "Entry added", type: "success" });

                return true;
            } catch (error) {
                reportFailure("add the entry", error, reopen);

                return false;
            }
        },

        /**
         * `entry` is the one being changed, not just its id: an optimistic
         * result has to be a whole entry, and only the caller knows the rest
         * of it.
         */
        updateEntry: async (
            entry: TimeEntryFieldsFragment,
            input: UpdateTimeEntryInput,
            project?: ProjectPatch | null,
            reopen?: () => void,
        ) => {
            try {
                await updateEntryMutation({
                    variables: { id: entry.id, input },
                    optimisticResponse: {
                        updateTimeEntry: optimisticEntry(entry, input, project),
                    },
                });

                return true;
            } catch (error) {
                reportFailure("update the entry", error, reopen);

                return false;
            }
        },

        /** Takes `from`-`to` out of an entry, keeping the work either side. */
        splitEntry: async (
            entry: TimeEntryFieldsFragment,
            from: Date,
            to: Date,
        ) => {
            if (!entry.endedAt) {
                return false;
            }

            const pieces = piecesAround(
                new Date(entry.startedAt),
                new Date(entry.endedAt),
                from,
                to,
            ).map((piece, index) => {
                const kept = optimisticEntry(entry, {
                    startedAt: piece.startedAt.toISOString(),
                    endedAt: piece.endedAt.toISOString(),
                });

                // The first piece is still the entry it was. The second is a
                // new one, and new entries have not been ticked off.
                return index === 0
                    ? kept
                    : {
                          ...kept,
                          id: pendingId(),
                          timesheetEnteredAt: null,
                          nonBillableEnteredAt: null,
                      };
            });

            try {
                await splitEntryMutation({
                    variables: {
                        id: entry.id,
                        from: from.toISOString(),
                        to: to.toISOString(),
                    },
                    optimisticResponse: { splitTimeEntry: pieces },
                    update: (cache, { data }) => {
                        for (const piece of data?.splitTimeEntry ?? []) {
                            addEntryToCache(cache, piece);
                        }
                    },
                });

                return true;
            } catch (error) {
                reportFailure("split the entry", error);

                return false;
            }
        },

        deleteEntry: async (entry: TimeEntryFieldsFragment) => {
            try {
                await deleteEntryMutation({
                    variables: { id: entry.id },
                    optimisticResponse: { deleteTimeEntry: true },
                    update: (cache) =>
                        removeFromCache(cache, "entries", entry),
                    // A meeting whose entry is gone can be added again, and
                    // only the server knows which meeting that was.
                    refetchQueries:
                        entry.kind === "MEETING"
                            ? [CalendarEventsDocument]
                            : [],
                });

                toast.add({ title: "Entry deleted", type: "success" });

                return true;
            } catch (error) {
                reportFailure("delete the entry", error);

                return false;
            }
        },
    };
}
