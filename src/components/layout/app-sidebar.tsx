"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    BarChart3,
    Building2,
    CalendarDays,
    CheckSquare2,
    FolderKanban,
    Gauge,
    Settings,
    type LucideIcon,
} from "lucide-react";

import { Logo } from "@/components/brand/logo";
import {
    AccountMenu,
    type AccountUser,
} from "@/components/layout/account-menu";

import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarRail,
    SidebarSeparator,
    SidebarTrigger,
} from "@/components/ui/sidebar";

interface NavItem {
    title: string;
    href: string;
    icon: LucideIcon;
}

/** The week's work, in the order it happens: track, fill, look back. */
const work: NavItem[] = [
    { title: "Week", href: "/week", icon: CalendarDays },
    { title: "Timesheet", href: "/timesheet", icon: CheckSquare2 },
    { title: "Tickets", href: "/tickets", icon: Gauge },
    { title: "Reports", href: "/reports", icon: BarChart3 },
];

/**
 * Set up once and visited rarely, so it sits at the foot of the sidebar with
 * settings rather than among the pages used every day.
 */
const setup: NavItem[] = [
    { title: "Projects", href: "/projects", icon: FolderKanban },
    { title: "Clients", href: "/clients", icon: Building2 },
    { title: "Settings", href: "/settings", icon: Settings },
];

export function AppSidebar({ user }: { user: AccountUser }) {
    const pathname = usePathname();

    const isActive = (href: string) =>
        pathname === href || pathname.startsWith(`${href}/`);

    return (
        <Sidebar variant="inset" collapsible="icon">
            <SidebarHeader className="h-12 flex-row items-center gap-2 px-2 py-0">
                <div className="flex min-w-0 flex-1 items-center gap-2.5 pl-1.5 group-data-[collapsible=icon]:hidden">
                    <Logo className="size-5 shrink-0" />

                    <span className="truncate text-[0.9375rem] font-semibold tracking-tight">
                        Meridian
                    </span>
                </div>

                {/* Collapsed, this is all the header holds - and so the way
                    back out, without having to know about the rail. */}
                <SidebarTrigger className="text-muted-foreground hover:text-foreground group-data-[collapsible=icon]:mx-auto" />
            </SidebarHeader>

            <SidebarContent>
                <SidebarGroup>
                    <SidebarGroupContent>
                        <NavMenu items={work} isActive={isActive} />
                    </SidebarGroupContent>
                </SidebarGroup>
            </SidebarContent>

            <SidebarFooter>
                <NavMenu items={setup} isActive={isActive} />

                <SidebarSeparator className="mx-0 my-1" />

                <SidebarMenu>
                    <SidebarMenuItem>
                        <AccountMenu user={user} />
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarFooter>

            <SidebarRail />
        </Sidebar>
    );
}

function NavMenu({
    items,
    isActive,
}: {
    items: readonly NavItem[];
    isActive: (href: string) => boolean;
}) {
    return (
        <SidebarMenu className="gap-0.5">
            {items.map((item) => (
                <SidebarMenuItem key={item.href}>
                    {/* Fetched in full ahead of the click. Each page is only
                        a shell - its data comes through Apollo - so nothing
                        in it can go stale. */}
                    <SidebarMenuButton
                        render={<Link href={item.href} prefetch />}
                        isActive={isActive(item.href)}
                        tooltip={item.title}
                        className="text-muted-foreground hover:text-foreground data-active:text-foreground [&_svg]:opacity-80 data-active:[&_svg]:opacity-100"
                    >
                        <item.icon />

                        <span>{item.title}</span>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            ))}
        </SidebarMenu>
    );
}
