'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSession } from '@/utils/getSession';
import { PlanSelection } from '@/components/partials/plan-selection';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { useCreditStore } from '@/lib/credit-store';

interface SubscriptionStatus {
    hasActiveSubscription: boolean;
    status: string | null;
}

interface JobResult {
    success: boolean;
    message: string;
    jobId?: string;
    creditsUsed?: number;
    remainingCredits?: number;
    error?: string;
    availableCredits?: number;
    requiredCredits?: number;
}

const Dashboard = () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const [session, setSession] = useState<any>(null);
    const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const router = useRouter();

    // Zustand store
    const { consumeCredits, isConsumingCredits, clearError, userStatus } = useCreditStore();

    useEffect(() => {
        const fetchSessionAndSubscription = async () => {
            try {
                // First check session
                const session = await getSession();

                if (!session?.data?.session) {
                    router.push('/login');
                    return;
                }

                setSession(session);
                console.log('🚀REciee ~ fetchSessionAndSubscription ~ session:', session);

                // Then check subscription status
                const response = await fetch('/api/user/subscription-status');
                if (response.ok) {
                    const subStatus = await response.json();
                    setSubscriptionStatus(subStatus);
                } else {
                    // If API fails, assume no subscription for safety
                    setSubscriptionStatus({ hasActiveSubscription: false, status: null });
                }
            } catch (error) {
                console.error('Error fetching user data:', error);
                setSubscriptionStatus({ hasActiveSubscription: false, status: null });
            } finally {
                setLoading(false);
            }
        };

        fetchSessionAndSubscription();
    }, [router]);

    const handleUseCredits = async () => {
        clearError();

        const result = await consumeCredits(10, 'generate_job', 'AI generation job completed');
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="text-lg">Loading...</div>
            </div>
        );
    }

    if (!session?.data?.session) {
        return null;
    }

    // Show plan selection if user doesn't have active subscription
    if (subscriptionStatus && !subscriptionStatus.hasActiveSubscription) {
        return <PlanSelection />;
    }

    const userName = session.data.user.name;

    return (
        <div className="max-w-4xl mx-auto">
            <h1 className="text-3xl font-bold mb-2">Welcome back, {userName}!</h1>
            <p className="text-muted-foreground mb-8">
                You&apos;re successfully logged in to your dashboard.
            </p>

            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-lg border bg-card p-6">
                    <h3 className="text-lg font-semibold mb-2">Quick Stats</h3>
                    <p className="text-sm text-muted-foreground">
                        Your dashboard overview will appear here.
                    </p>
                </div>

                <div className="rounded-lg border bg-card p-6">
                    <h3 className="text-lg font-semibold mb-2">Recent Activity</h3>
                    <p className="text-sm text-muted-foreground">
                        Your recent activities will be displayed here.
                    </p>
                </div>

                <div className="rounded-lg border bg-card p-6">
                    <h3 className="text-lg font-semibold mb-2">Settings</h3>
                    <p className="text-sm text-muted-foreground">
                        Manage your account settings and preferences.
                    </p>
                </div>
            </div>

            {/* Credit Usage Section */}
            <div className="mt-8">
                <div className="rounded-lg border bg-card p-6">
                    <h3 className="text-lg font-semibold mb-4">AI Generation</h3>
                    <p className="text-sm text-muted-foreground mb-4">
                        Use 10 credits to generate AI content. This will simulate a 2-second
                        processing job.
                    </p>

                    {!userStatus?.plan.isActive && (
                        <div className="mb-4 p-4 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800 rounded-lg">
                            <div className="flex items-center gap-2">
                                <div className="h-2 w-2 bg-red-500 rounded-full"></div>
                                <span className="text-sm text-red-800 dark:text-red-200 font-medium">
                                    Subscription Required
                                </span>
                            </div>
                            <p className="text-xs text-red-700 dark:text-red-300 mt-1">
                                You need an active subscription to use AI generation features.
                            </p>
                        </div>
                    )}

                    {/* Credit Status Display */}
                    {userStatus && (
                        <div className="mb-4 p-3 bg-muted rounded-lg">
                            <div className="flex justify-between items-center text-sm">
                                <span>Available Credits:</span>
                                <span
                                    className={`font-medium ${
                                        (userStatus.credits.available || 0) < 10
                                            ? 'text-orange-600'
                                            : 'text-primary'
                                    }`}
                                >
                                    {userStatus.credits.available || 0} /{' '}
                                    {userStatus.credits.total || 0}
                                </span>
                            </div>
                            {(userStatus.credits.available || 0) < 10 && (
                                <p className="text-xs text-orange-600 mt-1">
                                    You need at least 10 credits to use this feature.
                                </p>
                            )}
                            {!userStatus.plan.isActive && (
                                <p className="text-xs text-red-600 mt-1">
                                    You need an active subscription to use this feature.
                                </p>
                            )}
                        </div>
                    )}

                    <Button
                        onClick={handleUseCredits}
                        disabled={
                            isConsumingCredits ||
                            (userStatus?.credits.available || 0) < 10 ||
                            !userStatus?.plan.isActive
                        }
                        className="w-full sm:w-auto"
                    >
                        {isConsumingCredits ? (
                            <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Processing... (2s)
                            </>
                        ) : (
                            'Use 10 Credits'
                        )}
                    </Button>
                </div>
            </div>
        </div>
    );
};

export default Dashboard;
