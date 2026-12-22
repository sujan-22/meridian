import { createHash, randomBytes } from "node:crypto";

import { eq } from "drizzle-orm";

import { db } from "@/db";
import { polarisKeys, users } from "@/db/schema";
import { isAllowed } from "@/lib/auth/allowlist";

/**
 * The key the Polaris fill button carries.
 *
 * Prefixed so one is recognisable wherever it turns up - in a bookmark, in a
 * paste - and long enough that guessing one is not a plan. Only its hash is
 * stored; see the table.
 */
const PREFIX = "mpf_";

const SHAPE = /^mpf_[A-Za-z0-9_-]{40,}$/;

export function hashPolarisKey(key: string): string {
    return createHash("sha256").update(key).digest("hex");
}

export interface PolarisKeyStatus {
    createdAt: Date;
    lastUsedAt: Date | null;
}

export async function findPolarisKey(
    userId: string,
): Promise<PolarisKeyStatus | null> {
    const [row] = await db
        .select({
            createdAt: polarisKeys.createdAt,
            lastUsedAt: polarisKeys.lastUsedAt,
        })
        .from(polarisKeys)
        .where(eq(polarisKeys.userId, userId))
        .limit(1);

    return row ?? null;
}

/**
 * Makes a new key, replacing any earlier one - which stops working at once,
 * so an old bookmark is retired by making a new one.
 */
export async function createPolarisKey(
    userId: string,
): Promise<{ key: string; status: PolarisKeyStatus }> {
    const key = `${PREFIX}${randomBytes(32).toString("base64url")}`;
    const now = new Date();

    await db
        .insert(polarisKeys)
        .values({
            userId,
            keyHash: hashPolarisKey(key),
            createdAt: now,
            lastUsedAt: null,
        })
        .onConflictDoUpdate({
            target: polarisKeys.userId,
            set: { keyHash: hashPolarisKey(key), createdAt: now, lastUsedAt: null },
        });

    return { key, status: { createdAt: now, lastUsedAt: null } };
}

export async function revokePolarisKey(userId: string): Promise<boolean> {
    const rows = await db
        .delete(polarisKeys)
        .where(eq(polarisKeys.userId, userId))
        .returning({ userId: polarisKeys.userId });

    return rows.length > 0;
}

/**
 * Whose key an `Authorization` header carries, or null.
 *
 * The key is looked up by its hash, so nothing is compared character by
 * character. The owner still has to be on the allowlist: taking someone off
 * it takes their button away too, not just their sign-in.
 */
export async function userForPolarisKey(
    authorization: string | null,
): Promise<string | null> {
    const key = /^Bearer\s+(\S+)$/i.exec(authorization ?? "")?.[1];

    if (!key || !SHAPE.test(key)) {
        return null;
    }

    const [row] = await db
        .select({ userId: polarisKeys.userId, email: users.email })
        .from(polarisKeys)
        .innerJoin(users, eq(users.id, polarisKeys.userId))
        .where(eq(polarisKeys.keyHash, hashPolarisKey(key)))
        .limit(1);

    if (!row || !(await isAllowed(row.email))) {
        return null;
    }

    await db
        .update(polarisKeys)
        .set({ lastUsedAt: new Date() })
        .where(eq(polarisKeys.userId, row.userId));

    return row.userId;
}
