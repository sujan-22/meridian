"use client";

import { createContext, useContext } from "react";

/**
 * Whose session this is.
 *
 * The layout has already looked it up to decide whether to show anything at
 * all, so client views read it from here rather than asking again.
 */
const ViewerContext = createContext<string | null>(null);

interface ViewerProviderProps {
    userId: string;
    children: React.ReactNode;
}

export function ViewerProvider({ userId, children }: ViewerProviderProps) {
    return <ViewerContext value={userId}>{children}</ViewerContext>;
}

export function useViewerId(): string | null {
    return useContext(ViewerContext);
}
