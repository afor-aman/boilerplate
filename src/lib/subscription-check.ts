import { db } from '@/db/drizzle';
import { subscription } from '@/db/schema';
import { eq } from 'drizzle-orm';

export interface UserSubscriptionStatus {
    hasActiveSubscription: boolean;
    status: string | null;
    currentPeriodEnd: Date | null;
}

/**
 * Fast server-side check for user subscription status
 * Only queries necessary fields for performance
 */
export async function getUserSubscriptionStatus(userId: string): Promise<UserSubscriptionStatus> {
    try {
        // Query only the essential fields for performance
        const userSub = await db
            .select({
                status: subscription.status,
                currentPeriodEnd: subscription.currentPeriodEnd,
            })
            .from(subscription)
            .where(eq(subscription.userId, userId))
            .limit(1);

        if (!userSub.length) {
            return {
                hasActiveSubscription: false,
                status: null,
                currentPeriodEnd: null,
            };
        }

        const sub = userSub[0];
        const hasActiveSubscription = sub.status === 'active' || sub.status === 'trialing';

        return {
            hasActiveSubscription,
            status: sub.status,
            currentPeriodEnd: sub.currentPeriodEnd,
        };
    } catch (error) {
        console.error('Error checking subscription status:', error);
        return {
            hasActiveSubscription: false,
            status: null,
            currentPeriodEnd: null,
        };
    }
}

/**
 * Server action to get subscription status
 */
export async function checkUserSubscription(userId: string) {
    'use server';

    return await getUserSubscriptionStatus(userId);
}
