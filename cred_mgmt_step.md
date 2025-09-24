# 🎯 Credit Management System Implementation Guide

## Overview

This guide walks you through implementing a comprehensive credit-based access control system with subscription management, one-time credit purchases, and usage tracking.

---

## 📊 Step 1: Database Schema Extensions

### Question: What database tables do I need to add?

**Answer:** Add these three new tables to your `src/db/schema.ts`:

```typescript
// Add to src/db/schema.ts

// 1. User Credits Table - Tracks user's credit balance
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
        .$onUpdate(() => new Date())
        .notNull(),
});

// 2. Credit Usage Tracking - Audit trail of credit consumption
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

// 3. Subscription Plans - Define credit allocations per plan
export const subscriptionPlans = pgTable('subscription_plans', {
    id: text('id').primaryKey(),
    name: text('name').notNull(), // 'starter', 'pro', 'enterprise'
    monthlyCredits: integer('monthly_credits').notNull(),
    price: integer('price').notNull(), // in cents
    features: text('features'), // JSON string of features
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
});
```

**Don't forget to add these to your schema export:**

```typescript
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
    userCredits, // ← Add this
    creditUsage, // ← Add this
    subscriptionPlans, // ← Add this
};
```

---

## 🔧 Step 2: Credit Management Service

### Question: How do I create the core credit management logic?

**Answer:** Create `src/lib/credit-service.ts`:

```typescript
import { db } from '@/db/drizzle';
import { user, userCredits, creditUsage, subscription, subscriptionPlans } from '@/db/schema';
import { eq, and } from 'drizzle-orm';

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
                id: `usage_${Date.now()}_${userId}`,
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
                id: `bonus_${Date.now()}_${userId}`,
                userId,
                action: 'credit_purchase',
                creditsUsed: -amount, // Negative for addition
                description: `Bonus credits added: ${source}`,
            });
        });
    }

    /**
     * Reset monthly subscription credits
     */
    static async resetMonthlyCredits(userId: string) {
        // Get user's active subscription
        const activeSubscription = await db
            .select({
                subscription: subscription,
                plan: subscriptionPlans,
            })
            .from(subscription)
            .leftJoin(subscriptionPlans, eq(subscription.product, subscriptionPlans.name))
            .where(and(eq(subscription.userId, userId), eq(subscription.status, 'active')));

        if (!activeSubscription[0]) return;

        const monthlyCredits = activeSubscription[0].plan?.monthlyCredits || 0;

        return await db.transaction(async (tx) => {
            const userCreds = await tx
                .select()
                .from(userCredits)
                .where(eq(userCredits.userId, userId));

            if (userCreds[0]) {
                // Reset subscription credits, keep bonus credits
                const newTotal = monthlyCredits + userCreds[0].bonusCredits;
                const newAvailable = monthlyCredits + userCreds[0].bonusCredits;

                await tx
                    .update(userCredits)
                    .set({
                        subscriptionCredits: monthlyCredits,
                        totalCredits: newTotal,
                        availableCredits: newAvailable,
                        usedCredits: 0, // Reset usage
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
        });
    }
}
```

---

## 🛡️ Step 3: Access Control Middleware

### Question: How do I protect my API routes and check credits before allowing access?

**Answer:** Create `src/middleware/credit-middleware.ts`:

```typescript
import { NextRequest, NextResponse } from 'next/server';
import { CreditService } from '@/lib/credit-service';
import { getSession } from '@/utils/getSession'; // Your existing auth

export async function creditCheckMiddleware(req: NextRequest, requiredCredits: number = 1) {
    try {
        // Get current user session
        const session = await getSession();
        if (!session?.user?.id) {
            return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
        }

        // Check if user has enough credits
        const hasCredits = await CreditService.hasCredits(session.user.id, requiredCredits);

        if (!hasCredits) {
            const userCredits = await CreditService.getUserCredits(session.user.id);
            return NextResponse.json(
                {
                    error: 'Insufficient credits',
                    availableCredits: userCredits?.availableCredits || 0,
                    requiredCredits,
                },
                { status: 402 } // Payment Required
            );
        }

        return null; // Allow request to proceed
    } catch (error) {
        console.error('Credit check error:', error);
        return NextResponse.json({ error: 'Credit verification failed' }, { status: 500 });
    }
}
```

---

## 🔌 Step 4: Update Webhook Handlers

### Question: How do I integrate credit management with my existing webhook system?

**Answer:** Update your existing webhook handlers in `src/app/api/webhook/handle-payment/route.ts`:

**4.1. Add imports at the top:**

```typescript
import { CreditService } from '@/lib/credit-service';
import { userCredits } from '@/db/schema'; // Add this import
```

**4.2. Update `handleSubscriptionActive` function:**

```typescript
// Add this after creating the subscription
async function handleSubscriptionActive(subscriptionObject: any) {
    // ... existing code for subscription creation ...

    // Initialize credits for new subscription
    await CreditService.resetMonthlyCredits(foundUser.id);
    console.log('Initialized subscription credits for user:', foundUser.id);

    // ... rest of existing code ...
}
```

**4.3. Update `handleSubscriptionCanceled` function:**

```typescript
// Add this after canceling subscription
async function handleSubscriptionCanceled(subscriptionObject: any) {
    // ... existing cancellation code ...

    // Remove subscription credits but keep bonus credits
    const userCreds = await CreditService.getUserCredits(foundUser.id);
    if (userCreds) {
        await db
            .update(userCredits)
            .set({
                subscriptionCredits: 0,
                totalCredits: userCreds.bonusCredits,
                availableCredits: userCreds.bonusCredits,
                updatedAt: new Date(),
            })
            .where(eq(userCredits.userId, foundUser.id));

        console.log('Removed subscription credits for canceled user:', foundUser.id);
    }

    // ... rest of existing code ...
}
```

**4.4. Update `handleOneTimePayment` function:**

```typescript
// Add this after processing one-time payment
async function handleOneTimePayment(paymentData: any) {
    // ... existing payment processing code ...

    // Add bonus credits based on product purchased
    const { product, order, foundUser } = paymentData;

    // Define credit packages (you can move this to database later)
    const creditPackages: Record<string, number> = {
        credit_pack_50: 50,
        credit_pack_100: 100,
        credit_pack_500: 500,
        credit_pack_1000: 1000,
    };

    const creditsToAdd = creditPackages[product.name] || 0;

    if (creditsToAdd > 0) {
        await CreditService.addBonusCredits(
            foundUser.id,
            creditsToAdd,
            `One-time purchase: ${product.name}`
        );
        console.log(`Added ${creditsToAdd} bonus credits to user:`, foundUser.id);
    }

    // ... rest of existing code ...
}
```

---

## 📅 Step 5: Monthly Credit Reset System

### Question: How do I automatically reset subscription credits every month?

**Answer:** Create `src/app/api/cron/reset-credits/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { db } from '@/db/drizzle';
import { subscription, userCredits } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { CreditService } from '@/lib/credit-service';

export async function GET() {
    try {
        // Get all active subscriptions
        const activeSubscriptions = await db
            .select()
            .from(subscription)
            .where(eq(subscription.status, 'active'));

        let resetCount = 0;

        for (const sub of activeSubscriptions) {
            const userCreds = await db
                .select()
                .from(userCredits)
                .where(eq(userCredits.userId, sub.userId));

            const lastReset = userCreds[0]?.lastResetDate;
            const now = new Date();
            const oneMonthAgo = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate());

            // Reset if no previous reset or if last reset was over a month ago
            if (!lastReset || lastReset < oneMonthAgo) {
                await CreditService.resetMonthlyCredits(sub.userId);
                resetCount++;
                console.log(`Reset credits for user: ${sub.userId}`);
            }
        }

        return NextResponse.json({
            success: true,
            message: `Reset credits for ${resetCount} users`,
            resetCount,
        });
    } catch (error) {
        console.error('Credit reset job error:', error);
        return NextResponse.json({ error: 'Reset job failed' }, { status: 500 });
    }
}
```

**Setup cron job on your deployment platform:**

```bash
# Vercel cron (add to vercel.json)
{
  "crons": [
    {
      "path": "/api/cron/reset-credits",
      "schedule": "0 0 1 * *"
    }
  ]
}

# Or manual trigger monthly:
curl -X GET https://your-domain.com/api/cron/reset-credits
```

---

## 🎨 Step 6: Frontend Integration

### Question: How do I show credit information and protect frontend components?

**Answer:** Create frontend components:

**6.1. Credit Display Component (`src/components/CreditDisplay.tsx`):**

```typescript
'use client';

import { useState, useEffect } from 'react';

interface CreditInfo {
    availableCredits: number;
    totalCredits: number;
    usedCredits: number;
    subscriptionCredits: number;
    bonusCredits: number;
}

export function CreditDisplay() {
    const [credits, setCredits] = useState<CreditInfo | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        fetchCredits();
    }, []);

    const fetchCredits = async () => {
        try {
            const response = await fetch('/api/user/credits');
            if (response.ok) {
                const data = await response.json();
                setCredits(data);
            }
        } catch (error) {
            console.error('Failed to fetch credits:', error);
        } finally {
            setLoading(false);
        }
    };

    if (loading) return <div>Loading credits...</div>;
    if (!credits) return <div>Unable to load credits</div>;

    return (
        <div className="credit-display p-4 border rounded-lg">
            <h3 className="text-lg font-semibold mb-2">Your Credits</h3>
            <div className="space-y-1">
                <div className="flex justify-between">
                    <span>Available:</span>
                    <span className="font-bold">{credits.availableCredits}</span>
                </div>
                <div className="flex justify-between text-sm text-gray-600">
                    <span>Used this month:</span>
                    <span>{credits.usedCredits}</span>
                </div>
                <div className="flex justify-between text-sm text-gray-600">
                    <span>Subscription:</span>
                    <span>{credits.subscriptionCredits}</span>
                </div>
                <div className="flex justify-between text-sm text-gray-600">
                    <span>Bonus:</span>
                    <span>{credits.bonusCredits}</span>
                </div>
            </div>

            {credits.availableCredits === 0 && (
                <div className="mt-3 p-2 bg-red-100 text-red-700 rounded">
                    ⚠️ No credits remaining. Upgrade your plan or buy credits.
                </div>
            )}
        </div>
    );
}
```

**6.2. Credit Gate Component (`src/components/CreditGate.tsx`):**

```typescript
'use client';

import { useState, useEffect } from 'react';
import { CreditDisplay } from './CreditDisplay';

interface CreditGateProps {
    requiredCredits: number;
    children: React.ReactNode;
    fallback?: React.ReactNode;
}

export function CreditGate({ requiredCredits, children, fallback }: CreditGateProps) {
    const [hasCredits, setHasCredits] = useState<boolean | null>(null);

    useEffect(() => {
        checkCredits();
    }, [requiredCredits]);

    const checkCredits = async () => {
        try {
            const response = await fetch(`/api/user/check-credits?required=${requiredCredits}`);
            if (response.ok) {
                const { hasCredits } = await response.json();
                setHasCredits(hasCredits);
            } else {
                setHasCredits(false);
            }
        } catch (error) {
            console.error('Credit check failed:', error);
            setHasCredits(false);
        }
    };

    if (hasCredits === null) {
        return <div className="p-4">Checking credits...</div>;
    }

    if (!hasCredits) {
        return fallback || (
            <div className="p-6 border border-red-200 rounded-lg bg-red-50">
                <h3 className="text-lg font-semibold text-red-800 mb-2">Insufficient Credits</h3>
                <p className="text-red-600 mb-4">
                    You need {requiredCredits} credits to access this feature.
                </p>
                <CreditDisplay />
                <div className="mt-4 space-x-2">
                    <button
                        onClick={() => window.location.href = '/pricing'}
                        className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
                    >
                        Upgrade Plan
                    </button>
                    <button
                        onClick={() => window.location.href = '/buy-credits'}
                        className="px-4 py-2 border border-blue-600 text-blue-600 rounded hover:bg-blue-50"
                    >
                        Buy Credits
                    </button>
                </div>
            </div>
        );
    }

    return <>{children}</>;
}
```

---

## 🛣️ Step 7: API Routes for Credit Management

### Question: What API routes do I need to create for credit functionality?

**Answer:** Create these API routes:

**7.1. Get User Credits (`src/app/api/user/credits/route.ts`):**

```typescript
import { NextResponse } from 'next/server';
import { getSession } from '@/utils/getSession';
import { CreditService } from '@/lib/credit-service';

export async function GET() {
    try {
        const session = await getSession();
        if (!session?.user?.id) {
            return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
        }

        const credits = await CreditService.getUserCredits(session.user.id);

        if (!credits) {
            // Return default empty credits
            return NextResponse.json({
                availableCredits: 0,
                totalCredits: 0,
                usedCredits: 0,
                subscriptionCredits: 0,
                bonusCredits: 0,
            });
        }

        return NextResponse.json(credits);
    } catch (error) {
        console.error('Get credits error:', error);
        return NextResponse.json({ error: 'Failed to fetch credits' }, { status: 500 });
    }
}
```

**7.2. Check Credits (`src/app/api/user/check-credits/route.ts`):**

```typescript
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/utils/getSession';
import { CreditService } from '@/lib/credit-service';

export async function GET(req: NextRequest) {
    try {
        const session = await getSession();
        if (!session?.user?.id) {
            return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
        }

        const { searchParams } = new URL(req.url);
        const required = parseInt(searchParams.get('required') || '1');

        const hasCredits = await CreditService.hasCredits(session.user.id, required);

        return NextResponse.json({ hasCredits });
    } catch (error) {
        console.error('Check credits error:', error);
        return NextResponse.json({ error: 'Failed to check credits' }, { status: 500 });
    }
}
```

**7.3. Example Protected API Route (`src/app/api/ai/generate/route.ts`):**

```typescript
import { NextRequest, NextResponse } from 'next/server';
import { creditCheckMiddleware } from '@/middleware/credit-middleware';
import { CreditService } from '@/lib/credit-service';
import { getSession } from '@/utils/getSession';

export async function POST(req: NextRequest) {
    // Check credits first (AI generation costs 5 credits)
    const creditCheck = await creditCheckMiddleware(req, 5);
    if (creditCheck) return creditCheck;

    try {
        const session = await getSession();
        const userId = session!.user.id;

        // Consume credits before processing
        const consumption = await CreditService.consumeCredits(
            userId,
            5,
            'ai_generation',
            'AI image generation'
        );

        if (!consumption.success) {
            return NextResponse.json({ error: 'Failed to consume credits' }, { status: 402 });
        }

        // Your AI generation logic here
        const result = await generateAIContent(); // Your function

        return NextResponse.json({
            success: true,
            result,
            creditsRemaining: consumption.remainingCredits,
        });
    } catch (error) {
        console.error('AI generation error:', error);
        return NextResponse.json({ error: 'Generation failed' }, { status: 500 });
    }
}

// Placeholder for your AI logic
async function generateAIContent() {
    // Your AI generation implementation
    return { image_url: 'generated-image.jpg' };
}
```

---

## 📱 Step 8: Usage Examples

### Question: How do I use these components in my app?

**Answer:** Here are practical usage examples:

**8.1. Protecting a Page:**

```typescript
// src/app/ai-tools/page.tsx
import { CreditGate } from '@/components/CreditGate';
import { CreditDisplay } from '@/components/CreditDisplay';

export default function AIToolsPage() {
    return (
        <div className="container mx-auto p-6">
            <div className="mb-6">
                <CreditDisplay />
            </div>

            <CreditGate requiredCredits={1}>
                <div>
                    <h1 className="text-2xl font-bold mb-4">AI Tools</h1>
                    <p>Welcome to the AI tools section!</p>
                    {/* Your protected content */}
                </div>
            </CreditGate>
        </div>
    );
}
```

**8.2. Frontend Component with Credit Consumption:**

```typescript
// src/components/AIGenerator.tsx
'use client';

import { useState } from 'react';
import { CreditGate } from './CreditGate';

export function AIGenerator() {
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState(null);

    const generateAI = async () => {
        setLoading(true);
        try {
            const response = await fetch('/api/ai/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt: 'Generate something cool' }),
            });

            if (response.status === 402) {
                alert('Insufficient credits!');
                return;
            }

            const data = await response.json();
            setResult(data.result);
        } catch (error) {
            console.error('Generation failed:', error);
        } finally {
            setLoading(false);
        }
    };

    return (
        <CreditGate requiredCredits={5}>
            <div className="p-4 border rounded">
                <h3>AI Generator (5 credits)</h3>
                <button
                    onClick={generateAI}
                    disabled={loading}
                    className="mt-2 px-4 py-2 bg-blue-600 text-white rounded disabled:opacity-50"
                >
                    {loading ? 'Generating...' : 'Generate AI Content'}
                </button>

                {result && (
                    <div className="mt-4 p-2 bg-green-100 rounded">
                        Generated successfully!
                    </div>
                )}
            </div>
        </CreditGate>
    );
}
```

---

## 🗂️ Step 9: Subscription Plan Setup

### Question: How do I set up subscription plans with credit allocations?

**Answer:** Create initial subscription plans:

**9.1. Database Seed Script (`src/scripts/seed-plans.ts`):**

```typescript
import { db } from '@/db/drizzle';
import { subscriptionPlans } from '@/db/schema';

async function seedPlans() {
    await db.insert(subscriptionPlans).values([
        {
            id: 'starter',
            name: 'starter',
            monthlyCredits: 50,
            price: 999, // $9.99
            features: JSON.stringify(['50 credits/month', 'Basic support']),
            isActive: true,
        },
        {
            id: 'pro',
            name: 'pro',
            monthlyCredits: 100,
            price: 1999, // $19.99
            features: JSON.stringify([
                '100 credits/month',
                'Priority support',
                'Advanced features',
            ]),
            isActive: true,
        },
        {
            id: 'enterprise',
            name: 'enterprise',
            monthlyCredits: 500,
            price: 9999, // $99.99
            features: JSON.stringify(['500 credits/month', 'Dedicated support', 'All features']),
            isActive: true,
        },
    ]);

    console.log('Subscription plans seeded successfully!');
}

seedPlans().catch(console.error);
```

**9.2. Run the seed script:**

```bash
npx tsx src/scripts/seed-plans.ts
```

---

## ✅ Step 10: Testing & Verification

### Question: How do I test that everything is working correctly?

**Answer:** Follow this testing checklist:

**10.1. Database Testing:**

```sql
-- Check if tables were created
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
AND table_name IN ('user_credits', 'credit_usage', 'subscription_plans');

-- Check subscription plans
SELECT * FROM subscription_plans;

-- Check user credits (after subscription)
SELECT * FROM user_credits WHERE user_id = 'your-test-user-id';
```

**10.2. API Testing:**

```bash
# Test credit check
curl -X GET "http://localhost:3000/api/user/check-credits?required=5" \
  -H "Cookie: your-session-cookie"

# Test credit consumption
curl -X POST "http://localhost:3000/api/ai/generate" \
  -H "Content-Type: application/json" \
  -H "Cookie: your-session-cookie" \
  -d '{"prompt": "test"}'
```

**10.3. Manual Testing Steps:**

1. ✅ Register a new user
2. ✅ Subscribe to a plan via webhook
3. ✅ Check credits are allocated
4. ✅ Use a protected feature
5. ✅ Verify credits are consumed
6. ✅ Buy additional credits via one-time payment
7. ✅ Test monthly reset (manually trigger cron)
8. ✅ Cancel subscription and verify credit changes

---

## 🎯 Summary

### What you've implemented:

1. **Database Schema**: Credit tracking, usage logs, subscription plans
2. **Credit Service**: Core logic for credit management
3. **Access Control**: Middleware to protect routes
4. **Webhook Integration**: Automatic credit allocation and management
5. **Monthly Reset**: Automated subscription credit renewal
6. **Frontend Components**: Credit display and access gating
7. **API Routes**: Credit checking and management endpoints
8. **Testing Framework**: Verification and testing procedures

### Key Features:

- ✅ **Subscription Credits**: Monthly allocation based on plan
- ✅ **Bonus Credits**: One-time purchases for credit top-ups
- ✅ **Usage Tracking**: Complete audit trail of credit consumption
- ✅ **Access Control**: Automatic blocking when credits are insufficient
- ✅ **Monthly Reset**: Automatic renewal of subscription credits
- ✅ **Mixed Credits**: Users can have both subscription and bonus credits
- ✅ **Real-time Updates**: Frontend displays current credit status

### Next Steps:

1. Run database migrations for new tables
2. Seed subscription plans
3. Update your existing webhook handlers
4. Add credit gates to protected features
5. Test the complete flow
6. Deploy and monitor

Your credit management system is now production-ready! 🚀
