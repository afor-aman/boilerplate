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
        const credits = await db
            .select({
                availableCredits: userCredits.availableCredits,
                totalCredits: userCredits.totalCredits,
                usedCredits: userCredits.usedCredits,
                subscriptionCredits: userCredits.subscriptionCredits,
                bonusCredits: userCredits.bonusCredits,
            })
            .from(userCredits)
            .where(eq(userCredits.userId, userId));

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
        // Get current credits
        const userCreds = await db.select().from(userCredits).where(eq(userCredits.userId, userId));

        if (!userCreds[0] || userCreds[0].availableCredits < amount) {
            return { success: false, remainingCredits: 0 };
        }

        const newAvailable = userCreds[0].availableCredits - amount;
        const newUsed = userCreds[0].usedCredits + amount;

        // Update credits
        await db
            .update(userCredits)
            .set({
                availableCredits: newAvailable,
                usedCredits: newUsed,
                updatedAt: new Date(),
            })
            .where(eq(userCredits.userId, userId));

        // Log usage
        await db.insert(creditUsage).values({
            id: `usage_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            userId,
            action,
            creditsUsed: amount,
            description,
        });

        return { success: true, remainingCredits: newAvailable };
    }

    /**
     * Add bonus credits (from one-time purchases)
     */
    static async addBonusCredits(userId: string, amount: number, source: string) {
        const userCreds = await db.select().from(userCredits).where(eq(userCredits.userId, userId));

        if (userCreds[0]) {
            // Update existing credits
            await db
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
            await db.insert(userCredits).values({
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
        await db.insert(creditUsage).values({
            id: `bonus_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            userId,
            action: 'credit_purchase',
            creditsUsed: -amount, // Negative for addition
            description: `Bonus credits added: ${source}`,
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

        const userCreds = await db.select().from(userCredits).where(eq(userCredits.userId, userId));

        if (userCreds[0]) {
            // Check if this is actually a new subscription or just a duplicate event
            const timeSinceLastReset = userCreds[0].lastResetDate
                ? new Date().getTime() - userCreds[0].lastResetDate.getTime()
                : Number.MAX_SAFE_INTEGER;

            // Only reset if last reset was more than 1 hour ago (prevents duplicate event processing)
            if (timeSinceLastReset > 60 * 60 * 1000) {
                // For plan upgrades: preserve used credits, update subscription credits, keep bonus credits
                const currentUsedCredits = userCreds[0].usedCredits;
                const currentBonusCredits = userCreds[0].bonusCredits;

                // Calculate new totals
                const newTotal = monthlyCredits + currentBonusCredits;
                const newAvailable = newTotal - currentUsedCredits;

                await db
                    .update(userCredits)
                    .set({
                        subscriptionCredits: monthlyCredits,
                        totalCredits: newTotal,
                        availableCredits: Math.max(0, newAvailable), // Ensure it's not negative
                        // Keep usedCredits as is for plan upgrades
                        lastResetDate: new Date(),
                        updatedAt: new Date(),
                    })
                    .where(eq(userCredits.userId, userId));

                console.log(
                    `Plan upgrade completed for user ${userId}: ${monthlyCredits} subscription + ${currentBonusCredits} bonus = ${newTotal} total (${Math.max(0, newAvailable)} available)`
                );
            } else {
                console.log(
                    `Skipping credit reset for user ${userId} - too recent (${Math.round(timeSinceLastReset / 1000)}s ago)`
                );
            }
        } else {
            // Create new credit record
            await db.insert(userCredits).values({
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
        await db.insert(creditUsage).values({
            id: `reset_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            userId,
            action: 'subscription_reset',
            creditsUsed: -monthlyCredits, // Negative for addition
            description: `Monthly credits reset for ${planName} plan`,
        });
    }

    /**
     * Handle subscription plan upgrades/downgrades
     * Preserves bonus credits and used credits, only changes subscription credits
     */
    static async upgradeSubscriptionPlan(userId: string, newPlanName: string) {
        const newMonthlyCredits = CREDIT_PLANS[newPlanName as keyof typeof CREDIT_PLANS];

        if (!newMonthlyCredits) {
            console.warn(`Unknown subscription plan: ${newPlanName}`);
            return;
        }

        const userCreds = await db.select().from(userCredits).where(eq(userCredits.userId, userId));

        if (userCreds[0]) {
            const currentUsedCredits = userCreds[0].usedCredits;
            const currentBonusCredits = userCreds[0].bonusCredits;
            const oldSubscriptionCredits = userCreds[0].subscriptionCredits;

            // Calculate new totals preserving bonus credits and used credits
            const newTotal = newMonthlyCredits + currentBonusCredits;
            const newAvailable = newTotal - currentUsedCredits;

            await db
                .update(userCredits)
                .set({
                    subscriptionCredits: newMonthlyCredits,
                    totalCredits: newTotal,
                    availableCredits: Math.max(0, newAvailable),
                    updatedAt: new Date(),
                })
                .where(eq(userCredits.userId, userId));

            console.log(`Plan upgraded for user ${userId}:`, {
                oldPlan: oldSubscriptionCredits,
                newPlan: newMonthlyCredits,
                bonusCredits: currentBonusCredits,
                usedCredits: currentUsedCredits,
                newTotal: newTotal,
                newAvailable: Math.max(0, newAvailable),
            });

            return {
                success: true,
                oldSubscriptionCredits,
                newSubscriptionCredits: newMonthlyCredits,
                bonusCredits: currentBonusCredits,
                totalCredits: newTotal,
                availableCredits: Math.max(0, newAvailable),
            };
        } else {
            // If no credit record exists, create one (shouldn't happen in normal flow)
            await this.initializeSubscriptionCredits(userId, newPlanName);
            return { success: true, message: 'Created new credit record for plan upgrade' };
        }
    }

    /**
     * Remove subscription credits when subscription is canceled
     */
    static async cancelSubscriptionCredits(userId: string) {
        const userCreds = await db.select().from(userCredits).where(eq(userCredits.userId, userId));

        if (userCreds[0]) {
            const previousTotalCredits = userCreds[0].totalCredits;
            const previousAvailableCredits = userCreds[0].availableCredits;

            // Remove ALL credits when subscription is canceled
            await db
                .update(userCredits)
                .set({
                    subscriptionCredits: 0,
                    bonusCredits: 0,
                    totalCredits: 0,
                    availableCredits: 0,
                    usedCredits: 0, // Reset usage as well
                    updatedAt: new Date(),
                })
                .where(eq(userCredits.userId, userId));

            // Log the cancellation
            await db.insert(creditUsage).values({
                id: `cancel_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                userId,
                action: 'subscription_canceled',
                creditsUsed: previousTotalCredits, // Log all removed credits
                description: `All credits removed due to subscription cancellation (${previousAvailableCredits} available credits removed)`,
            });

            console.log(
                `Subscription canceled for user ${userId}: Removed ${previousTotalCredits} total credits (${previousAvailableCredits} available)`
            );
        }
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
