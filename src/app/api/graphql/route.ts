import { createYoga } from "graphql-yoga";
import { headers } from "next/headers";

import { schema } from "@/graphql/schema";
import { auth } from "@/lib/auth";
import { isAllowed } from "@/lib/auth/allowlist";

interface NextContext {
    params: Promise<Record<string, string>>;
}

const { handleRequest } = createYoga<NextContext>({
    schema,

    graphqlEndpoint: "/api/graphql",

    // A page asks its questions together, in one request; see the Apollo
    // client. Ten is the most it will ever put in one.
    batching: { limit: 10 },

    fetchAPI: {
        Response,
    },

    graphiql: process.env.NODE_ENV === "development",

    /**
     * The session is resolved once per request and every resolver reads the
     * owner from here, so no query can be written that forgets to scope
     * itself. An unauthenticated request never reaches a resolver.
     */
    context: async () => {
        const session = await auth.api.getSession({
            headers: await headers(),
        });

        if (!session?.user) {
            throw new Error("Not signed in");
        }

        // Enforced here as well as in the layout: a page redirect protects
        // pages, and this is not a page.
        if (!(await isAllowed(session.user.email))) {
            throw new Error("Not allowed");
        }

        return { userId: session.user.id };
    },
});

export const runtime = "nodejs";

export {
    handleRequest as GET,
    handleRequest as POST,
    handleRequest as OPTIONS,
};
