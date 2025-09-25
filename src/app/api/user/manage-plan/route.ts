import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { db } from '@/db/drizzle';
import { subscription } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { headers } from 'next/headers';
import { betterFetch } from '@better-fetch/fetch';

export async function POST() {
    try {
        const headersList = await headers();
        const session = await auth.api.getSession({
            headers: headersList,
        });

        if (!session?.user?.id) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        // Get user's subscription to find the customer ID
        const userSubscription = await db
            .select({
                providerCustomerId: subscription.providerCustomerId,
                status: subscription.status,
            })
            .from(subscription)
            .where(eq(subscription.userId, session.user.id))
            .limit(1);

        if (!userSubscription.length) {
            return NextResponse.json({ error: 'No subscription found' }, { status: 404 });
        }

        const { providerCustomerId, status } = userSubscription[0];

        if (!providerCustomerId) {
            return NextResponse.json({ error: 'Customer ID not found' }, { status: 404 });
        }

        // Only allow manage plan for active subscriptions
        if (status !== 'active' && status !== 'trialing') {
            return NextResponse.json(
                { error: 'No active subscription to manage' },
                { status: 400 }
            );
        }

        // Get API key from environment variables
        const apiKey = process.env.CREEM_API_KEY;
        if (!apiKey) {
            console.error('CREEM_API_KEY not found in environment variables');
            return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
        }

        // Call Creem API to get customer portal link
        const { data, error } = await betterFetch<{
            customer_portal_link: string;
        }>(process.env.CREEM_BASE_URL + '/v1/customers/billing', {
            method: 'POST',
            headers: {
                'x-api-key': apiKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                customer_id: providerCustomerId,
            }),
        });

        if (error) {
            console.error('Creem API error:', error);
            return NextResponse.json(
                { error: 'Failed to generate customer portal link' },
                { status: 500 }
            );
        }

        if (!data || !data.customer_portal_link) {
            console.error('No customer portal link in response:', data);
            return NextResponse.json(
                { error: 'Invalid response from billing provider' },
                { status: 500 }
            );
        }

        return NextResponse.json({
            customer_portal_link: data.customer_portal_link,
        });
    } catch (error) {
        console.error('Error generating customer portal link:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
