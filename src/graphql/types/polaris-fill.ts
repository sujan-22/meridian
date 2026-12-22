import type { AppBuilder } from "../builder";

export interface PolarisFillStatusModel {
    hasKey: boolean;
    createdAt: Date | null;
    lastUsedAt: Date | null;
}

export function polarisFillStatusRef(builder: AppBuilder) {
    return builder
        .objectRef<PolarisFillStatusModel>("PolarisFillStatus")
        .implement({
            fields: (t) => ({
                hasKey: t.exposeBoolean("hasKey"),

                createdAt: t.field({
                    type: "DateTime",
                    nullable: true,
                    resolve: (status) => status.createdAt,
                }),

                lastUsedAt: t.field({
                    type: "DateTime",
                    nullable: true,
                    resolve: (status) => status.lastUsedAt,
                }),
            }),
        });
}

export interface PolarisFillKeyModel {
    /** Shown this once; only its hash is kept. */
    key: string;
    status: PolarisFillStatusModel;
}

export function polarisFillKeyRef(
    builder: AppBuilder,
    deps: { PolarisFillStatus: ReturnType<typeof polarisFillStatusRef> },
) {
    return builder.objectRef<PolarisFillKeyModel>("PolarisFillKey").implement({
        fields: (t) => ({
            key: t.exposeString("key"),

            status: t.field({
                type: deps.PolarisFillStatus,
                resolve: (created) => created.status,
            }),
        }),
    });
}
