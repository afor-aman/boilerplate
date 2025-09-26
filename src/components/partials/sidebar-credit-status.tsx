'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { CreditCard, TrendingUp, Loader2, Plus } from 'lucide-react';
import { useCreditStore } from '@/lib/credit-store';

// Remove local interfaces since they're now in the store

export function SidebarCreditStatus() {
    const [managingPlan, setManagingPlan] = useState(false);

    // Zustand store
    const { userStatus, loading, fetchUserStatus, isConsumingCredits } = useCreditStore();

    useEffect(() => {
        fetchUserStatus();
    }, [fetchUserStatus]);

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
    const needsTopUp = credits.available < 50 && plan.isActive;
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
                    <div className="flex items-center gap-2">
                        <span
                            className={`font-medium transition-colors duration-300 ${creditColor}`}
                        >
                            {credits.available.toLocaleString()}/{credits.total.toLocaleString()}
                        </span>
                        {isConsumingCredits && (
                            <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
                        )}
                    </div>
                </div>

                {/* Progress Bar */}
                <div className="w-full bg-secondary h-2 rounded-full overflow-hidden">
                    <div
                        className={`h-full rounded-full transition-all duration-500 ease-out ${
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
                <div
                    className={`flex items-center gap-2 p-2 rounded-md ${
                        credits.available < 10
                            ? 'bg-red-50 dark:bg-red-950/20'
                            : 'bg-orange-50 dark:bg-orange-950/20'
                    }`}
                >
                    <TrendingUp
                        className={`h-4 w-4 ${
                            credits.available < 10 ? 'text-red-600' : 'text-orange-600'
                        }`}
                    />
                    <span
                        className={`text-xs ${
                            credits.available < 10 ? 'text-red-600' : 'text-orange-600'
                        }`}
                    >
                        {credits.available < 10
                            ? 'Critical: Very low credits'
                            : 'Low credits remaining'}
                    </span>
                </div>
            )}

            {/* Plan Price */}
            {plan.isActive && (
                <div className="text-xs text-muted-foreground text-center">
                    {plan.price}/month • {plan.monthlyCredits.toLocaleString()} credits
                </div>
            )}

            {/* Top-up Button for Low Credits */}
            {needsTopUp && (
                <Button
                    size="sm"
                    className="w-full text-xs bg-orange-600 hover:bg-orange-700 text-white mb-2"
                    asChild
                >
                    <a
                        href="https://www.creem.io/test/payment/prod_4Pqm1SdZu8vFirUAUDwz2u"
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        <Plus className="mr-1 h-3 w-3" />
                        Top Up Credits
                    </a>
                </Button>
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
