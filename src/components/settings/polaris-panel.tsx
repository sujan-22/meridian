"use client";

import { useMutation, useQuery } from "@apollo/client/react";
import { BookmarkPlus, CircleCheck, Copy, GripVertical } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import {
    CreatePolarisFillKeyDocument,
    PolarisFillStatusDocument,
    RevokePolarisFillKeyDocument,
} from "@/gql/graphql";

/**
 * The bookmark that loads the fill script into Replicon's page.
 *
 * Kept as small as it can be: everything that might need fixing lives in the
 * script it loads, which comes from Meridian on every press, so a fix never
 * means making a new bookmark.
 */
function bookmarklet(origin: string, key: string): string {
    const code = [
        "(()=>{",
        'const s=document.createElement("script");',
        `s.src=${JSON.stringify(`${origin}/polaris-fill.js`)}+"?t="+Date.now();`,
        `s.dataset.key=${JSON.stringify(key)};`,
        `s.dataset.origin=${JSON.stringify(origin)};`,
        `s.onerror=()=>alert("Polaris wouldn't load Meridian's script on this page.");`,
        "document.documentElement.appendChild(s);",
        "})()",
    ].join("");

    return `javascript:${encodeURIComponent(code)}`;
}

function when(value: unknown): string {
    return new Date(String(value)).toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
    });
}

/**
 * One click from Meridian's week to Polaris's.
 *
 * The button is a bookmark carrying a key. The key is shown once, when it is
 * made, and only its hash is kept - so a button that has gone missing is
 * replaced rather than shown again, and replacing it turns the old one off.
 */
export function PolarisPanel() {
    const { data, loading } = useQuery(PolarisFillStatusDocument);
    const options = { refetchQueries: [PolarisFillStatusDocument] };
    const [create, creating] = useMutation(CreatePolarisFillKeyDocument, options);
    const [revoke, revoking] = useMutation(RevokePolarisFillKeyDocument, options);

    /** The bookmark just made. Gone on reload, by design. */
    const [href, setHref] = useState<string | null>(null);

    const status = data?.polarisFillStatus;

    async function make() {
        try {
            const result = await create();
            const key = result.data?.createPolarisFillKey.key;

            if (!key) {
                throw new Error("No key came back.");
            }

            setHref(bookmarklet(window.location.origin, key));
        } catch (error) {
            toast.add({
                title: "Could not make the button",
                description: error instanceof Error ? error.message : undefined,
                type: "error",
            });
        }
    }

    async function turnOff() {
        await revoke();
        setHref(null);
        toast.add({ title: "The Polaris button is off", type: "success" });
    }

    async function copy() {
        if (!href) {
            return;
        }

        await navigator.clipboard.writeText(href);
        toast.add({ title: "Copied", type: "success" });
    }

    return (
        <div className="rounded-xl border border-border/70 bg-card p-5">
            <div className="mb-4 flex items-start gap-3">
                <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <BookmarkPlus className="size-4" />
                </div>

                <div className="min-w-0">
                    <h3 className="text-sm font-medium">Fill Polaris</h3>

                    <p className="mt-0.5 text-xs text-muted-foreground">
                        A bookmark that fills your Polaris timesheet from
                        Meridian in one click. It shows what it will write
                        before it writes anything, and it never submits.
                    </p>
                </div>
            </div>

            {loading && !status ? (
                <p className="text-sm text-muted-foreground">Checking…</p>
            ) : href ? (
                <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-center gap-2">
                        <a
                            // React refuses a javascript: href, rightly, for
                            // anything it renders from data. This one is made
                            // here, from the key just issued, so it is set by
                            // hand.
                            ref={(node) => {
                                node?.setAttribute("href", href);
                            }}
                            draggable
                            onClick={(event) => {
                                event.preventDefault();
                                toast.add({
                                    title: "Drag it to your bookmarks bar",
                                    description:
                                        "It works in Polaris, not here.",
                                });
                            }}
                            className="inline-flex h-9 cursor-grab items-center gap-1.5 rounded-lg border border-now/40 bg-now/15 px-3 text-sm font-medium text-foreground active:cursor-grabbing"
                        >
                            <GripVertical className="size-3.5 text-muted-foreground" />
                            Fill from Meridian
                        </a>

                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={copy}
                        >
                            <Copy className="size-3.5" />
                            Copy instead
                        </Button>
                    </div>

                    <ol className="flex list-decimal flex-col gap-1.5 pl-4 text-xs text-muted-foreground">
                        <li>
                            Drag the button to your bookmarks bar. Or copy it,
                            add a bookmark, and paste it in as the address.
                        </li>
                        <li>
                            In Polaris, open the week&apos;s timesheet - copy
                            last week first, as usual, so your rows are there.
                        </li>
                        <li>
                            Press the bookmark, look over what it will write,
                            and confirm. Polaris shows the timesheet inside a
                            frame, so the first press offers to open it on its
                            own page; press it again there.
                        </li>
                    </ol>

                    <p className="text-[0.6875rem] text-muted-foreground">
                        This is the only time this button can be shown. It
                        carries its own key, so keep it to yourself; making a
                        new one turns this one off.
                    </p>
                </div>
            ) : status?.hasKey ? (
                <div className="flex flex-col items-start gap-3">
                    <p className="flex items-center gap-1.5 text-xs text-emerald-400">
                        <CircleCheck className="size-3.5" />
                        Button made {when(status.createdAt)}
                        {status.lastUsedAt
                            ? ` · last used ${when(status.lastUsedAt)}`
                            : " · not used yet"}
                    </p>

                    <div className="flex flex-wrap gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={creating.loading}
                            onClick={make}
                        >
                            Make a new button
                        </Button>

                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={revoking.loading}
                            onClick={turnOff}
                        >
                            Turn it off
                        </Button>
                    </div>

                    <p className="text-[0.6875rem] text-muted-foreground">
                        Lost the bookmark? Make a new one; the old one stops
                        working.
                    </p>
                </div>
            ) : (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={creating.loading}
                    onClick={make}
                >
                    {creating.loading ? "Making…" : "Make the button"}
                </Button>
            )}
        </div>
    );
}
