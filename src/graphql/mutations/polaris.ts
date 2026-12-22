import { createPolarisKey, revokePolarisKey } from "@/lib/polaris-key";

import type { AppBuilder } from "../builder";
import type { Refs } from "../refs";

export function registerPolarisMutations(builder: AppBuilder, refs: Refs) {
    builder.mutationFields((t) => ({
        /**
         * A new key for the fill button. Any earlier key stops working, so
         * this is also how an old bookmark is retired.
         */
        createPolarisFillKey: t.field({
            type: refs.PolarisFillKey,

            resolve: async (_parent, _args, ctx) => {
                const { key, status } = await createPolarisKey(ctx.userId);

                return { key, status: { hasKey: true, ...status } };
            },
        }),

        revokePolarisFillKey: t.field({
            type: refs.PolarisFillStatus,

            resolve: async (_parent, _args, ctx) => {
                await revokePolarisKey(ctx.userId);

                return { hasKey: false, createdAt: null, lastUsedAt: null };
            },
        }),
    }));
}
