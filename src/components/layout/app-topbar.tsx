"use client";

import { Logo } from "@/components/brand/logo";
import { SidebarTrigger } from "@/components/ui/sidebar";

/**
 * Only on a phone, where the sidebar is a drawer and something has to open
 * it. On a desktop every page already leads with its own title, and a bar
 * repeating it only pushed the work down by a row.
 */
export function AppTopbar() {
    return (
        <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-2 border-b border-border bg-background px-3 md:hidden">
            <SidebarTrigger />

            <Logo className="size-4.5 text-muted-foreground" />

            <span className="text-sm font-medium tracking-tight">Meridian</span>
        </header>
    );
}
