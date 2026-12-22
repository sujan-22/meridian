"use client";

import { useState } from "react";
import { ChevronsUpDown, Link2, PenLine, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    Command,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandSeparator,
} from "@/components/ui/command";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import { belongsToClient, norm } from "@/lib/replicon-tasks";
import { cn } from "@/lib/utils";

export interface PolarisTaskOption {
    id: string;
    label: string;
    projectName?: string | null;
    clientName?: string | null;
}

/** A bucket as the form holds it: the label, and Replicon's id if picked. */
export interface BucketValue {
    label: string;
    id: string | null;
}

export type BucketKind = "work" | "meeting" | "scrum";

/** "1500 - Ongoing Support" -> code "1500", name "Ongoing Support". */
export function splitTaskLabel(label: string): {
    code: string | null;
    name: string;
} {
    const match = /^\s*([A-Z]*\d[\w.]*)\s*-\s*(.+)$/i.exec(label);

    return match
        ? { code: match[1], name: match[2].trim() }
        : { code: null, name: label.trim() };
}

const LOOKS_LIKE = {
    scrum: /\b(scrums?|stand-? ?ups?|sprints?|retros?)\b/i,
    meeting: /\b(meetings?|scrums?|forums?|stand-? ?ups?|syncs?|huddles?)\b/i,
} as const;

/** Tasks that look like what this bucket is for come first. */
function fit(task: PolarisTaskOption, kind: BucketKind): number {
    if (kind === "work") {
        return LOOKS_LIKE.meeting.test(task.label) ? 1 : 0;
    }

    return LOOKS_LIKE[kind].test(task.label) ? 0 : 1;
}

/**
 * How many words a task shares with the project's own name - "CC - Meetings"
 * and "3830 - CC - Internal Meetings" share two, "3110 - Company Forum" none -
 * which is what tells apart tasks that are all the client's and all look
 * like meetings.
 */
function overlap(task: PolarisTaskOption, words: ReadonlySet<string>): number {
    const own = new Set(
        norm(`${task.label} ${task.projectName ?? ""}`).split(" "),
    );

    let shared = 0;

    for (const word of words) {
        if (own.has(word)) {
            shared += 1;
        }
    }

    return shared;
}

interface PolarisTaskPickerProps {
    value: BucketValue;
    onChange: (value: BucketValue) => void;
    tasks: readonly PolarisTaskOption[];
    /** Whose tasks go to the top. */
    client: { name: string; shortName?: string | null } | null;
    kind: BucketKind;
    /** The project's name, to rank its likeliest tasks first. */
    projectName?: string;
    placeholder: string;
    "aria-label": string;
}

/**
 * Picks one of the Polaris tasks Meridian has seen on a timesheet, which
 * records Replicon's id alongside the label - the one thing a fill can place
 * without guessing. Typing a label is still allowed, for a task the timesheet
 * hasn't shown yet; that one is matched by name when the fill runs.
 */
export function PolarisTaskPicker({
    value,
    onChange,
    tasks,
    client,
    kind,
    projectName = "",
    placeholder,
    "aria-label": ariaLabel,
}: PolarisTaskPickerProps) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");

    const words = new Set(
        norm(projectName)
            .split(" ")
            .filter((word) => word.length >= 2),
    );
    const ordered = [...tasks].sort(
        (a, b) =>
            fit(a, kind) - fit(b, kind) ||
            overlap(b, words) - overlap(a, words) ||
            a.label.localeCompare(b.label),
    );
    const mine = client
        ? ordered.filter((task) =>
              belongsToClient(
                  {
                      clientName: task.clientName ?? null,
                      projectName: task.projectName ?? null,
                      label: task.label,
                  },
                  client,
              ),
          )
        : [];
    const others = ordered.filter((task) => !mine.includes(task));

    const typed = search.trim();
    const typedIsKnown = tasks.some(
        (task) => task.label.toLowerCase() === typed.toLowerCase(),
    );

    function choose(next: BucketValue) {
        onChange(next);
        setOpen(false);
        setSearch("");
    }

    const shown = splitTaskLabel(value.label);

    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                setOpen(next);

                if (!next) {
                    setSearch("");
                }
            }}
        >
            <PopoverTrigger
                render={
                    <Button
                        type="button"
                        variant="outline"
                        aria-label={ariaLabel}
                        className="h-10 w-full justify-between gap-2 px-3 font-normal"
                    />
                }
            >
                {value.label ? (
                    <span className="flex min-w-0 items-center gap-2">
                        {shown.code && (
                            <span className="shrink-0 font-mono text-xs text-muted-foreground">
                                {shown.code}
                            </span>
                        )}

                        <span className="truncate">{shown.name}</span>

                        {value.id && (
                            <Link2
                                aria-label="Linked to Replicon's task"
                                className="size-3.5 shrink-0 text-emerald-400"
                            />
                        )}
                    </span>
                ) : (
                    <span className="truncate text-muted-foreground">
                        {placeholder}
                    </span>
                )}

                <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" />
            </PopoverTrigger>

            <PopoverContent
                align="start"
                className="w-(--anchor-width) min-w-80 gap-0 p-0"
            >
                <Command loop>
                    <CommandInput
                        value={search}
                        onValueChange={setSearch}
                        placeholder="Search or type a task"
                    />

                    <CommandList className="max-h-80">
                        {mine.length > 0 && (
                            <CommandGroup heading={client?.name}>
                                {mine.map((task) => (
                                    <TaskItem
                                        key={task.id}
                                        task={task}
                                        selected={value.id === task.id}
                                        onSelect={() =>
                                            choose({
                                                label: task.label,
                                                id: task.id,
                                            })
                                        }
                                    />
                                ))}
                            </CommandGroup>
                        )}

                        {others.length > 0 && (
                            <CommandGroup
                                heading={
                                    mine.length > 0
                                        ? "Other clients"
                                        : "Seen in Polaris"
                                }
                            >
                                {others.map((task) => (
                                    <TaskItem
                                        key={task.id}
                                        task={task}
                                        showClient
                                        selected={value.id === task.id}
                                        onSelect={() =>
                                            choose({
                                                label: task.label,
                                                id: task.id,
                                            })
                                        }
                                    />
                                ))}
                            </CommandGroup>
                        )}

                        {((typed && !typedIsKnown) || value.label) && (
                            <>
                                {tasks.length > 0 && <CommandSeparator />}

                                <CommandGroup forceMount>
                                    {typed && !typedIsKnown && (
                                        <CommandItem
                                            forceMount
                                            value="__typed__"
                                            onSelect={() =>
                                                choose({
                                                    label: typed,
                                                    id: null,
                                                })
                                            }
                                        >
                                            <PenLine />
                                            <span className="truncate">
                                                Use “{typed}”
                                            </span>
                                        </CommandItem>
                                    )}

                                    {value.label && !typed && (
                                        <CommandItem
                                            forceMount
                                            value="__clear__"
                                            onSelect={() =>
                                                choose({ label: "", id: null })
                                            }
                                            className="text-muted-foreground"
                                        >
                                            <X />
                                            Clear
                                        </CommandItem>
                                    )}
                                </CommandGroup>
                            </>
                        )}
                    </CommandList>

                    {tasks.length === 0 && (
                        <p className="border-t border-border/60 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                            Meridian learns Polaris&apos;s tasks each time the
                            fill button reads a week. Until then, type the task
                            exactly as Polaris shows it.
                        </p>
                    )}
                </Command>
            </PopoverContent>
        </Popover>
    );
}

interface TaskItemProps {
    task: PolarisTaskOption;
    selected: boolean;
    showClient?: boolean;
    onSelect: () => void;
}

function TaskItem({ task, selected, showClient = false, onSelect }: TaskItemProps) {
    const { code, name } = splitTaskLabel(task.label);

    return (
        <CommandItem
            value={task.id}
            keywords={[
                task.label,
                task.projectName ?? "",
                task.clientName ?? "",
            ]}
            data-checked={selected}
            onSelect={onSelect}
            className="items-start"
        >
            <span className="w-12 shrink-0 pt-px font-mono text-xs text-muted-foreground">
                {code ?? "—"}
            </span>

            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{name}</span>

                <span
                    className={cn(
                        "truncate text-xs text-muted-foreground",
                        !task.projectName && !showClient && "hidden",
                    )}
                >
                    {[showClient ? task.clientName : null, task.projectName]
                        .filter(Boolean)
                        .join(" · ")}
                </span>
            </span>
        </CommandItem>
    );
}
