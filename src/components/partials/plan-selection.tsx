'use client';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Check } from 'lucide-react';

const plans = [
    {
        name: 'Starter',
        price: '$9',
        period: '/month',
        credits: '100 credits',
        features: ['100 monthly credits', 'Basic API access', 'Email support', 'Standard features'],
        popular: false,
        href: 'https://www.creem.io/test/payment/prod_2IVO0l9mdB3LYzdKYJRWQ7?variant=starter',
    },
    {
        name: 'Pro',
        price: '$29',
        period: '/month',
        credits: '500 credits',
        features: [
            '500 monthly credits',
            'Priority API access',
            'Priority support',
            'Advanced features',
            'Team collaboration',
        ],
        popular: true,
        href: 'https://www.creem.io/test/payment/prod_2IVO0l9mdB3LYzdKYJRWQ7?variant=pro',
    },
    {
        name: 'Ultimate',
        price: '$99',
        period: '/month',
        credits: '1000 credits',
        features: [
            '1000 monthly credits',
            'Unlimited API access',
            '24/7 phone support',
            'All premium features',
            'Custom integrations',
            'Dedicated account manager',
        ],
        popular: false,
        href: 'https://www.creem.io/test/payment/prod_2IVO0l9mdB3LYzdKYJRWQ7?variant=ultimate',
    },
];

export function PlanSelection() {
    return (
        <div className="max-w-6xl mx-auto p-8">
            <div className="text-center mb-12">
                <h1 className="text-4xl font-bold mb-4">Choose Your Plan</h1>
                <p className="text-xl text-muted-foreground mb-2">
                    To access your dashboard, please select a subscription plan
                </p>
                <p className="text-muted-foreground">
                    Start with any plan and upgrade or downgrade anytime
                </p>
            </div>

            <div className="grid md:grid-cols-3 gap-8">
                {plans.map((plan) => (
                    <Card
                        key={plan.name}
                        className={`relative p-8 ${
                            plan.popular ? 'border-primary shadow-lg scale-105' : 'border-border'
                        }`}
                    >
                        {plan.popular && (
                            <div className="absolute -top-4 left-1/2 transform -translate-x-1/2">
                                <span className="bg-primary text-primary-foreground px-4 py-1 rounded-full text-sm font-medium">
                                    Most Popular
                                </span>
                            </div>
                        )}

                        <div className="text-center mb-8">
                            <h3 className="text-2xl font-bold mb-2">{plan.name}</h3>
                            <div className="mb-2">
                                <span className="text-4xl font-bold">{plan.price}</span>
                                <span className="text-muted-foreground">{plan.period}</span>
                            </div>
                            <p className="text-lg font-medium text-primary">{plan.credits}</p>
                        </div>

                        <ul className="space-y-4 mb-8">
                            {plan.features.map((feature, index) => (
                                <li key={index} className="flex items-center gap-3">
                                    <Check className="h-5 w-5 text-primary flex-shrink-0" />
                                    <span className="text-sm">{feature}</span>
                                </li>
                            ))}
                        </ul>

                        <Button
                            className="w-full"
                            variant={plan.popular ? 'default' : 'outline'}
                            size="lg"
                            asChild
                        >
                            <a href={plan.href} target="_blank" rel="noopener noreferrer">
                                Get Started with {plan.name}
                            </a>
                        </Button>
                    </Card>
                ))}
            </div>

            <div className="text-center mt-12 p-6 bg-muted rounded-lg">
                <h3 className="text-lg font-semibold mb-2">Need a custom solution?</h3>
                <p className="text-muted-foreground mb-4">
                    Contact our sales team for enterprise pricing and custom features
                </p>
                <Button variant="outline">Contact Sales</Button>
            </div>
        </div>
    );
}
