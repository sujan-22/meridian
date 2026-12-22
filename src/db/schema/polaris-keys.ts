import { pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { users } from "./auth";

/**
 * The key the Polaris fill button carries, one per person.
 *
 * The button runs inside Replicon's page, which can't send Meridian's session
 * cookie, so it carries a key of its own instead. Only a hash is kept: the
 * key is shown once, when it is made, and a copy of this table is not a copy
 * of anyone's key.
 *
 * It opens two doors and no others - reading one week to plan a fill, and
 * ticking off the entries a fill saved. It cannot reach the GraphQL API.
 */
export const polarisKeys = pgTable(
    "polaris_keys",
    {
        userId: text("user_id")
            .primaryKey()
            .references(() => users.id, { onDelete: "cascade" }),

        /** SHA-256 of the key, hex. */
        keyHash: text("key_hash").notNull(),

        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),

        lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    },
    (table) => [uniqueIndex("polaris_keys_hash_unique").on(table.keyHash)],
);
