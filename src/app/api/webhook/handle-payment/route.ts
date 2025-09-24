import { NextRequest, NextResponse } from 'next/server';
import { verifyWebhookSignature } from '@/lib/webhook-verifier';
import { db } from '@/db/drizzle';
import { user, subscription, payment } from '@/db/schema';
import { eq } from 'drizzle-orm';

// Validate required environment variables
if (!process.env.CREEM_WEBHOOK_SECRET) {
    throw new Error('CREEM_WEBHOOK_SECRET environment variable is required');
}
if (!process.env.CREEM_SIGNATURE_HEADER) {
    throw new Error('CREEM_SIGNATURE_HEADER environment variable is required');
}

const WEBHOOK_SECRET = process.env.CREEM_WEBHOOK_SECRET;
const SIGNATURE_HEADER = process.env.CREEM_SIGNATURE_HEADER;

export async function POST(req: NextRequest) {
    console.log('Received webhook request');
    try {
        // Get the signature from the header
        const signature = req.headers.get(SIGNATURE_HEADER);
        if (!signature) {
            console.log('Missing signature header');
            return NextResponse.json({ error: 'Missing signature header' }, { status: 401 });
        }

        // Get the raw payload
        const payload = await req.text();
        console.log('Webhook payload:', payload);

        // Verify the signature
        const isValid = verifyWebhookSignature(payload, signature, WEBHOOK_SECRET);

        if (!isValid) {
            console.log('Invalid webhook signature');
            return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
        }

        // Parse the payload
        const webhookData = JSON.parse(payload);

        // Extract payment details
        const { id: eventId, eventType, object } = webhookData;
        console.log('Processing webhook event:', { eventId, eventType });

        // Handle different event types
        if (eventType === 'subscription.active') {
            return await handleSubscriptionActive(object);
        } else if (eventType === 'subscription.paid') {
            return await handleSubscriptionPaid(object);
        } else if (eventType === 'subscription.canceled') {
            return await handleSubscriptionCanceled(object);
        } else if (eventType === 'subscription.update') {
            return await handleSubscriptionUpdate(object);
        } else if (eventType === 'checkout.completed') {
            return await handleCheckoutCompleted(object);
        }

        console.log('Unhandled event type:', eventType);
        // Return success for unhandled events
        return NextResponse.json({ received: true }, { status: 200 });
    } catch (error) {
        console.error('Webhook processing error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function handleCheckoutCompleted(checkoutObject: any) {
    console.log('Processing checkout completion:', checkoutObject);
    try {
        const { order, customer, product, subscription: subscriptionData } = checkoutObject;
        const { email } = customer;
        const { id: orderId, status } = order;
        const { id: customerId } = customer;
        const { billing_type, name: productName } = product || {};

        // Validate required fields
        if (!email || !orderId || !customerId) {
            console.log('Missing required fields:', { email, orderId, customerId });
            return NextResponse.json(
                { error: 'Missing required fields in checkout object' },
                { status: 400 }
            );
        }

        // Find user by email
        const users = await db.select().from(user).where(eq(user.email, email));

        if (users.length === 0) {
            console.log('User not found for email:', email);
            return NextResponse.json({ error: 'User not found' }, { status: 404 });
        }

        const foundUser = users[0];
        console.log('Found user:', foundUser.id);

        // Only process if payment was successful and it's a subscription
        if (status === 'paid' && billing_type === 'recurring' && subscriptionData) {
            console.log('Processing paid subscription order:', {
                orderId,
                subscriptionId: subscriptionData.id,
            });

            // Check if subscription already exists
            const existingSubscriptions = await db
                .select()
                .from(subscription)
                .where(eq(subscription.id, subscriptionData.id));

            if (existingSubscriptions.length === 0) {
                // Create subscription record
                await db.insert(subscription).values({
                    id: subscriptionData.id,
                    userId: foundUser.id,
                    product: productName || 'default',
                    providerCustomerId: customerId,
                    status: subscriptionData.status || 'active',
                    currentPeriodStart: subscriptionData.current_period_start_date
                        ? new Date(subscriptionData.current_period_start_date)
                        : undefined,
                    currentPeriodEnd: subscriptionData.current_period_end_date
                        ? new Date(subscriptionData.current_period_end_date)
                        : undefined,
                });
                console.log('Created subscription record from checkout:', subscriptionData.id);
            } else {
                console.log('Subscription already exists, skipping creation:', subscriptionData.id);
            }
        }

        return NextResponse.json({ received: true }, { status: 200 });
    } catch (error) {
        console.error('Error handling checkout completion:', error);
        return NextResponse.json(
            { error: 'Failed to process checkout completion' },
            { status: 500 }
        );
    }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function handleSubscriptionActive(subscriptionObject: any) {
    console.log('Processing subscription.active event:', subscriptionObject);
    try {
        const {
            id: subscriptionId,
            customer,
            product,
            status: subscriptionStatus,
        } = subscriptionObject;
        const { email } = customer;
        const { id: customerId } = customer;
        const { name: productName } = product || {};

        // Validate required fields
        if (!subscriptionId || !email || !customerId) {
            console.log('Missing required fields:', { subscriptionId, email, customerId });
            return NextResponse.json(
                { error: 'Missing required fields in subscription object' },
                { status: 400 }
            );
        }

        // Find user by email
        const users = await db.select().from(user).where(eq(user.email, email));

        if (users.length === 0) {
            console.log('User not found for email:', email);
            return NextResponse.json({ error: 'User not found' }, { status: 404 });
        }

        const foundUser = users[0];
        console.log('Found user:', foundUser.id);

        // Check if subscription already exists
        const existingSubscriptions = await db
            .select()
            .from(subscription)
            .where(eq(subscription.id, subscriptionId));

        if (existingSubscriptions.length > 0) {
            console.log('Updating existing subscription to active:', subscriptionId);
            // Update existing subscription
            await db
                .update(subscription)
                .set({
                    status: subscriptionStatus || 'active',
                    currentPeriodStart: subscriptionObject.current_period_start_date
                        ? new Date(subscriptionObject.current_period_start_date)
                        : undefined,
                    currentPeriodEnd: subscriptionObject.current_period_end_date
                        ? new Date(subscriptionObject.current_period_end_date)
                        : undefined,
                    updatedAt: new Date(),
                })
                .where(eq(subscription.id, subscriptionId));
        } else {
            console.log('Creating new active subscription:', subscriptionId);
            // Create new subscription
            await db.insert(subscription).values({
                id: subscriptionId,
                userId: foundUser.id,
                product: productName || 'default',
                providerCustomerId: customerId,
                status: subscriptionStatus || 'active',
                currentPeriodStart: subscriptionObject.current_period_start_date
                    ? new Date(subscriptionObject.current_period_start_date)
                    : undefined,
                currentPeriodEnd: subscriptionObject.current_period_end_date
                    ? new Date(subscriptionObject.current_period_end_date)
                    : undefined,
            });
        }

        return NextResponse.json({ received: true }, { status: 200 });
    } catch (error) {
        console.error('Error handling subscription.active event:', error);
        return NextResponse.json(
            { error: 'Failed to process subscription.active event' },
            { status: 500 }
        );
    }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function handleSubscriptionPaid(subscriptionObject: any) {
    console.log('Processing subscription.paid event:', subscriptionObject);
    try {
        const { id: subscriptionId, customer, last_transaction } = subscriptionObject;
        const { email } = customer;
        const { id: customerId } = customer;

        // Validate required fields
        if (!subscriptionId || !email || !customerId) {
            console.log('Missing required fields:', { subscriptionId, email, customerId });
            return NextResponse.json(
                { error: 'Missing required fields in subscription object' },
                { status: 400 }
            );
        }

        // Find user by email
        const users = await db.select().from(user).where(eq(user.email, email));

        if (users.length === 0) {
            console.log('User not found for email:', email);
            return NextResponse.json({ error: 'User not found' }, { status: 404 });
        }

        const foundUser = users[0];
        console.log('Found user for paid subscription:', foundUser.id);

        // Update subscription status to reflect payment
        const existingSubscriptions = await db
            .select()
            .from(subscription)
            .where(eq(subscription.id, subscriptionId));

        if (existingSubscriptions.length > 0) {
            console.log('Updating subscription payment status:', subscriptionId);

            // Update subscription
            await db
                .update(subscription)
                .set({
                    status: 'active', // Ensure status is active after payment
                    lastPaymentDate: new Date(),
                    lastTransactionId: last_transaction?.id || null,
                    currentPeriodStart: subscriptionObject.current_period_start_date
                        ? new Date(subscriptionObject.current_period_start_date)
                        : undefined,
                    currentPeriodEnd: subscriptionObject.current_period_end_date
                        ? new Date(subscriptionObject.current_period_end_date)
                        : undefined,
                    updatedAt: new Date(),
                })
                .where(eq(subscription.id, subscriptionId));

            // Create payment record if transaction details available
            if (last_transaction) {
                // Check if payment already exists to prevent duplicates
                const existingPayment = await db
                    .select()
                    .from(payment)
                    .where(eq(payment.transactionId, last_transaction.id));

                if (existingPayment.length === 0) {
                    await db.insert(payment).values({
                        id: `pay_${last_transaction.id}`,
                        userId: foundUser.id,
                        subscriptionId: subscriptionId,
                        transactionId: last_transaction.id,
                        orderId: last_transaction.order || null,
                        amount: last_transaction.amount || 0,
                        currency: last_transaction.currency || 'USD',
                        status: last_transaction.status || 'paid',
                        description: last_transaction.description || 'Subscription payment',
                        providerCustomerId: customerId,
                        billingPeriodStart: subscriptionObject.current_period_start_date
                            ? new Date(subscriptionObject.current_period_start_date)
                            : undefined,
                        billingPeriodEnd: subscriptionObject.current_period_end_date
                            ? new Date(subscriptionObject.current_period_end_date)
                            : undefined,
                        paymentDate: new Date(),
                    });
                    console.log('Created payment record:', last_transaction.id);
                } else {
                    console.log('Payment already exists, skipping creation:', last_transaction.id);
                }
            }
        } else {
            console.log('Subscription not found for payment update:', subscriptionId);
            // This shouldn't happen if subscription.active was processed first
            return NextResponse.json(
                { error: 'Subscription not found for payment update' },
                { status: 404 }
            );
        }

        console.log('Successfully processed subscription payment:', {
            subscriptionId,
            transactionId: last_transaction?.id,
            amount: last_transaction?.amount,
        });

        return NextResponse.json({ received: true }, { status: 200 });
    } catch (error) {
        console.error('Error handling subscription.paid event:', error);
        return NextResponse.json(
            { error: 'Failed to process subscription.paid event' },
            { status: 500 }
        );
    }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function handleSubscriptionCanceled(subscriptionObject: any) {
    console.log('Processing subscription.canceled event:', subscriptionObject);
    try {
        const { id: subscriptionId, customer, canceled_at } = subscriptionObject;
        const { email } = customer;
        const { id: customerId } = customer;

        // Validate required fields
        if (!subscriptionId || !email || !customerId) {
            console.log('Missing required fields:', { subscriptionId, email, customerId });
            return NextResponse.json(
                { error: 'Missing required fields in subscription object' },
                { status: 400 }
            );
        }

        // Find user by email
        const users = await db.select().from(user).where(eq(user.email, email));

        if (users.length === 0) {
            console.log('User not found for email:', email);
            return NextResponse.json({ error: 'User not found' }, { status: 404 });
        }

        const foundUser = users[0];
        console.log('Found user for canceled subscription:', foundUser.id);

        // Update subscription to canceled status
        const existingSubscriptions = await db
            .select()
            .from(subscription)
            .where(eq(subscription.id, subscriptionId));

        if (existingSubscriptions.length > 0) {
            console.log('Updating subscription to canceled:', subscriptionId);
            await db
                .update(subscription)
                .set({
                    status: 'canceled',
                    canceledAt: canceled_at ? new Date(canceled_at) : new Date(),
                    updatedAt: new Date(),
                })
                .where(eq(subscription.id, subscriptionId));

            console.log('Successfully canceled subscription:', {
                subscriptionId,
                canceledAt: canceled_at,
                userId: foundUser.id,
            });
        } else {
            console.log('Subscription not found for cancellation:', subscriptionId);
            return NextResponse.json(
                { error: 'Subscription not found for cancellation' },
                { status: 404 }
            );
        }

        return NextResponse.json({ received: true }, { status: 200 });
    } catch (error) {
        console.error('Error handling subscription.canceled event:', error);
        return NextResponse.json(
            { error: 'Failed to process subscription.canceled event' },
            { status: 500 }
        );
    }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function handleSubscriptionUpdate(subscriptionObject: any) {
    console.log('Processing subscription.update event:', subscriptionObject);
    try {
        const {
            id: subscriptionId,
            customer,
            product,
            status: subscriptionStatus,
            items,
        } = subscriptionObject;
        const { email } = customer;
        const { id: customerId } = customer;
        const { name: productName } = product || {};

        // Validate required fields
        if (!subscriptionId || !email || !customerId) {
            console.log('Missing required fields:', { subscriptionId, email, customerId });
            return NextResponse.json(
                { error: 'Missing required fields in subscription object' },
                { status: 400 }
            );
        }

        // Find user by email
        const users = await db.select().from(user).where(eq(user.email, email));

        if (users.length === 0) {
            console.log('User not found for email:', email);
            return NextResponse.json({ error: 'User not found' }, { status: 404 });
        }

        const foundUser = users[0];
        console.log('Found user for subscription update:', foundUser.id);

        // Update subscription
        const existingSubscriptions = await db
            .select()
            .from(subscription)
            .where(eq(subscription.id, subscriptionId));

        if (existingSubscriptions.length > 0) {
            console.log('Updating existing subscription:', subscriptionId);
            await db
                .update(subscription)
                .set({
                    status: subscriptionStatus || 'active',
                    product: productName || existingSubscriptions[0].product,
                    currentPeriodStart: subscriptionObject.current_period_start_date
                        ? new Date(subscriptionObject.current_period_start_date)
                        : undefined,
                    currentPeriodEnd: subscriptionObject.current_period_end_date
                        ? new Date(subscriptionObject.current_period_end_date)
                        : undefined,
                    updatedAt: new Date(),
                })
                .where(eq(subscription.id, subscriptionId));

            console.log('Successfully updated subscription:', {
                subscriptionId,
                newStatus: subscriptionStatus,
                newProduct: productName,
                itemsCount: items?.length || 0,
            });
        } else {
            console.log('Subscription not found for update, creating new one:', subscriptionId);
            // Create new subscription if it doesn't exist
            await db.insert(subscription).values({
                id: subscriptionId,
                userId: foundUser.id,
                product: productName || 'default',
                providerCustomerId: customerId,
                status: subscriptionStatus || 'active',
                currentPeriodStart: subscriptionObject.current_period_start_date
                    ? new Date(subscriptionObject.current_period_start_date)
                    : undefined,
                currentPeriodEnd: subscriptionObject.current_period_end_date
                    ? new Date(subscriptionObject.current_period_end_date)
                    : undefined,
            });

            console.log('Created new subscription during update:', subscriptionId);
        }

        return NextResponse.json({ received: true }, { status: 200 });
    } catch (error) {
        console.error('Error handling subscription.update event:', error);
        return NextResponse.json(
            { error: 'Failed to process subscription.update event' },
            { status: 500 }
        );
    }
}

// Helper function to check if a subscription might have payment issues
// function checkSubscriptionHealth(subscriptionData: any) {
//     const now = new Date();
//     const periodEnd = subscriptionData.currentPeriodEnd ? new Date(subscriptionData.currentPeriodEnd) : null;
//     const lastPayment = subscriptionData.lastPaymentDate ? new Date(subscriptionData.lastPaymentDate) : null;

//     // Check if subscription is past due (current period ended but no recent payment)
//     if (periodEnd && periodEnd < now) {
//         const daysSincePeriodEnd = Math.floor((now.getTime() - periodEnd.getTime()) / (1000 * 60 * 60 * 24));

//         if (daysSincePeriodEnd > 7) { // Grace period of 7 days
//             console.warn('Subscription may have payment issues:', {
//                 subscriptionId: subscriptionData.id,
//                 daysPastDue: daysSincePeriodEnd,
//                 lastPayment: lastPayment?.toISOString(),
//                 periodEnd: periodEnd.toISOString()
//             });
//             return 'potentially_failed';
//         }
//     }

//     return 'healthy';
// }
