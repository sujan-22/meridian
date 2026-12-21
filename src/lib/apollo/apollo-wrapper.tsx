"use client";

import { ApolloLink, HttpLink } from "@apollo/client";
import { BatchHttpLink } from "@apollo/client/link/batch-http";
import { OperationTypeNode } from "graphql";
import {
    ApolloClient,
    ApolloNextAppProvider,
    InMemoryCache,
} from "@apollo/client-integration-nextjs";

function makeClient() {
    const uri =
        typeof window === "undefined"
            ? `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/api/graphql`
            : "/api/graphql";

    return new ApolloClient({
        cache: new InMemoryCache(),

        // Opening a week asks five questions and then four more for the weeks
        // beside it. Sent separately, each was its own trip to the server with
        // its own session check, and after a quiet spell each could wake a
        // server instance of its own. Questions asked within the same few
        // milliseconds now travel as one request.
        //
        // Changes always go alone: a calendar sync waits on Google, and
        // nothing else should have to wait for it.
        link: ApolloLink.split(
            (operation) =>
                operation.operationType === OperationTypeNode.MUTATION,
            new HttpLink({ uri }),
            new BatchHttpLink({ uri, batchMax: 10, batchInterval: 10 }),
        ),

        defaultOptions: {
            watchQuery: {
                // Anything already in the cache is drawn at once and then
                // brought up to date in the background, so returning to a page
                // is instant and still correct. Cache-first alone left server-
                // side totals - ticket hours, a report's range - frozen at
                // whatever they were on the first visit until a full reload.
                fetchPolicy: "cache-and-network",
                // After that first answer, cache updates from mutations are
                // enough; without this every cache write would go back to the
                // server again.
                nextFetchPolicy: "cache-first",
            },
        },
    });
}

interface ApolloWrapperProps {
    children: React.ReactNode;
}

export function ApolloWrapper({ children }: ApolloWrapperProps) {
    return (
        <ApolloNextAppProvider makeClient={makeClient}>
            {children}
        </ApolloNextAppProvider>
    );
}
