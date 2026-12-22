import type { PolarisTaskRow } from "@/db/queries/polaris-tasks";

import type { AppBuilder } from "../builder";

/** One Polaris task a timesheet has shown Meridian. */
export function polarisTaskRef(builder: AppBuilder) {
    return builder.objectRef<PolarisTaskRow>("PolarisTask").implement({
        fields: (t) => ({
            id: t.exposeID("taskId"),

            label: t.exposeString("label"),

            projectName: t.exposeString("projectName", {
                nullable: true,
            }),

            clientName: t.exposeString("clientName", {
                nullable: true,
            }),

            seenAt: t.field({
                type: "DateTime",
                resolve: (task) => task.seenAt,
            }),
        }),
    });
}
