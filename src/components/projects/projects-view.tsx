"use client";

import { useState } from "react";
import { useQuery } from "@apollo/client/react";
import { formatDistanceToNowStrict } from "date-fns";
import {
    Archive,
    ArchiveRestore,
    CircleAlert,
    CircleDollarSign,
    MoreHorizontal,
    Pencil,
    Plus,
    Search,
    Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ProjectDialog } from "@/components/projects/project-dialog";
import { splitTaskLabel } from "@/components/projects/polaris-task-picker";
import { useProjectActions } from "@/components/projects/use-project-actions";
import {
    ClientsDocument,
    ProjectSummariesDocument,
    type ProjectFieldsFragment,
    type ProjectSummariesQuery,
} from "@/gql/graphql";
import { formatMinutesAsHours } from "@/lib/duration";
import { projectColor } from "@/lib/project-color";
import { cn } from "@/lib/utils";

type Summary = ProjectSummariesQuery["projectSummaries"][number];

type SortMode = "name" | "tracked" | "newest";

const SORT_OPTIONS: Array<{ value: SortMode; label: string }> = [
    { value: "name", label: "Name" },
    { value: "tracked", label: "Most tracked" },
    { value: "newest", label: "Newest" },
];

interface ClientGroup {
    id: string;
    name: string;
    summaries: Summary[];
    totalMinutes: number;
}

/** A live project with nowhere in Polaris for its work to go. */
function needsWorkTask(summary: Summary): boolean {
    return !summary.project.archived && !summary.project.polarisTask?.trim();
}

export function ProjectsView() {
    const [search, setSearch] = useState("");
    const [sort, setSort] = useState<SortMode>("name");
    const [showArchived, setShowArchived] = useState(false);
    const [onlyUnmapped, setOnlyUnmapped] = useState(false);

    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<ProjectFieldsFragment | null>(null);

    const summariesQuery = useQuery(ProjectSummariesDocument, {
        variables: { includeArchived: true },
    });

    const clientsQuery = useQuery(ClientsDocument);

    const { updateProject, deleteProject } = useProjectActions();

    const all = summariesQuery.data?.projectSummaries ?? [];

    const visible = all.filter((summary) => {
        if (!showArchived && summary.project.archived) {
            return false;
        }

        if (onlyUnmapped && !needsWorkTask(summary)) {
            return false;
        }

        return matchesSearch(summary, search);
    });

    const groups = groupByClient(visible, sort);

    const archivedCount = all.filter(
        (summary) => summary.project.archived,
    ).length;

    const unmappedCount = all.filter(needsWorkTask).length;

    const totalMinutes = visible.reduce(
        (total, summary) => total + summary.totalMinutes,
        0,
    );

    function handleEdit(project: ProjectFieldsFragment) {
        setEditing(project);
        setDialogOpen(true);
    }

    function handleNew() {
        setEditing(null);
        setDialogOpen(true);
    }

    return (
        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-5 py-6 lg:px-8">
            <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-semibold tracking-tight">
                        Projects
                    </h1>

                    <p className="mt-1 text-sm text-muted-foreground">
                        {visible.length}{" "}
                        {visible.length === 1 ? "project" : "projects"} ·{" "}
                        <span className="font-mono tabular-nums">
                            {formatMinutesAsHours(totalMinutes)} h
                        </span>{" "}
                        tracked
                    </p>
                </div>

                <Button type="button" onClick={handleNew} className="gap-1.5">
                    <Plus className="size-4" />
                    New project
                </Button>
            </header>

            <div className="mb-6 flex flex-wrap items-center gap-2">
                <div className="relative min-w-0 flex-1 sm:max-w-72">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />

                    <Input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search projects, clients or tasks"
                        aria-label="Search projects"
                        className="h-9 pl-9"
                    />
                </div>

                <SegmentedControl
                    label="Sort by"
                    options={SORT_OPTIONS}
                    value={sort}
                    onChange={setSort}
                />

                <div className="flex items-center gap-2 sm:ml-auto">
                    {unmappedCount > 0 && (
                        <Button
                            type="button"
                            variant={onlyUnmapped ? "secondary" : "outline"}
                            size="sm"
                            aria-pressed={onlyUnmapped}
                            onClick={() => setOnlyUnmapped((shown) => !shown)}
                            className="gap-1.5"
                        >
                            <CircleAlert className="size-3.5 text-amber-400" />
                            No Polaris task
                            <span className="text-muted-foreground">
                                {unmappedCount}
                            </span>
                        </Button>
                    )}

                    {archivedCount > 0 && (
                        <Button
                            type="button"
                            variant={showArchived ? "secondary" : "outline"}
                            size="sm"
                            aria-pressed={showArchived}
                            onClick={() => setShowArchived((shown) => !shown)}
                            className="gap-1.5"
                        >
                            <Archive className="size-3.5" />
                            Archived
                            <span className="text-muted-foreground">
                                {archivedCount}
                            </span>
                        </Button>
                    )}
                </div>
            </div>

            {summariesQuery.loading && !summariesQuery.data ? (
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-16 w-full rounded-xl" />
                    <Skeleton className="h-16 w-full rounded-xl" />
                    <Skeleton className="h-16 w-full rounded-xl" />
                </div>
            ) : groups.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border/70 px-6 py-16 text-center">
                    <p className="text-sm text-muted-foreground">
                        {search || onlyUnmapped
                            ? "No projects match."
                            : "No projects yet."}
                    </p>
                </div>
            ) : (
                <div className="flex flex-col gap-7">
                    {groups.map((group) => (
                        <section
                            key={group.id}
                            aria-labelledby={`client-${group.id}`}
                        >
                            <div className="mb-2 flex items-baseline justify-between gap-4 px-1">
                                <h2
                                    id={`client-${group.id}`}
                                    className="text-sm font-medium"
                                >
                                    {group.name}
                                    <span className="ml-2 font-normal text-muted-foreground">
                                        {group.summaries.length}
                                    </span>
                                </h2>

                                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                                    {formatMinutesAsHours(group.totalMinutes)} h
                                </span>
                            </div>

                            <ul className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border/70 bg-card">
                                {group.summaries.map((summary) => (
                                    <ProjectRow
                                        key={summary.project.id}
                                        summary={summary}
                                        onEdit={handleEdit}
                                        onToggleArchived={(project) =>
                                            void updateProject(project.id, {
                                                archived: !project.archived,
                                            })
                                        }
                                        onDelete={(project) =>
                                            void deleteProject(project.id)
                                        }
                                    />
                                ))}
                            </ul>
                        </section>
                    ))}
                </div>
            )}

            <ProjectDialog
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                clients={clientsQuery.data?.clients ?? []}
                project={editing}
            />
        </div>
    );
}

interface ProjectRowProps {
    summary: Summary;
    onEdit: (project: ProjectFieldsFragment) => void;
    onToggleArchived: (project: ProjectFieldsFragment) => void;
    onDelete: (project: ProjectFieldsFragment) => void;
}

function ProjectRow({
    summary,
    onEdit,
    onToggleArchived,
    onDelete,
}: ProjectRowProps) {
    const { project } = summary;
    const color = projectColor(project);
    const billable = project.defaultBillingType === "BILLABLE";

    return (
        <li
            // The whole row opens the project; the name is the keyboard's way
            // in, and the menu and chips stop the click from reaching here.
            onClick={() => onEdit(project)}
            className={cn(
                "grid cursor-pointer grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 gap-y-2.5 px-4 py-3 transition-colors hover:bg-muted/30 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)_auto_auto]",
                project.archived && "opacity-55",
            )}
        >
            <div className="min-w-0">
                <button
                    type="button"
                    onClick={(event) => {
                        event.stopPropagation();
                        onEdit(project);
                    }}
                    className="flex max-w-full items-center gap-2.5 text-left outline-none focus-visible:underline"
                >
                    <span
                        aria-hidden
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                    />

                    <span className="truncate font-medium">{project.name}</span>

                    {project.archived && (
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[0.625rem] uppercase tracking-wide text-muted-foreground">
                            Archived
                        </span>
                    )}
                </button>

                <p className="mt-1 flex items-center gap-1.5 pl-5 text-xs text-muted-foreground">
                    <span
                        className={cn(
                            "flex items-center gap-1",
                            billable && "text-emerald-400",
                        )}
                    >
                        <CircleDollarSign className="size-3" />
                        {billable ? "Billable" : "Non-billable"}
                    </span>
                    ·
                    <span className="tabular-nums">
                        {summary.entryCount}{" "}
                        {summary.entryCount === 1 ? "entry" : "entries"}
                    </span>
                </p>
            </div>

            <div className="col-span-3 row-start-2 min-w-0 pl-5 md:col-span-1 md:col-start-2 md:row-start-1 md:pl-0">
                <BucketChips project={project} onEdit={onEdit} />
            </div>

            <div className="text-right md:col-start-3">
                <span className="font-mono text-sm font-medium tabular-nums">
                    {formatMinutesAsHours(summary.totalMinutes)}
                    <span className="ml-0.5 text-xs text-muted-foreground">
                        h
                    </span>
                </span>

                <span className="block text-[0.6875rem] text-muted-foreground">
                    {summary.lastTrackedAt
                        ? formatDistanceToNowStrict(
                              new Date(summary.lastTrackedAt),
                              { addSuffix: true },
                          )
                        : "never"}
                </span>
            </div>

            <div onClick={(event) => event.stopPropagation()}>
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Actions for ${project.name}`}
                            />
                        }
                    >
                        <MoreHorizontal className="size-4" />
                    </DropdownMenuTrigger>

                    <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem onClick={() => onEdit(project)}>
                            <Pencil />
                            Edit
                        </DropdownMenuItem>

                        <DropdownMenuItem
                            onClick={() => onToggleArchived(project)}
                        >
                            {project.archived ? (
                                <>
                                    <ArchiveRestore />
                                    Unarchive
                                </>
                            ) : (
                                <>
                                    <Archive />
                                    Archive
                                </>
                            )}
                        </DropdownMenuItem>

                        <DropdownMenuSeparator />

                        <DropdownMenuItem
                            variant="destructive"
                            disabled={summary.entryCount > 0}
                            title={
                                summary.entryCount > 0
                                    ? "Archive instead - this project has tracked time"
                                    : undefined
                            }
                            onClick={() => onDelete(project)}
                        >
                            <Trash2 />
                            Delete
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </li>
    );
}

interface BucketChipsProps {
    project: ProjectFieldsFragment;
    onEdit: (project: ProjectFieldsFragment) => void;
}

/**
 * Where the project's time goes in Polaris, one chip per bucket. A missing
 * work task is the one that loses hours, so it is the one that stands out; a
 * missing meetings task only matters if there are meetings, and an unset
 * scrum task is the normal case.
 */
function BucketChips({ project, onEdit }: BucketChipsProps) {
    const buckets = [
        {
            kind: "Work",
            label: project.polarisTask,
            id: project.polarisTaskId,
        },
        {
            kind: "Meetings",
            label: project.polarisMeetingTask,
            id: project.polarisMeetingTaskId,
        },
        {
            kind: "Scrums",
            label: project.polarisScrumTask,
            id: project.polarisScrumTaskId,
        },
    ];

    function edit(event: React.MouseEvent) {
        event.stopPropagation();
        onEdit(project);
    }

    return (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {buckets.map((bucket) => {
                const label = bucket.label?.trim();

                if (label) {
                    const { code, name } = splitTaskLabel(label);

                    return (
                        <span
                            key={bucket.kind}
                            title={`${bucket.kind} go to ${label}${
                                bucket.id
                                    ? `, Replicon task ${bucket.id}`
                                    : ", matched by name"
                            }`}
                            className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-md border border-border/60 bg-background/40 px-2 text-xs"
                        >
                            <span className="text-[0.625rem] font-medium uppercase tracking-wide text-muted-foreground">
                                {bucket.kind}
                            </span>

                            {code && (
                                <span className="font-mono text-[0.6875rem] text-muted-foreground">
                                    {code}
                                </span>
                            )}

                            <span className="truncate">{name}</span>
                        </span>
                    );
                }

                if (bucket.kind === "Scrums" || project.archived) {
                    return null;
                }

                return (
                    <button
                        key={bucket.kind}
                        type="button"
                        onClick={edit}
                        className={cn(
                            "inline-flex h-6 items-center gap-1 rounded-md border border-dashed px-2 text-xs transition-colors",
                            bucket.kind === "Work"
                                ? "border-amber-500/50 text-amber-300 hover:bg-amber-500/10"
                                : "border-border text-muted-foreground hover:text-foreground",
                        )}
                    >
                        <Plus className="size-3" />
                        {bucket.kind === "Work"
                            ? "Polaris task"
                            : bucket.kind}
                    </button>
                );
            })}
        </div>
    );
}

interface SegmentedControlProps<T extends string> {
    label: string;
    options: Array<{ value: T; label: string }>;
    value: T;
    onChange: (value: T) => void;
}

function SegmentedControl<T extends string>({
    label,
    options,
    value,
    onChange,
}: SegmentedControlProps<T>) {
    return (
        <div className="flex items-center gap-2">
            <span className="hidden text-xs text-muted-foreground sm:inline">
                {label}
            </span>

            <div
                role="radiogroup"
                aria-label={label}
                className="inline-flex rounded-md border border-input p-0.5"
            >
                {options.map((option) => (
                    <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={option.value === value}
                        onClick={() => onChange(option.value)}
                        className={cn(
                            "h-7 rounded-[6px] px-2.5 text-xs font-medium transition-colors",
                            option.value === value
                                ? "bg-secondary text-secondary-foreground"
                                : "text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {option.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

function matchesSearch(summary: Summary, search: string): boolean {
    const term = search.trim().toLowerCase();

    if (!term) {
        return true;
    }

    const { project } = summary;

    const haystack = [
        project.name,
        project.client.name,
        project.client.shortName ?? "",
        project.polarisTask ?? "",
        project.polarisMeetingTask ?? "",
        project.polarisScrumTask ?? "",
    ]
        .join(" ")
        .toLowerCase();

    return haystack.includes(term);
}

function compareSummaries(a: Summary, b: Summary, mode: SortMode): number {
    if (mode === "tracked") {
        return b.totalMinutes - a.totalMinutes;
    }

    if (mode === "newest") {
        return (
            new Date(b.project.createdAt).getTime() -
            new Date(a.project.createdAt).getTime()
        );
    }

    return a.project.name.localeCompare(b.project.name);
}

/**
 * Projects under their client, which is how they are thought of - "the
 * Gardner ones" - and how Polaris lists them. The sort orders both levels:
 * clients by their own total or newest project, projects within each.
 */
function groupByClient(summaries: Summary[], mode: SortMode): ClientGroup[] {
    const groups = new Map<string, ClientGroup>();

    for (const summary of summaries) {
        const { client } = summary.project;
        let group = groups.get(client.id);

        if (!group) {
            group = {
                id: client.id,
                name: client.name,
                summaries: [],
                totalMinutes: 0,
            };

            groups.set(client.id, group);
        }

        group.summaries.push(summary);
        group.totalMinutes += summary.totalMinutes;
    }

    const list = [...groups.values()];

    for (const group of list) {
        group.summaries.sort((a, b) => compareSummaries(a, b, mode));
    }

    return list.sort((a, b) => {
        if (mode === "tracked") {
            return b.totalMinutes - a.totalMinutes;
        }

        if (mode === "newest") {
            // Already sorted newest first within the group.
            return compareSummaries(a.summaries[0], b.summaries[0], mode);
        }

        return a.name.localeCompare(b.name);
    });
}
