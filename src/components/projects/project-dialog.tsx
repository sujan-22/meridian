"use client";

import { useState } from "react";
import { useQuery } from "@apollo/client/react";
import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { ColorPicker } from "@/components/projects/color-picker";
import {
    PolarisTaskPicker,
    type BucketKind,
    type BucketValue,
    type PolarisTaskOption,
} from "@/components/projects/polaris-task-picker";
import { useProjectActions } from "@/components/projects/use-project-actions";
import {
    PolarisTasksDocument,
    type BillingType,
    type ProjectFieldsFragment,
} from "@/gql/graphql";
import { PROJECT_COLOR_PALETTE, projectColor } from "@/lib/project-color";

export interface SelectableClient {
    id: string;
    name: string;
    shortName?: string | null;
}

interface ProjectDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    clients: readonly SelectableClient[];
    /** Omit to create a new project. */
    project?: ProjectFieldsFragment | null;
}

const BILLING_OPTIONS = [
    { label: "Billable", value: "BILLABLE" },
    { label: "Non-billable", value: "NON_BILLABLE" },
] as const;

export function ProjectDialog({
    open,
    onOpenChange,
    clients,
    project,
}: ProjectDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
                <ProjectForm
                    key={project?.id ?? "new"}
                    clients={clients}
                    project={project}
                    onDone={() => onOpenChange(false)}
                />
            </DialogContent>
        </Dialog>
    );
}

const BUCKETS: ReadonlyArray<{
    kind: BucketKind;
    label: string;
    placeholder: string;
    hint: string;
}> = [
    {
        kind: "work",
        label: "Work",
        placeholder: "Not set",
        hint: "Everything on this project that isn't a meeting.",
    },
    {
        kind: "meeting",
        label: "Meetings",
        placeholder: "Not set",
        hint: "Left empty, meetings stay out of the fill rather than landing in the work task.",
    },
    {
        kind: "scrum",
        label: "Scrums",
        placeholder: "Same as meetings",
        hint: "Meetings named scrum, stand-up, daily, sprint, retro or refinement. Left empty, they go with meetings.",
    },
];

function bucketOf(
    project: ProjectFieldsFragment | null | undefined,
    kind: BucketKind,
): BucketValue {
    if (!project) {
        return { label: "", id: null };
    }

    const [label, id] = {
        work: [project.polarisTask, project.polarisTaskId],
        meeting: [project.polarisMeetingTask, project.polarisMeetingTaskId],
        scrum: [project.polarisScrumTask, project.polarisScrumTaskId],
    }[kind];

    return { label: label ?? "", id: id ?? null };
}

interface ProjectFormProps {
    clients: readonly SelectableClient[];
    project?: ProjectFieldsFragment | null;
    onDone: () => void;
}

function ProjectForm({ clients, project, onDone }: ProjectFormProps) {
    const editing = Boolean(project);

    const [name, setName] = useState(project?.name ?? "");
    const [clientId, setClientId] = useState<string | null>(
        project?.client.id ?? clients[0]?.id ?? null,
    );
    const [color, setColor] = useState<string>(
        project
            ? projectColor(project)
            : PROJECT_COLOR_PALETTE[
                  // Vary the default so consecutive new projects differ.
                  clients.length % PROJECT_COLOR_PALETTE.length
              ].value,
    );
    const [billingType, setBillingType] = useState<BillingType>(
        project?.defaultBillingType ?? "BILLABLE",
    );
    const [buckets, setBuckets] = useState<Record<BucketKind, BucketValue>>(
        () => ({
            work: bucketOf(project, "work"),
            meeting: bucketOf(project, "meeting"),
            scrum: bucketOf(project, "scrum"),
        }),
    );

    const [newClientName, setNewClientName] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const { createProject, updateProject, createClient, pending } =
        useProjectActions();

    const tasksQuery = useQuery(PolarisTasksDocument, {
        fetchPolicy: "cache-and-network",
    });
    const tasks: PolarisTaskOption[] = tasksQuery.data?.polarisTasks ?? [];

    const client =
        newClientName !== null
            ? newClientName.trim()
                ? { name: newClientName.trim() }
                : null
            : (clients.find((candidate) => candidate.id === clientId) ?? null);

    async function handleSubmit(event: React.FormEvent) {
        event.preventDefault();
        setError(null);

        if (!name.trim()) {
            setError("A project name is required");

            return;
        }

        let targetClientId = clientId;

        // A brand new client is created first so the project has something to
        // belong to; if that fails the project is not created either.
        if (newClientName !== null) {
            if (!newClientName.trim()) {
                setError("Enter a name for the new client");

                return;
            }

            const created = await createClient({
                name: newClientName.trim(),
                shortName: newClientName.trim().split(/\s+/)[0],
            });

            if (!created) {
                return;
            }

            targetClientId = created.id;
        }

        if (!targetClientId) {
            setError("Pick a client");

            return;
        }

        // Each bucket goes with its id, null when it was typed: the server
        // keeps an id only for the label it was picked with.
        const polaris = (kind: BucketKind) => ({
            label: buckets[kind].label.trim() || null,
            id: buckets[kind].label.trim() ? buckets[kind].id : null,
        });

        const shared = {
            name: name.trim(),
            color,
            defaultBillingType: billingType,
            polarisTask: polaris("work").label,
            polarisTaskId: polaris("work").id,
            polarisMeetingTask: polaris("meeting").label,
            polarisMeetingTaskId: polaris("meeting").id,
            polarisScrumTask: polaris("scrum").label,
            polarisScrumTaskId: polaris("scrum").id,
        };

        const saved = project
            ? await updateProject(project.id, {
                  ...shared,
                  clientId: targetClientId,
              })
            : await createProject({ ...shared, clientId: targetClientId });

        if (saved) {
            onDone();
        }
    }

    return (
        <form onSubmit={handleSubmit} className="contents">
            <DialogHeader>
                <DialogTitle>
                    {editing ? "Edit project" : "New project"}
                </DialogTitle>

                <DialogDescription>
                    {editing
                        ? "Changes apply everywhere this project is used."
                        : "Projects group the time you track for a client."}
                </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-6">
                <div className="flex flex-col gap-4">
                    <Field label="Name">
                        <Input
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            placeholder="Gardner - Ongoing Support"
                            autoComplete="off"
                            className="h-10"
                        />
                    </Field>

                    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
                        <Field label="Client">
                            {newClientName === null ? (
                                <div className="flex gap-2">
                                    <Select
                                        items={clients.map((option) => ({
                                            label: option.name,
                                            value: option.id,
                                        }))}
                                        value={clientId}
                                        onValueChange={(value) =>
                                            setClientId(value as string)
                                        }
                                    >
                                        <SelectTrigger
                                            aria-label="Client"
                                            className="h-10 min-w-0 flex-1"
                                        >
                                            <SelectValue placeholder="Select client" />
                                        </SelectTrigger>

                                        <SelectContent
                                            alignItemWithTrigger={false}
                                        >
                                            {clients.map((option) => (
                                                <SelectItem
                                                    key={option.id}
                                                    value={option.id}
                                                >
                                                    {option.name}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>

                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="icon-lg"
                                        aria-label="Add a new client"
                                        title="Add a new client"
                                        onClick={() => setNewClientName("")}
                                    >
                                        <Plus />
                                    </Button>
                                </div>
                            ) : (
                                <div className="flex gap-2">
                                    <Input
                                        value={newClientName}
                                        onChange={(event) =>
                                            setNewClientName(event.target.value)
                                        }
                                        placeholder="New client name"
                                        autoComplete="off"
                                        aria-label="New client name"
                                        autoFocus
                                        className="h-10 flex-1"
                                    />

                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="icon-lg"
                                        aria-label="Cancel new client"
                                        onClick={() => setNewClientName(null)}
                                    >
                                        <X />
                                    </Button>
                                </div>
                            )}
                        </Field>

                        <Field label="Default billing">
                            <Select
                                items={[...BILLING_OPTIONS]}
                                value={billingType}
                                onValueChange={(value) =>
                                    setBillingType(value as BillingType)
                                }
                            >
                                <SelectTrigger
                                    aria-label="Default billing"
                                    className="h-10 w-full"
                                >
                                    <SelectValue />
                                </SelectTrigger>

                                <SelectContent alignItemWithTrigger={false}>
                                    {BILLING_OPTIONS.map((option) => (
                                        <SelectItem
                                            key={option.value}
                                            value={option.value}
                                        >
                                            {option.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>
                    </div>

                    <Field label="Colour">
                        <ColorPicker value={color} onChange={setColor} />
                    </Field>
                </div>

                <section
                    aria-labelledby="polaris-buckets"
                    className="rounded-lg border border-border/70 bg-muted/20"
                >
                    <header className="border-b border-border/60 px-4 py-3">
                        <h3
                            id="polaris-buckets"
                            className="text-sm font-medium"
                        >
                            Polaris
                        </h3>

                        <p className="mt-0.5 text-xs text-muted-foreground">
                            The task each kind of time on this project is booked
                            to when the fill button runs.
                        </p>
                    </header>

                    <div className="flex flex-col gap-4 px-4 py-4">
                        {BUCKETS.map((bucket) => (
                            <div
                                key={bucket.kind}
                                className="grid gap-1.5 sm:grid-cols-[5.5rem_minmax(0,1fr)] sm:gap-x-4"
                            >
                                <span className="text-sm font-medium sm:pt-2.5">
                                    {bucket.label}
                                </span>

                                <div className="flex min-w-0 flex-col gap-1.5">
                                    <PolarisTaskPicker
                                        aria-label={`Polaris task for ${bucket.label.toLowerCase()}`}
                                        kind={bucket.kind}
                                        projectName={name}
                                        value={buckets[bucket.kind]}
                                        onChange={(value) =>
                                            setBuckets((current) => ({
                                                ...current,
                                                [bucket.kind]: value,
                                            }))
                                        }
                                        tasks={tasks}
                                        client={client}
                                        placeholder={bucket.placeholder}
                                    />

                                    <p className="text-xs text-muted-foreground">
                                        {bucket.hint}
                                    </p>
                                </div>
                            </div>
                        ))}
                    </div>
                </section>

                {error && <p className="text-sm text-destructive">{error}</p>}
            </div>

            <DialogFooter>
                <Button
                    type="button"
                    variant="outline"
                    onClick={onDone}
                    disabled={pending}
                >
                    Cancel
                </Button>

                <Button type="submit" disabled={pending}>
                    {editing ? "Save changes" : "Create project"}
                </Button>
            </DialogFooter>
        </form>
    );
}

interface FieldProps {
    label: string;
    children: React.ReactNode;
}

function Field({ label, children }: FieldProps) {
    return (
        <label className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
                {label}
            </span>

            {children}
        </label>
    );
}
