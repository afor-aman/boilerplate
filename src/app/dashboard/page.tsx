'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSession } from '@/utils/getSession';
import { PlanSelection } from '@/components/partials/plan-selection';

interface SubscriptionStatus {
    hasActiveSubscription: boolean;
    status: string | null;
}

const Dashboard = () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const [session, setSession] = useState<any>(null);
    const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const router = useRouter();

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

    const userEmail = session?.data?.session?.user?.email;
    const userName = userEmail ? userEmail.split('@')[0] : 'User';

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
        </div>
    );
};

export default Dashboard;
