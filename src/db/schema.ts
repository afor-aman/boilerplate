import { pgTable, text, timestamp, boolean, integer, bigint } from 'drizzle-orm/pg-core';

export const user = pgTable('user', {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').default(false).notNull(),
    image: text('image'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
        .defaultNow()
        .$onUpdate(() => /* @__PURE__ */ new Date())
        .notNull(),
});

export const session = pgTable('session', {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
        .$onUpdate(() => /* @__PURE__ */ new Date())
        .notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
});

export const account = pgTable('account', {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
        .$onUpdate(() => /* @__PURE__ */ new Date())
        .notNull(),
});

export const verification = pgTable('verification', {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
        .defaultNow()
        .$onUpdate(() => /* @__PURE__ */ new Date())
        .notNull(),
});

export const jwks = pgTable('jwks', {
    id: text('id').primaryKey(),
    publicKey: text('public_key').notNull(),
    privateKey: text('private_key').notNull(),
    createdAt: timestamp('created_at').notNull(),
});

export const rateLimit = pgTable('rate_limit', {
    id: text('id').primaryKey(),
    key: text('key'),
    count: integer('count'),
    lastRequest: bigint('last_request', { mode: 'number' }),
});

export const subscription = pgTable('subscription', {
    id: text('id').primaryKey(),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    product: text('product').notNull(),
    providerCustomerId: text('provider_customer_id').notNull(),
    status: text('status').notNull(), // 'trialing', 'active', 'past_due', 'canceled', etc.
    currentPeriodStart: timestamp('current_period_start'),
    currentPeriodEnd: timestamp('current_period_end'),
    trialStart: timestamp('trial_start'),
    trialEnd: timestamp('trial_end'),
    lastPaymentDate: timestamp('last_payment_date'),
    lastTransactionId: text('last_transaction_id'),
    canceledAt: timestamp('canceled_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
        .defaultNow()
        .$onUpdate(() => /* @__PURE__ */ new Date())
        .notNull(),
});

export const onetimepurchase = pgTable('onetimepurchase', {
    id: text('id').primaryKey(),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    product: text('product').notNull(),
    providerCustomerId: text('provider_customer_id').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
        .defaultNow()
        .$onUpdate(() => /* @__PURE__ */ new Date())
        .notNull(),
});

export const payment = pgTable('payment', {
    id: text('id').primaryKey(),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    subscriptionId: text('subscription_id').references(() => subscription.id, {
        onDelete: 'set null',
    }),
    transactionId: text('transaction_id').notNull().unique(),
    orderId: text('order_id'),
    amount: integer('amount').notNull(), // Amount in cents
    currency: text('currency').notNull().default('USD'),
    status: text('status').notNull(), // 'paid', 'pending', 'failed', 'refunded'
    paymentMethod: text('payment_method'), // 'card', 'bank_transfer', etc.
    providerCustomerId: text('provider_customer_id').notNull(),
    description: text('description'),
    billingPeriodStart: timestamp('billing_period_start'),
    billingPeriodEnd: timestamp('billing_period_end'),
    paymentDate: timestamp('payment_date').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
        .defaultNow()
        .$onUpdate(() => /* @__PURE__ */ new Date())
        .notNull(),
});

export const webhookEvent = pgTable('webhook_event', {
    id: text('id').primaryKey(),
    eventType: text('event_type').notNull(),
    processedAt: timestamp('processed_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userCredits = pgTable('user_credits', {
    id: text('id').primaryKey(),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    totalCredits: integer('total_credits').notNull().default(0),
    usedCredits: integer('used_credits').notNull().default(0),
    availableCredits: integer('available_credits').notNull().default(0),
    subscriptionCredits: integer('subscription_credits').notNull().default(0), // Monthly allocation
    bonusCredits: integer('bonus_credits').notNull().default(0), // One-time purchases
    lastResetDate: timestamp('last_reset_date'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
        .defaultNow()
        .$onUpdate(() => /* @__PURE__ */ new Date())
        .notNull(),
});

export const creditUsage = pgTable('credit_usage', {
    id: text('id').primaryKey(),
    userId: text('user_id')
        .notNull()
        .references(() => user.id, { onDelete: 'cascade' }),
    action: text('action').notNull(), // 'api_call', 'image_generation', etc.
    creditsUsed: integer('credits_used').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const subscriptionPlans = pgTable('subscription_plans', {
    id: text('id').primaryKey(),
    name: text('name').notNull(), // 'starter', 'pro', 'ultimate'
    monthlyCredits: integer('monthly_credits').notNull(),
    price: integer('price').notNull(), // in cents
    features: text('features'), // JSON string of features
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const schema = {
    user,
    session,
    account,
    verification,
    jwks,
    rateLimit,
    subscription,
    onetimepurchase,
    payment,
    webhookEvent,
    userCredits,
    creditUsage,
    subscriptionPlans,
};
