import { db } from '@/db/drizzle';
import { userCredits, creditUsage, subscription } from '@/db/schema';
import { eq } from 'drizzle-orm';

// Credit plan definitions
export const CREDIT_PLANS = {
    starter: 100,
    pro: 500,
    ultimate: 1000,
} as const;

export const ONE_TIME_CREDIT_AMOUNT = 400;

export class CreditService {
    /**
     * Get user's current credit status
     */
    static async getUserCredits(userId: string) {
        const credits = await db.select().from(userCredits).where(eq(userCredits.userId, userId));

        return credits[0] || null;
    }

    /**
     * Check if user has enough credits for an action
     */
    static async hasCredits(userId: string, requiredCredits: number = 1): Promise<boolean> {
        const credits = await this.getUserCredits(userId);
        return credits ? credits.availableCredits >= requiredCredits : false;
    }

    /**
     * Consume credits for an action
     */
    static async consumeCredits(
        userId: string,
        amount: number,
        action: string,
        description?: string
    ): Promise<{ success: boolean; remainingCredits: number }> {
        return await db.transaction(async (tx) => {
            // Get current credits
            const userCreds = await tx
                .select()
                .from(userCredits)
                .where(eq(userCredits.userId, userId));

            if (!userCreds[0] || userCreds[0].availableCredits < amount) {
                return { success: false, remainingCredits: 0 };
            }

            const newAvailable = userCreds[0].availableCredits - amount;
            const newUsed = userCreds[0].usedCredits + amount;

            // Update credits
            await tx
                .update(userCredits)
                .set({
                    availableCredits: newAvailable,
                    usedCredits: newUsed,
                    updatedAt: new Date(),
                })
                .where(eq(userCredits.userId, userId));

            // Log usage
            await tx.insert(creditUsage).values({
                id: `usage_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                userId,
                action,
                creditsUsed: amount,
                description,
            });

            return { success: true, remainingCredits: newAvailable };
        });
    }

    /**
     * Add bonus credits (from one-time purchases)
     */
    static async addBonusCredits(userId: string, amount: number, source: string) {
        return await db.transaction(async (tx) => {
            const userCreds = await tx
                .select()
                .from(userCredits)
                .where(eq(userCredits.userId, userId));

            if (userCreds[0]) {
                // Update existing credits
                await tx
                    .update(userCredits)
                    .set({
                        bonusCredits: userCreds[0].bonusCredits + amount,
                        availableCredits: userCreds[0].availableCredits + amount,
                        totalCredits: userCreds[0].totalCredits + amount,
                        updatedAt: new Date(),
                    })
                    .where(eq(userCredits.userId, userId));
            } else {
                // Create new credit record
                await tx.insert(userCredits).values({
                    id: `credits_${userId}`,
                    userId,
                    totalCredits: amount,
                    usedCredits: 0,
                    availableCredits: amount,
                    subscriptionCredits: 0,
                    bonusCredits: amount,
                });
            }

            // Log the credit addition
            await tx.insert(creditUsage).values({
                id: `bonus_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                userId,
                action: 'credit_purchase',
                creditsUsed: -amount, // Negative for addition
                description: `Bonus credits added: ${source}`,
            });
        });
    }

    /**
     * Initialize or reset subscription credits based on plan
     */
    static async initializeSubscriptionCredits(userId: string, planName: string) {
        const monthlyCredits = CREDIT_PLANS[planName as keyof typeof CREDIT_PLANS];

        if (!monthlyCredits) {
            console.warn(`Unknown subscription plan: ${planName}`);
            return;
        }

        return await db.transaction(async (tx) => {
            const userCreds = await tx
                .select()
                .from(userCredits)
                .where(eq(userCredits.userId, userId));

            if (userCreds[0]) {
                // Update existing credits - reset subscription credits, keep bonus credits
                const newTotal = monthlyCredits + userCreds[0].bonusCredits;
                const newAvailable = monthlyCredits + userCreds[0].bonusCredits;

                await tx
                    .update(userCredits)
                    .set({
                        subscriptionCredits: monthlyCredits,
                        totalCredits: newTotal,
                        availableCredits: newAvailable,
                        usedCredits: 0, // Reset usage for new period
                        lastResetDate: new Date(),
                        updatedAt: new Date(),
                    })
                    .where(eq(userCredits.userId, userId));
            } else {
                // Create new credit record
                await tx.insert(userCredits).values({
                    id: `credits_${userId}`,
                    userId,
                    totalCredits: monthlyCredits,
                    usedCredits: 0,
                    availableCredits: monthlyCredits,
                    subscriptionCredits: monthlyCredits,
                    bonusCredits: 0,
                    lastResetDate: new Date(),
                });
            }

            // Log the credit reset/initialization
            await tx.insert(creditUsage).values({
                id: `reset_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                userId,
                action: 'subscription_reset',
                creditsUsed: -monthlyCredits, // Negative for addition
                description: `Monthly credits reset for ${planName} plan`,
            });
        });
    }

    /**
     * Remove subscription credits when subscription is canceled
     */
    static async cancelSubscriptionCredits(userId: string) {
        return await db.transaction(async (tx) => {
            const userCreds = await tx
                .select()
                .from(userCredits)
                .where(eq(userCredits.userId, userId));

            if (userCreds[0]) {
                // Keep only bonus credits, remove subscription credits
                await tx
                    .update(userCredits)
                    .set({
                        subscriptionCredits: 0,
                        totalCredits: userCreds[0].bonusCredits,
                        availableCredits: userCreds[0].bonusCredits,
                        updatedAt: new Date(),
                    })
                    .where(eq(userCredits.userId, userId));

                // Log the cancellation
                await tx.insert(creditUsage).values({
                    id: `cancel_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                    userId,
                    action: 'subscription_canceled',
                    creditsUsed: userCreds[0].subscriptionCredits, // Log removed credits
                    description: 'Subscription credits removed due to cancellation',
                });
            }
        });
    }

    /**
     * Get credit usage history for a user
     */
    static async getCreditUsageHistory(userId: string, limit: number = 50) {
        return await db
            .select()
            .from(creditUsage)
            .where(eq(creditUsage.userId, userId))
            .orderBy(creditUsage.createdAt)
            .limit(limit);
    }

    /**
     * Get users who need monthly credit reset
     * (for cron job - users with active subscriptions and last reset > 30 days ago)
     */
    static async getUsersNeedingReset() {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        // Get all active subscriptions
        const activeSubscriptions = await db
            .select({
                userId: subscription.userId,
                planName: subscription.product,
                lastReset: userCredits.lastResetDate,
            })
            .from(subscription)
            .leftJoin(userCredits, eq(subscription.userId, userCredits.userId))
            .where(eq(subscription.status, 'active'));

        // Filter users who need reset
        return activeSubscriptions.filter((sub) => !sub.lastReset || sub.lastReset < thirtyDaysAgo);
    }

    /**
     * Monthly reset for all eligible users
     */
    static async performMonthlyReset() {
        const usersNeedingReset = await this.getUsersNeedingReset();
        let resetCount = 0;

        for (const user of usersNeedingReset) {
            try {
                await this.initializeSubscriptionCredits(user.userId, user.planName);
                resetCount++;
                console.log(`Reset credits for user ${user.userId} (${user.planName} plan)`);
            } catch (error) {
                console.error(`Failed to reset credits for user ${user.userId}:`, error);
            }
        }

        return {
            totalEligible: usersNeedingReset.length,
            successfulResets: resetCount,
            failedResets: usersNeedingReset.length - resetCount,
        };
    }
}
