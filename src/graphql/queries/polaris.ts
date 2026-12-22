import { findPolarisTasks } from "@/db/queries/polaris-tasks";
import { findPolarisKey } from "@/lib/polaris-key";

import type { AppBuilder } from "../builder";
import type { Refs } from "../refs";

export function registerPolarisQueries(builder: AppBuilder, refs: Refs) {
    builder.queryFields((t) => ({
        polarisFillStatus: t.field({
            type: refs.PolarisFillStatus,

            resolve: async (_parent, _args, ctx) => {
                const key = await findPolarisKey(ctx.userId);

                return {
                    hasKey: key !== null,
                    createdAt: key?.createdAt ?? null,
                    lastUsedAt: key?.lastUsedAt ?? null,
                };
            },
        }),

        polarisTasks: t.field({
            type: [refs.PolarisTask],

            resolve: (_parent, _args, ctx) => findPolarisTasks(ctx.userId),
        }),
    }));
}
