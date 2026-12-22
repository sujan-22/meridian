"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApolloClient, useMutation, useQuery } from "@apollo/client/react";
import {
    addWeeks,
    eachDayOfInterval,
    format,
    getISOWeek,
    isSameMonth,
    isWeekend,
    startOfDay,
} from "date-fns";
import {
    ChevronLeft,
    ChevronRight,
    Minus,
    Plus,
    Settings2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { useViewerId } from "@/components/layout/viewer";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { EntryDialog, type EntryDraft } from "@/components/timer/entry-dialog";
import { useEntryActions } from "@/components/timer/use-entry-actions";
import { CalendarReconnect } from "@/components/week/calendar-reconnect";
import { WeekCalendar, ZOOM_LEVELS } from "@/components/week/week-calendar";
import { useToday } from "@/hooks/use-clock";
import { usePreferences, useSavePreferences } from "@/hooks/use-preferences";
import {
    CalendarEventsDocument,
    CalendarStatusDocument,
    DismissCalendarEventDocument,
    EntriesDocument,
    PreferencesDocument,
    ProjectsDocument,
    PromoteCalendarEventDocument,
    SyncCalendarDocument,
    type CalendarEventFieldsFragment,
    type TimeEntryFieldsFragment,
} from "@/gql/graphql";
import { weekRange, type WeekStartsOn } from "@/lib/dates";
import { entryBilledMinutes, formatMinutesAsHours } from "@/lib/duration";
import {
    addEntryToCache,
    isPendingId,
    pendingId,
    removeFromCache,
} from "@/lib/entry-cache";
import { rememberLastWeek, restoreLastWeek } from "@/lib/last-week";
import { newEntry } from "@/lib/optimistic-entry";
import { detectProjectId } from "@/lib/parse-entry";
import { canSplitAround } from "@/lib/split-entry";
import { cn } from "@/lib/utils";

export function WeekView() {
    const today = useToday();
    const { preferences } = usePreferences();
    const client = useApolloClient();
    const viewerId = useViewerId();

    // After hydration rather than during it: the server drew this page
    // knowing nothing, and the first client render has to agree with it.
    useLayoutEffect(() => {
        if (viewerId) {
            restoreLastWeek(client, viewerId);
        }
    }, [client, viewerId]);

    const [weekOffset, setWeekOffset] = useState(0);
    const [settingsOpen, setSettingsOpen] = useState(false);

    // Zoom is stored rather than local state, so it survives a refresh.
    const { save: savePreferences } = useSavePreferences();

    const zoom = clampZoom(preferences.calendarZoom);

    const changeZoom = (next: number) => {
        savePreferences({ calendarZoom: clampZoom(next) }).catch(
            (error: unknown) => reportFailure("save the zoom", error),
        );
    };

    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<TimeEntryFieldsFragment | null>(
        null,
    );
    const [dialogDay, setDialogDay] = useState<Date | null>(null);
    const [prefill, setPrefill] = useState<Partial<EntryDraft> | null>(null);

    const anchor = today ? addWeeks(today, weekOffset) : null;

    const range = anchor
        ? weekRange(anchor, preferences.weekStartsOn as WeekStartsOn)
        : null;

    const projectsQuery = useQuery(ProjectsDocument);

    const entriesQuery = useQuery(EntriesDocument, {
        variables: range
            ? { from: range.from.toISOString(), to: range.to.toISOString() }
            : { from: "", to: "" },
        skip: !range,
    });

    const { updateEntry, deleteEntry, splitEntry } = useEntryActions();

    const calendarStatus = useQuery(CalendarStatusDocument);

    const calendarQuery = useQuery(CalendarEventsDocument, {
        variables: range
            ? { from: range.from.toISOString(), to: range.to.toISOString() }
            : { from: "", to: "" },
        skip: !range,
    });

    const rangeVariables = range
        ? { from: range.from.toISOString(), to: range.to.toISOString() }
        : { from: "", to: "" };

    // What is on screen for the current week is what the next visit opens
    // with. An entry still waiting for its id is not worth remembering.
    const entriesData = entriesQuery.data;
    const eventsData = calendarQuery.data;
    const projectsData = projectsQuery.data;
    const { from: rangeFrom, to: rangeTo } = rangeVariables;

    useEffect(() => {
        const stored = client.readQuery({ query: PreferencesDocument });

        if (
            weekOffset !== 0 ||
            !viewerId ||
            !stored ||
            !entriesData ||
            !eventsData ||
            !projectsData ||
            entriesData.entries.some((entry) => isPendingId(entry.id))
        ) {
            return;
        }

        rememberLastWeek({
            owner: viewerId,
            range: { from: rangeFrom, to: rangeTo },
            preferences: stored,
            projects: projectsData,
            entries: entriesData,
            events: eventsData,
        });
    }, [
        client,
        viewerId,
        weekOffset,
        rangeFrom,
        rangeTo,
        // Read from the cache above, but this is what says it has changed.
        preferences,
        entriesData,
        eventsData,
        projectsData,
    ]);

    // Once this week is on screen, the weeks either side are loaded into the
    // cache in the background, so paging forward or back draws immediately
    // instead of waiting on the server. Keyed on a string rather than the
    // range itself, which is a new object on every render.
    const loadedWeek = entriesQuery.data ? range?.from.toISOString() : null;
    const weekStartsOn = preferences.weekStartsOn as WeekStartsOn;

    useEffect(() => {
        if (!loadedWeek) {
            return;
        }

        for (const offset of [-1, 1]) {
            const neighbour = weekRange(
                addWeeks(new Date(loadedWeek), offset),
                weekStartsOn,
            );

            const variables = {
                from: neighbour.from.toISOString(),
                to: neighbour.to.toISOString(),
            };

            // Cache-first: a week already loaded costs nothing. A failure is
            // harmless - the week simply loads when it is opened.
            void client
                .query({ query: EntriesDocument, variables })
                .catch(() => undefined);
            void client
                .query({ query: CalendarEventsDocument, variables })
                .catch(() => undefined);
        }
    }, [client, loadedWeek, weekStartsOn]);

    // Nothing awaits a refetch any more. Waiting for one only delayed what was
    // already on screen; the lane and the grid update when the data arrives.
    const [syncCalendar] = useMutation(SyncCalendarDocument);

    const [promoteEvent] = useMutation(PromoteCalendarEventDocument);
    const [dismissEvent] = useMutation(DismissCalendarEventDocument);

    /**
     * There is no background worker, so opening a week is what makes its
     * calendar current - and what gives finished meetings the chance to
     * promote themselves. Synced once per week viewed, not on every render.
     */
    const syncedRanges = useRef(new Set<string>());
    const connected = calendarStatus.data?.calendarStatus.googleLinked;

    // Held separately so the effect can depend on the functions rather than on
    // the query objects, which are new on every render.
    const refetchCalendarEvents = calendarQuery.refetch;
    const refetchEntries = entriesQuery.refetch;
    const refetchCalendarStatus = calendarStatus.refetch;

    useEffect(() => {
        if (!range || !connected) {
            return;
        }

        const key = range.from.toISOString();

        if (syncedRanges.current.has(key)) {
            return;
        }

        syncedRanges.current.add(key);

        void syncCalendar({
            variables: {
                from: range.from.toISOString(),
                to: range.to.toISOString(),
            },
        })
            .then((result) => {
                const sync = result.data?.syncCalendar;

                if (!sync) {
                    return;
                }

                // The sync reports an expired grant rather than throwing, so
                // the status query is what the banner reads; refresh it.
                if (sync.needsReconnect) {
                    void refetchCalendarStatus();

                    return;
                }

                // Only what the sync could have changed is reloaded. Reading
                // the calendar does not touch tracked entries unless a
                // meeting was promoted, and usually none is.
                void refetchCalendarEvents();

                if (sync.autoPromoted > 0) {
                    void refetchEntries();
                }
            })
            .catch(() => {
                // A calendar that will not load must not break the week; the
                // lane simply stays empty and Settings explains why.
                syncedRanges.current.delete(key);
            });
    }, [
        range,
        connected,
        syncCalendar,
        refetchCalendarEvents,
        refetchEntries,
        refetchCalendarStatus,
    ]);

    const needsReconnect =
        calendarStatus.data?.calendarStatus.needsReconnect ?? false;

    const eventsByDay = new Map<string, CalendarEventFieldsFragment[]>();

    for (const event of calendarQuery.data?.calendarEvents ?? []) {
        const key = new Date(event.startsAt).toDateString();

        eventsByDay.set(key, [...(eventsByDay.get(key) ?? []), event]);
    }

    const projects = projectsQuery.data?.projects ?? [];
    const entries = entriesQuery.data?.entries ?? [];

    // The query always covers the whole week so totals stay honest; only the
    // columns are hidden when weekends are switched off.
    const allDays = range
        ? eachDayOfInterval({ start: range.from, end: range.to })
        : [];

    const days = preferences.showWeekend
        ? allDays
        : allDays.filter((day) => !isWeekend(day));

    const entriesByDay = new Map<string, TimeEntryFieldsFragment[]>();

    for (const day of allDays) {
        entriesByDay.set(day.toDateString(), []);
    }

    for (const entry of entries) {
        const key = startOfDay(new Date(entry.startedAt)).toDateString();

        entriesByDay.get(key)?.push(entry);
    }

    const dailyTarget = preferences.dailyTargetMinutes;

    const trackedMinutes = days.reduce(
        (total, day) =>
            total +
            (entriesByDay.get(day.toDateString()) ?? []).reduce(
                (dayTotal, entry) => dayTotal + entryBilledMinutes(entry),
                0,
            ),
        0,
    );

    function openEntry(entry: TimeEntryFieldsFragment) {
        setEditing(entry);
        setPrefill(null);
        setDialogDay(startOfDay(new Date(entry.startedAt)));
        setDialogOpen(true);
    }

    /** The work a meeting sits on top of, and could be split around. */
    function workUnder(from: Date, to: Date): TimeEntryFieldsFragment[] {
        // Read when asked rather than from this render: the offer to split
        // stays up for a while, and the week can change underneath it.
        const week = client.readQuery({
            query: EntriesDocument,
            variables: rangeVariables,
        });

        return (week?.entries ?? []).filter(
            (entry) =>
                entry.kind === "WORK" &&
                !isPendingId(entry.id) &&
                canSplitAround(entry, from, to),
        );
    }

    function splitAround(from: Date, to: Date) {
        for (const entry of workUnder(from, to)) {
            void splitEntry(entry, from, to);
        }
    }

    /**
     * Adds a meeting to the day, drawn straight away.
     *
     * The project is guessed exactly as the server will choose it: the one the
     * title names, or the default from Settings. With neither there is nothing
     * to draw, and the server's refusal says what to do about it.
     *
     * Work already logged across the meeting is left alone, since the hour may
     * really have held both - but the offer to split it is made, because doing
     * that by hand means shortening one entry and retyping another.
     */
    async function acceptMeeting(event: CalendarEventFieldsFragment) {
        const projectId =
            detectProjectId(
                event.title,
                projects.map(({ id, name }) => ({ id, name })),
            ) ?? calendarStatus.data?.calendarStatus.defaultProjectId;

        const project = projects.find(({ id }) => id === projectId);

        try {
            await promoteEvent({
                variables: { id: event.id },
                optimisticResponse: project && {
                    promoteCalendarEvent: newEntry(
                        pendingId(),
                        {
                            projectId: project.id,
                            description: event.title,
                            billingType: "NON_BILLABLE",
                            kind: "MEETING",
                            startedAt: event.startsAt,
                            endedAt: event.endsAt,
                        },
                        project,
                    ),
                },
                update: (cache, { data }) => {
                    if (!data) {
                        return;
                    }

                    addEntryToCache(cache, data.promoteCalendarEvent);

                    cache.modify({
                        id: cache.identify(event),
                        fields: { isPromoted: () => true },
                    });
                },
            });
        } catch (error) {
            reportFailure("add that meeting", error);

            return;
        }

        const from = new Date(event.startsAt);
        const to = new Date(event.endsAt);

        if (workUnder(from, to).length === 0) {
            return;
        }

        const offer = toast.add({
            title: "Added on top of other work",
            description: "That time now counts twice.",
            type: "info",
            timeout: 12_000,
            actionProps: {
                children: "Split around it",
                onClick: () => {
                    toast.close(offer);
                    splitAround(from, to);
                },
            },
        });
    }

    function hideMeeting(event: CalendarEventFieldsFragment) {
        dismissEvent({
            variables: { id: event.id },
            optimisticResponse: { dismissCalendarEvent: true },
            update: (cache) => removeFromCache(cache, "calendarEvents", event),
        }).catch((error: unknown) => reportFailure("hide that meeting", error));
    }

    const toTime = (minute: number) =>
        `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(
            minute % 60,
        ).padStart(2, "0")}`;

    /** Clicking empty grid opens Add, pre-filled with the slot that was hit. */
    function openSlot(day: Date, minuteOfDay: number) {
        openRange(day, minuteOfDay, minuteOfDay + 60);
    }

    /** Sweeping out a range opens Add for exactly what was drawn. */
    function openRange(day: Date, startMinute: number, endMinute: number) {
        setEditing(null);
        setDialogDay(day);
        setPrefill({
            startTime: toTime(startMinute),
            endTime: toTime(endMinute),
        });
        setDialogOpen(true);
    }

    /** Copies land on the same slot as the original, ready to be adjusted. */
    function duplicateEntry(entry: TimeEntryFieldsFragment) {
        const day = startOfDay(new Date(entry.startedAt));
        const started = new Date(entry.startedAt);

        const startMinute = started.getHours() * 60 + started.getMinutes();

        setEditing(null);
        setDialogDay(day);
        setPrefill({
            description: entry.description,
            projectId: entry.project.id,
            ticketNumber: entry.ticketNumber ?? "",
            billingType: entry.billingType,
            kind: entry.kind,
            unbillablePercent: entry.unbillablePercent,
            startTime: toTime(startMinute),
            endTime: toTime(startMinute + entryBilledMinutes(entry)),
        });
        setDialogOpen(true);
    }

    return (
        <div className="flex w-full flex-1 flex-col px-5 py-4 lg:px-8 2xl:px-10">
            <header className="mb-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
                <div className="min-w-0">
                    <p className="text-[0.6875rem] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                        {anchor ? `Week ${getISOWeek(anchor)}` : "Week"}
                    </p>

                    <h1 className="mt-1 h-8 text-2xl font-semibold tracking-tight">
                        {range ? (
                            formatRange(range.from, range.to)
                        ) : (
                            <Skeleton className="h-7 w-56" />
                        )}
                    </h1>
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                    <WeekTotal
                        trackedMinutes={trackedMinutes}
                        targetMinutes={preferences.weeklyTargetMinutes}
                    />

                    <div className="flex items-center gap-2">
                        {/* Each set of controls is one object, so they read
                            as three groups rather than seven buttons. */}
                        <div className="flex items-center rounded-lg border border-border bg-card p-0.5">
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Previous week"
                                onClick={() =>
                                    setWeekOffset((week) => week - 1)
                                }
                            >
                                <ChevronLeft />
                            </Button>

                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className={cn(
                                    "px-2.5",
                                    weekOffset === 0 &&
                                        "text-muted-foreground",
                                )}
                                onClick={() => setWeekOffset(0)}
                            >
                                This week
                            </Button>

                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Next week"
                                onClick={() =>
                                    setWeekOffset((week) => week + 1)
                                }
                            >
                                <ChevronRight />
                            </Button>
                        </div>

                        <div className="flex items-center rounded-lg border border-border bg-card p-0.5">
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Zoom out"
                                disabled={zoom === 0}
                                onClick={() => changeZoom(zoom - 1)}
                            >
                                <Minus />
                            </Button>

                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Zoom in"
                                disabled={zoom === ZOOM_LEVELS.length - 1}
                                onClick={() => changeZoom(zoom + 1)}
                            >
                                <Plus />
                            </Button>
                        </div>

                        <div className="flex items-center rounded-lg border border-border bg-card p-0.5">
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Week settings"
                                onClick={() => setSettingsOpen(true)}
                            >
                                <Settings2 />
                            </Button>
                        </div>
                    </div>
                </div>
            </header>

            {needsReconnect && <CalendarReconnect />}

            {/* Only while there is no answer at all. An empty week is still an
                answer, and with background refreshes "empty and loading" means
                an empty week being re-checked - not one still to arrive. */}
            {entriesQuery.loading && !entriesQuery.data ? (
                <Skeleton className="h-96 w-full rounded-xl" />
            ) : (
                today &&
                days.length > 0 && (
                    <WeekCalendar
                        days={days}
                        dailyTargetMinutes={dailyTarget}
                        eventsByDay={eventsByDay}
                        onPromoteEvent={(event) => void acceptMeeting(event)}
                        onDismissEvent={hideMeeting}
                        entriesByDay={entriesByDay}
                        hourHeight={ZOOM_LEVELS[zoom].hourHeight}
                        tickMinutes={ZOOM_LEVELS[zoom].tickMinutes}
                        today={today}
                        dayStartHour={preferences.dayStartHour}
                        dayEndHour={preferences.dayEndHour}
                        onEditEntry={openEntry}
                        onDuplicateEntry={duplicateEntry}
                        onDeleteEntry={(entry) => void deleteEntry(entry)}
                        canSplitAround={(meeting) =>
                            meeting.kind === "MEETING" &&
                            meeting.endedAt != null &&
                            workUnder(
                                new Date(meeting.startedAt),
                                new Date(meeting.endedAt),
                            ).length > 0
                        }
                        onSplitAround={(meeting) => {
                            if (meeting.endedAt) {
                                splitAround(
                                    new Date(meeting.startedAt),
                                    new Date(meeting.endedAt),
                                );
                            }
                        }}
                        onSelectSlot={openSlot}
                        onSelectRange={openRange}
                        onMoveEntry={(entry, startedAt, endedAt) =>
                            void updateEntry(entry, {
                                startedAt: startedAt.toISOString(),
                                endedAt: endedAt.toISOString(),
                            })
                        }
                    />
                )
            )}

            {dialogDay && (
                <EntryDialog
                    open={dialogOpen}
                    onOpenChange={setDialogOpen}
                    projects={projects}
                    day={dialogDay}
                    entry={editing}
                    initial={prefill}
                    onReopen={(draft) => {
                        // Held from when the form was sent, so this is the
                        // entry and day it was about, not whatever has been
                        // opened since.
                        setEditing(editing);
                        setDialogDay(dialogDay);
                        setPrefill(draft);
                        setDialogOpen(true);
                    }}
                />
            )}

            <SettingsDialog
                open={settingsOpen}
                onOpenChange={setSettingsOpen}
            />
        </div>
    );
}

interface WeekTotalProps {
    trackedMinutes: number;
    targetMinutes: number;
}

function WeekTotal({ trackedMinutes, targetMinutes }: WeekTotalProps) {
    const complete = trackedMinutes >= targetMinutes;

    const progress =
        targetMinutes === 0
            ? 0
            : Math.min(100, (trackedMinutes / targetMinutes) * 100);

    return (
        <div role="group" aria-label="Week total" className="w-48">
            <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono text-xl font-medium tabular-nums">
                    {formatMinutesAsHours(trackedMinutes)}
                </span>

                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    of {formatMinutesAsHours(targetMinutes)} h
                </span>
            </div>

            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-foreground/[0.08]">
                <div
                    className={cn(
                        "h-full rounded-full transition-[width] duration-500",
                        complete ? "bg-emerald-400" : "bg-foreground/60",
                    )}
                    style={{ width: `${progress}%` }}
                />
            </div>
        </div>
    );
}

function reportFailure(action: string, error: unknown) {
    toast.add({
        title: `Could not ${action}`,
        description: error instanceof Error ? error.message : undefined,
        type: "error",
    });
}

function clampZoom(level: number): number {
    return Math.min(ZOOM_LEVELS.length - 1, Math.max(0, level));
}

function formatRange(from: Date, to: Date): string {
    return isSameMonth(from, to)
        ? `${format(from, "d")} – ${format(to, "d MMMM yyyy")}`
        : `${format(from, "d MMM")} – ${format(to, "d MMM yyyy")}`;
}
