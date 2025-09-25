'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { CreditCard, TrendingUp } from 'lucide-react';

interface CreditData {
    available: number;
    total: number;
    used: number;
    subscription: number;
    bonus: number;
    percentage: number;
}

interface PlanData {
    name: string;
    displayName: string;
    status: string;
    isActive: boolean;
    price: string;
    monthlyCredits: number;
    currentPeriodEnd: string | null;
}

interface UserStatus {
    credits: CreditData;
    plan: PlanData;
}

export function SidebarCreditStatus() {
    const [userStatus, setUserStatus] = useState<UserStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [managingPlan, setManagingPlan] = useState(false);

    useEffect(() => {
        const fetchUserStatus = async () => {
            try {
                const response = await fetch('/api/user/credits');
                if (response.ok) {
                    const data = await response.json();
                    setUserStatus(data);
                }
            } catch (error) {
                console.error('Error fetching user status:', error);
            } finally {
                setLoading(false);
            }
        };

        fetchUserStatus();
    }, []);

    const handleManagePlan = async () => {
        setManagingPlan(true);
        try {
            const response = await fetch('/api/user/manage-plan', {
                method: 'POST',
            });

            if (response.ok) {
                const data = await response.json();
                if (data.customer_portal_link) {
                    // Open customer portal in new tab
                    window.open(data.customer_portal_link, '_blank', 'noopener,noreferrer');
                }
            } else {
                console.error('Failed to get customer portal link');
                // You could add a toast notification here
            }
        } catch (error) {
            console.error('Error opening customer portal:', error);
        } finally {
            setManagingPlan(false);
        }
    };

    if (loading) {
        return (
            <div className="p-3 space-y-3">
                <div className="h-4 bg-muted rounded animate-pulse" />
                <div className="h-2 bg-muted rounded animate-pulse" />
                <div className="h-3 bg-muted rounded animate-pulse w-3/4" />
            </div>
        );
    }

    if (!userStatus) {
        return null;
    }

    const { credits, plan } = userStatus;
    const isLowCredits = credits.available < 20;
    const creditColor = isLowCredits ? 'text-orange-600' : 'text-primary';

    return (
        <div className="p-3 space-y-3 border-b">
            {/* Plan Information */}
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-muted-foreground" />
                    <span className="font-medium text-sm">{plan.displayName} Plan</span>
                </div>
                <span
                    className={`text-xs px-2 py-1 rounded-full font-medium ${
                        plan.isActive
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-secondary text-secondary-foreground'
                    }`}
                >
                    {plan.isActive ? 'Active' : 'Inactive'}
                </span>
            </div>

            {/* Credits Information */}
            <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Credits</span>
                    <span className={`font-medium ${creditColor}`}>
                        {credits.available.toLocaleString()}/{credits.total.toLocaleString()}
                    </span>
                </div>

                {/* Progress Bar */}
                <div className="w-full bg-secondary h-2 rounded-full overflow-hidden">
                    <div
                        className={`h-full rounded-full transition-all ${
                            isLowCredits ? 'bg-orange-500' : 'bg-primary'
                        }`}
                        style={{ width: `${credits.percentage}%` }}
                    />
                </div>

                {/* Credit Breakdown */}
                <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Used: {credits.used.toLocaleString()}</span>
                    {credits.bonus > 0 && <span>Bonus: {credits.bonus.toLocaleString()}</span>}
                </div>
            </div>

            {/* Warning for Low Credits */}
            {isLowCredits && (
                <div className="flex items-center gap-2 p-2 bg-orange-50 dark:bg-orange-950/20 rounded-md">
                    <TrendingUp className="h-4 w-4 text-orange-600" />
                    <span className="text-xs text-orange-600">Low credits remaining</span>
                </div>
            )}

            {/* Plan Price */}
            {plan.isActive && (
                <div className="text-xs text-muted-foreground text-center">
                    {plan.price}/month • {plan.monthlyCredits.toLocaleString()} credits
                </div>
            )}

            {/* Upgrade/Manage Button */}
            {!plan.isActive ? (
                <Button size="sm" className="w-full text-xs" asChild>
                    <a
                        href="https://www.creem.io/test/payment/prod_2IVO0l9mdB3LYzdKYJRWQ7"
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        Upgrade Plan
                    </a>
                </Button>
            ) : (
                <Button
                    size="sm"
                    variant="outline"
                    className="w-full text-xs"
                    onClick={handleManagePlan}
                    disabled={managingPlan}
                >
                    {managingPlan ? 'Opening...' : 'Manage Plan'}
                </Button>
            )}
        </div>
    );
}
