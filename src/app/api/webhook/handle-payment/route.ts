import { NextRequest, NextResponse } from 'next/server';
import { verifyWebhookSignature } from '@/lib/webhook-verifier';
import { db } from '@/db/drizzle';
import { user, subscription, payment, webhookEvent, onetimepurchase } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { CreditService, ONE_TIME_CREDIT_AMOUNT } from '@/lib/credit-service';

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

        // Check if this event has already been processed (idempotency)
        if (await isEventAlreadyProcessed(eventId)) {
            console.log('Event already processed, returning success:', eventId);
            return NextResponse.json(
                { received: true, status: 'already_processed' },
                { status: 200 }
            );
        }

        // Mark event as being processed
        await markEventAsProcessed(eventId, eventType);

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
        const { user: foundUser, response: userErrorResponse } = await findUserByEmail(email);
        if (userErrorResponse) return userErrorResponse;

        // Process payment based on billing type
        if (status === 'paid') {
            if (billing_type === 'recurring' && subscriptionData) {
                // Handle subscription payment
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
                    console.log(
                        'Subscription already exists, skipping creation:',
                        subscriptionData.id
                    );
                }
            } else if (billing_type === 'onetime' || order.type === 'onetime') {
                // Handle one-time payment
                console.log('Processing one-time payment:', {
                    orderId,
                    amount: order.amount,
                    productName,
                });

                await handleOneTimePayment({
                    orderId,
                    order,
                    product,
                    customer,
                    foundUser,
                });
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
        const { user: foundUser, response: userErrorResponse } = await findUserByEmail(email);
        if (userErrorResponse) return userErrorResponse;

        // Check if subscription already exists first
        const existingSubscriptions = await db
            .select()
            .from(subscription)
            .where(eq(subscription.id, subscriptionId));

        if (existingSubscriptions.length > 0) {
            console.log('Subscription already exists, updating:', subscriptionId);
            // Update existing subscription
            await db
                .update(subscription)
                .set({
                    status: subscriptionStatus || 'active',
                    product: productName || 'default',
                    currentPeriodStart: subscriptionObject.current_period_start_date
                        ? new Date(subscriptionObject.current_period_start_date)
                        : undefined,
                    currentPeriodEnd: subscriptionObject.current_period_end_date
                        ? new Date(subscriptionObject.current_period_end_date)
                        : undefined,
                    trialStart: subscriptionObject.trial_start_date
                        ? new Date(subscriptionObject.trial_start_date)
                        : undefined,
                    trialEnd: subscriptionObject.trial_end_date
                        ? new Date(subscriptionObject.trial_end_date)
                        : undefined,
                    updatedAt: new Date(),
                })
                .where(eq(subscription.id, subscriptionId));
            console.log('Updated existing subscription:', subscriptionId);
        } else {
            try {
                // Try to create new subscription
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
                    trialStart: subscriptionObject.trial_start_date
                        ? new Date(subscriptionObject.trial_start_date)
                        : undefined,
                    trialEnd: subscriptionObject.trial_end_date
                        ? new Date(subscriptionObject.trial_end_date)
                        : undefined,
                });
                console.log('Created new subscription:', subscriptionId);
            } catch (insertError: any) {
                //eslint-disable-next-line @typescript-eslint/no-explicit-any
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                // If still fails due to race condition, try to update
                if (insertError?.code === '23505') {
                    console.log('Race condition detected, updating subscription:', subscriptionId);
                    await db
                        .update(subscription)
                        .set({
                            status: subscriptionStatus || 'active',
                            product: productName || 'default',
                            currentPeriodStart: subscriptionObject.current_period_start_date
                                ? new Date(subscriptionObject.current_period_start_date)
                                : undefined,
                            currentPeriodEnd: subscriptionObject.current_period_end_date
                                ? new Date(subscriptionObject.current_period_end_date)
                                : undefined,
                            trialStart: subscriptionObject.trial_start_date
                                ? new Date(subscriptionObject.trial_start_date)
                                : undefined,
                            trialEnd: subscriptionObject.trial_end_date
                                ? new Date(subscriptionObject.trial_end_date)
                                : undefined,
                            updatedAt: new Date(),
                        })
                        .where(eq(subscription.id, subscriptionId));
                } else {
                    throw insertError;
                }
            }
        }

        // Initialize credits for the subscription
        await CreditService.initializeSubscriptionCredits(foundUser.id, productName || 'starter');
        console.log(
            'Initialized subscription credits for user:',
            foundUser.id,
            'plan:',
            productName
        );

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
        const { user: foundUser, response: userErrorResponse } = await findUserByEmail(email);
        if (userErrorResponse) return userErrorResponse;

        // Update subscription status to reflect payment
        const existingSubscriptions = await db
            .select()
            .from(subscription)
            .where(eq(subscription.id, subscriptionId));

        if (existingSubscriptions.length > 0) {
            console.log('Updating subscription payment status:', subscriptionId);

            // Wrap subscription update and payment creation in a transaction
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
                        amount: last_transaction.amount_paid || last_transaction.amount || 0,
                        currency: last_transaction.currency || 'USD',
                        status: last_transaction.status || 'paid',
                        paymentMethod: getPaymentMethodFromTransaction(last_transaction),
                        description: last_transaction.description || 'Subscription payment',
                        providerCustomerId: customerId,
                        billingPeriodStart: subscriptionObject.current_period_start_date
                            ? new Date(subscriptionObject.current_period_start_date)
                            : undefined,
                        billingPeriodEnd: subscriptionObject.current_period_end_date
                            ? new Date(subscriptionObject.current_period_end_date)
                            : undefined,
                        paymentDate: last_transaction.created_at
                            ? new Date(last_transaction.created_at)
                            : new Date(),
                    });
                    console.log('Created payment record:', {
                        transactionId: last_transaction.id,
                        amount: last_transaction.amount_paid || last_transaction.amount,
                        status: last_transaction.status,
                        type: last_transaction.type,
                    });
                } else {
                    console.log('Payment already exists, skipping creation:', last_transaction.id);
                }
            }
        } else {
            console.log('Subscription not found, creating it with payment data:', subscriptionId);
            // Create the subscription record if it doesn't exist (payment came before subscription.active)
            const { product } = subscriptionObject;
            const productName = product?.name || 'default';

            try {
                await db.insert(subscription).values({
                    id: subscriptionId,
                    userId: foundUser.id,
                    product: productName,
                    providerCustomerId: customerId,
                    status: 'active', // Set to active since payment was successful
                    lastPaymentDate: new Date(),
                    lastTransactionId: last_transaction?.id || null,
                    currentPeriodStart: subscriptionObject.current_period_start_date
                        ? new Date(subscriptionObject.current_period_start_date)
                        : undefined,
                    currentPeriodEnd: subscriptionObject.current_period_end_date
                        ? new Date(subscriptionObject.current_period_end_date)
                        : undefined,
                });
                console.log('Created subscription from payment event:', subscriptionId);

                // Initialize credits for the new subscription
                await CreditService.initializeSubscriptionCredits(foundUser.id, productName);
                console.log('Initialized credits for subscription:', subscriptionId);
            } catch (insertError: any) {
                //eslint-disable-next-line @typescript-eslint/no-explicit-any
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                if (insertError?.code === '23505') {
                    console.log(
                        'Subscription was created by another process, updating with payment data:',
                        subscriptionId
                    );
                    // Another process created it, update with payment info
                    await db
                        .update(subscription)
                        .set({
                            status: 'active',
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
                } else {
                    throw insertError;
                }
            }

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
                        amount: last_transaction.amount_paid || last_transaction.amount || 0,
                        currency: last_transaction.currency || 'USD',
                        status: last_transaction.status || 'paid',
                        paymentMethod: getPaymentMethodFromTransaction(last_transaction),
                        description: last_transaction.description || 'Subscription payment',
                        providerCustomerId: customerId,
                        billingPeriodStart: subscriptionObject.current_period_start_date
                            ? new Date(subscriptionObject.current_period_start_date)
                            : undefined,
                        billingPeriodEnd: subscriptionObject.current_period_end_date
                            ? new Date(subscriptionObject.current_period_end_date)
                            : undefined,
                        paymentDate: last_transaction.created_at
                            ? new Date(last_transaction.created_at)
                            : new Date(),
                    });
                    console.log('Created payment record for new subscription:', {
                        transactionId: last_transaction.id,
                        amount: last_transaction.amount_paid || last_transaction.amount,
                    });
                } else {
                    console.log('Payment already exists, skipping creation:', last_transaction.id);
                }
            }
        }

        console.log('Successfully processed subscription payment:', {
            subscriptionId,
            transactionId: last_transaction?.id,
            amount: last_transaction?.amount,
        });

        // Check subscription health after payment processing
        const healthStatus = checkSubscriptionHealth({
            id: subscriptionId,
            currentPeriodEnd: subscriptionObject.current_period_end_date,
            lastPaymentDate: new Date(),
        });

        if (healthStatus !== 'healthy') {
            console.warn('Subscription health issue detected:', { subscriptionId, healthStatus });
        }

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
        const { user: foundUser, response: userErrorResponse } = await findUserByEmail(email);
        if (userErrorResponse) return userErrorResponse;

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

            // Remove subscription credits but keep bonus credits
            await CreditService.cancelSubscriptionCredits(foundUser.id);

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
        const { user: foundUser, response: userErrorResponse } = await findUserByEmail(email);
        if (userErrorResponse) return userErrorResponse;

        // Update subscription
        const existingSubscriptions = await db
            .select()
            .from(subscription)
            .where(eq(subscription.id, subscriptionId));

        if (existingSubscriptions.length > 0) {
            console.log('Updating existing subscription:', subscriptionId);
            const oldProduct = existingSubscriptions[0].product;
            const newProduct = productName || oldProduct;

            // Check if the plan has changed (upgrade/downgrade)
            const planChanged = oldProduct !== newProduct;

            await db
                .update(subscription)
                .set({
                    status: subscriptionStatus || 'active',
                    product: newProduct,
                    currentPeriodStart: subscriptionObject.current_period_start_date
                        ? new Date(subscriptionObject.current_period_start_date)
                        : undefined,
                    currentPeriodEnd: subscriptionObject.current_period_end_date
                        ? new Date(subscriptionObject.current_period_end_date)
                        : undefined,
                    updatedAt: new Date(),
                })
                .where(eq(subscription.id, subscriptionId));

            // If plan changed, update credits appropriately
            if (planChanged && newProduct) {
                console.log(`Plan changed from ${oldProduct} to ${newProduct}, updating credits`);
                await CreditService.upgradeSubscriptionPlan(foundUser.id, newProduct);
            }

            console.log('Successfully updated subscription:', {
                subscriptionId,
                newStatus: subscriptionStatus,
                oldProduct,
                newProduct,
                planChanged,
                itemsCount: items?.length || 0,
            });
        } else {
            console.log('Subscription not found for update, creating new one:', subscriptionId);
            const newProduct = productName || 'default';

            // Create new subscription if it doesn't exist
            await db.insert(subscription).values({
                id: subscriptionId,
                userId: foundUser.id,
                product: newProduct,
                providerCustomerId: customerId,
                status: subscriptionStatus || 'active',
                currentPeriodStart: subscriptionObject.current_period_start_date
                    ? new Date(subscriptionObject.current_period_start_date)
                    : undefined,
                currentPeriodEnd: subscriptionObject.current_period_end_date
                    ? new Date(subscriptionObject.current_period_end_date)
                    : undefined,
            });

            // Initialize credits for the new subscription
            await CreditService.initializeSubscriptionCredits(foundUser.id, newProduct);
            console.log(
                'Created new subscription during update and initialized credits:',
                subscriptionId
            );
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function handleOneTimePayment(paymentData: any) {
    console.log('Processing one-time payment:', paymentData);
    try {
        const { orderId, order, product, customer, foundUser } = paymentData;
        const { id: customerId } = customer;
        const { name: productName } = product || {};
        const { transaction: transactionId } = order;

        // Use database transaction to ensure atomicity
        // Check if one-time purchase already exists
        const existingPurchase = await db
            .select()
            .from(onetimepurchase)
            .where(eq(onetimepurchase.id, `otp_${orderId}`));

        if (existingPurchase.length === 0) {
            // Create one-time purchase record
            await db.insert(onetimepurchase).values({
                id: `otp_${orderId}`,
                userId: foundUser.id,
                product: productName || 'default',
                providerCustomerId: customerId,
            });
            console.log('Created one-time purchase record:', `otp_${orderId}`);
        } else {
            console.log('One-time purchase already exists, skipping creation:', `otp_${orderId}`);
        }

        // Check if payment record already exists
        const existingPayment = await db
            .select()
            .from(payment)
            .where(eq(payment.transactionId, transactionId));

        if (existingPayment.length === 0) {
            // Create payment record
            await db.insert(payment).values({
                id: `pay_${orderId}`,
                userId: foundUser.id,
                subscriptionId: null, // No subscription for one-time payments
                transactionId: transactionId,
                orderId: orderId,
                amount: order.amount_paid || order.amount || 0,
                currency: order.currency || 'USD',
                status: order.status || 'paid',
                paymentMethod: getPaymentMethodFromTransaction({ type: 'onetime' }),
                description: `One-time purchase - ${productName}`,
                providerCustomerId: customerId,
                billingPeriodStart: null, // No billing periods for one-time payments
                billingPeriodEnd: null,
                paymentDate: order.created_at ? new Date(order.created_at) : new Date(),
            });
            console.log('Created payment record for one-time purchase:', {
                transactionId,
                amount: order.amount_paid || order.amount,
                product: productName,
            });
        } else {
            console.log('Payment record already exists, skipping creation:', transactionId);
        }

        // Add bonus credits for one-time payment
        await CreditService.addBonusCredits(
            foundUser.id,
            ONE_TIME_CREDIT_AMOUNT,
            `One-time purchase: ${product.name || 'Credit Pack'}`
        );
        console.log(`Added ${ONE_TIME_CREDIT_AMOUNT} bonus credits to user:`, foundUser.id);

        return NextResponse.json({ received: true }, { status: 200 });
    } catch (error) {
        console.error('Error handling one-time payment:', error);
        return NextResponse.json({ error: 'Failed to process one-time payment' }, { status: 500 });
    }
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Finds a user by email and returns user data or error response
 * Used across all webhook handlers to reduce code duplication
 */
async function findUserByEmail(email: string) {
    try {
        const users = await db.select().from(user).where(eq(user.email, email));

        if (users.length === 0) {
            console.log('User not found for email:', email);
            return {
                user: null,
                response: NextResponse.json({ error: 'User not found' }, { status: 404 }),
            };
        }

        console.log('Found user:', users[0].id);
        return { user: users[0], response: null };
    } catch (error) {
        console.error('Error finding user by email:', error);
        return {
            user: null,
            response: NextResponse.json({ error: 'Database error' }, { status: 500 }),
        };
    }
}

// ============================================================================
// WEBHOOK IDEMPOTENCY FUNCTIONS
// ============================================================================

/**
 * Checks if a webhook event has already been processed
 * Prevents duplicate processing of webhook events
 */
async function isEventAlreadyProcessed(eventId: string): Promise<boolean> {
    try {
        const existingEvent = await db
            .select()
            .from(webhookEvent)
            .where(eq(webhookEvent.id, eventId));

        return existingEvent.length > 0;
    } catch (error) {
        console.error('Error checking event processing status:', error);
        return false; // Allow processing if check fails
    }
}

/**
 * Marks a webhook event as processed
 * Creates audit trail of processed events
 */
async function markEventAsProcessed(eventId: string, eventType: string): Promise<void> {
    try {
        await db.insert(webhookEvent).values({
            id: eventId,
            eventType: eventType,
        });
        console.log('Marked event as processed:', eventId);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (error: any) {
        // If it's a duplicate key error, that's actually fine - event was already marked
        if (error?.code === '23505') {
            console.log('Event was already marked as processed:', eventId);
        } else {
            console.error('Error marking event as processed:', error);
        }
        // Don't throw error - allow webhook processing to continue
    }
}

// ============================================================================
// PAYMENT PROCESSING FUNCTIONS
// ============================================================================

/**
 * Extracts payment method from transaction data
 * Maps transaction types to standardized payment methods
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getPaymentMethodFromTransaction(transaction: any): string | null {
    if (transaction.type) {
        switch (transaction.type.toLowerCase()) {
            case 'invoice':
                return 'card'; // Most invoices are paid by card
            case 'bank_transfer':
                return 'bank_transfer';
            case 'paypal':
                return 'paypal';
            case 'onetime':
                return 'card'; // Most one-time payments are by card
            default:
                return transaction.type;
        }
    }

    // Check for other payment method indicators
    if (transaction.payment_method_type) {
        return transaction.payment_method_type;
    }

    return null;
}

// ============================================================================
// SUBSCRIPTION HEALTH MONITORING
// ============================================================================

/**
 * Analyzes subscription health and identifies potential issues
 * Returns status: 'healthy', 'trial_active', 'trial_ending_soon',
 * 'trial_expired_no_payment', 'in_grace_period', 'past_due'
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function checkSubscriptionHealth(subscriptionData: any): string {
    const now = new Date();
    const periodEnd = subscriptionData.currentPeriodEnd
        ? new Date(subscriptionData.currentPeriodEnd)
        : null;
    const lastPayment = subscriptionData.lastPaymentDate
        ? new Date(subscriptionData.lastPaymentDate)
        : null;
    const trialEnd = subscriptionData.trialEnd ? new Date(subscriptionData.trialEnd) : null;

    // Check trial period status
    if (trialEnd && trialEnd > now) {
        const daysRemainingInTrial = Math.floor(
            (trialEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
        );

        if (daysRemainingInTrial <= 3) {
            console.info('Trial ending soon:', {
                subscriptionId: subscriptionData.id,
                daysRemaining: daysRemainingInTrial,
                trialEnd: trialEnd.toISOString(),
            });
            return 'trial_ending_soon';
        }

        return 'trial_active';
    }

    // Check if trial expired without payment
    if (trialEnd && trialEnd < now && !lastPayment) {
        console.warn('Trial ended without payment:', {
            subscriptionId: subscriptionData.id,
            trialEnd: trialEnd.toISOString(),
        });
        return 'trial_expired_no_payment';
    }

    // Check payment status for active subscriptions
    if (periodEnd && periodEnd < now) {
        const daysSincePeriodEnd = Math.floor(
            (now.getTime() - periodEnd.getTime()) / (1000 * 60 * 60 * 24)
        );

        if (daysSincePeriodEnd > 7) {
            // Grace period exceeded
            console.warn('Subscription past due:', {
                subscriptionId: subscriptionData.id,
                daysPastDue: daysSincePeriodEnd,
                lastPayment: lastPayment?.toISOString(),
                periodEnd: periodEnd.toISOString(),
            });
            return 'past_due';
        } else if (daysSincePeriodEnd > 0) {
            console.info('Subscription in grace period:', {
                subscriptionId: subscriptionData.id,
                daysInGrace: daysSincePeriodEnd,
            });
            return 'in_grace_period';
        }
    }

    return 'healthy';
}
