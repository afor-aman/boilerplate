//TODO: Make sure to fetch the latest credits and subscription details for customer

import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { CreditService, CREDIT_PLANS } from '@/lib/credit-service';
import { db } from '@/db/drizzle';
import { subscription } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { headers } from 'next/headers';

export async function GET() {
    try {
        const headersList = await headers();
        const session = await auth.api.getSession({
            headers: headersList,
        });

        if (!session?.user?.id) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        // Get user credits
        const credits = await CreditService.getUserCredits(session.user.id);

        // Get user subscription for plan details
        const userSubscription = await db
            .select({
                status: subscription.status,
                product: subscription.product,
                currentPeriodEnd: subscription.currentPeriodEnd,
            })
            .from(subscription)
            .where(eq(subscription.userId, session.user.id))
            .limit(1);

        const currentSubscription = userSubscription[0];

        // Determine plan name and details
        let planName = 'free';
        let planCredits = 0;
        let planPrice = '$0';

        if (
            currentSubscription?.status === 'active' ||
            currentSubscription?.status === 'trialing'
        ) {
            // Extract plan from product name or use a mapping
            if (currentSubscription.product?.includes('starter')) {
                planName = 'starter';
                planCredits = CREDIT_PLANS.starter;
                planPrice = '$9';
            } else if (currentSubscription.product?.includes('pro')) {
                planName = 'pro';
                planCredits = CREDIT_PLANS.pro;
                planPrice = '$29';
            } else if (currentSubscription.product?.includes('ultimate')) {
                planName = 'ultimate';
                planCredits = CREDIT_PLANS.ultimate;
                planPrice = '$99';
            }
        }

        const response = {
            credits: {
                available: credits?.availableCredits || 0,
                total: credits?.totalCredits || 0,
                used: credits?.usedCredits || 0,
                subscription: credits?.subscriptionCredits || 0,
                bonus: credits?.bonusCredits || 0,
                percentage: credits?.totalCredits
                    ? Math.round((credits.availableCredits / credits.totalCredits) * 100)
                    : 0,
            },
            plan: {
                name: planName,
                displayName: planName.charAt(0).toUpperCase() + planName.slice(1),
                status: currentSubscription?.status || 'inactive',
                isActive:
                    currentSubscription?.status === 'active' ||
                    currentSubscription?.status === 'trialing',
                price: planPrice,
                monthlyCredits: planCredits,
                currentPeriodEnd: currentSubscription?.currentPeriodEnd,
            },
        };

        return NextResponse.json(response);
    } catch (error) {
        console.error('Error fetching user credits:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
