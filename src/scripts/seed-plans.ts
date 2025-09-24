import { db } from '@/db/drizzle';
import { subscriptionPlans } from '@/db/schema';
import { CREDIT_PLANS } from '@/lib/credit-service';

async function seedSubscriptionPlans() {
    console.log('Seeding subscription plans...');

    try {
        // Clear existing plans
        await db.delete(subscriptionPlans);

        // Insert new plans
        await db.insert(subscriptionPlans).values([
            {
                id: 'starter',
                name: 'starter',
                monthlyCredits: CREDIT_PLANS.starter, // 100
                price: 999, // $9.99
                features: JSON.stringify([
                    '100 credits per month',
                    'Basic AI features',
                    'Email support',
                ]),
                isActive: true,
            },
            {
                id: 'pro',
                name: 'pro',
                monthlyCredits: CREDIT_PLANS.pro, // 500
                price: 2999, // $29.99
                features: JSON.stringify([
                    '500 credits per month',
                    'Advanced AI features',
                    'Priority support',
                    'API access',
                ]),
                isActive: true,
            },
            {
                id: 'ultimate',
                name: 'ultimate',
                monthlyCredits: CREDIT_PLANS.ultimate, // 1000
                price: 4999, // $49.99
                features: JSON.stringify([
                    '1000 credits per month',
                    'All AI features',
                    'Dedicated support',
                    'Premium API access',
                    'Custom integrations',
                ]),
                isActive: true,
            },
        ]);

        console.log('✅ Successfully seeded subscription plans:');
        console.log('- Starter: 100 credits/month - $9.99');
        console.log('- Pro: 500 credits/month - $29.99');
        console.log('- Ultimate: 1000 credits/month - $49.99');
        console.log('- One-time purchase: 400 credits');
    } catch (error) {
        console.error('❌ Failed to seed subscription plans:', error);
        throw error;
    }
}

// Run if called directly
if (require.main === module) {
    seedSubscriptionPlans()
        .then(() => {
            console.log('Seeding completed successfully!');
            process.exit(0);
        })
        .catch((error) => {
            console.error('Seeding failed:', error);
            process.exit(1);
        });
}

export { seedSubscriptionPlans };
