import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { getUserSubscriptionStatus } from '@/lib/subscription-check';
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

        const subscriptionStatus = await getUserSubscriptionStatus(session.user.id);

        return NextResponse.json({
            hasActiveSubscription: subscriptionStatus.hasActiveSubscription,
            status: subscriptionStatus.status,
            userId: session.user.id,
        });
    } catch (error) {
        console.error('Error checking subscription status:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
