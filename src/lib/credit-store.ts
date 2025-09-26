import { create } from 'zustand';
import { devtools, persist } from 'zustand/middleware';

export interface CreditData {
    available: number;
    total: number;
    used: number;
    subscription: number;
    bonus: number;
    percentage: number;
}

export interface PlanData {
    name: string;
    displayName: string;
    status: string;
    isActive: boolean;
    price: string;
    monthlyCredits: number;
    currentPeriodEnd: string | null;
}

export interface UserStatus {
    credits: CreditData;
    plan: PlanData;
}

interface CreditStore {
    // State
    userStatus: UserStatus | null;
    loading: boolean;
    error: string | null;
    isConsumingCredits: boolean; // Separate loading state for credit consumption

    // Actions
    fetchUserStatus: () => Promise<void>;
    updateCredits: (newCredits: CreditData) => void;
    consumeCredits: (
        amount: number,
        action: string,
        description?: string
    ) => Promise<{
        success: boolean;
        message: string;
        jobId?: string;
        creditsUsed?: number;
        remainingCredits?: number;
        error?: string;
        availableCredits?: number;
        requiredCredits?: number;
    }>;
    clearError: () => void;
    setLoading: (loading: boolean) => void;
    setConsumingCredits: (consuming: boolean) => void;
}

export const useCreditStore = create<CreditStore>()(
    devtools(
        persist(
            (set, get) => ({
                // Initial state
                userStatus: null,
                loading: false,
                error: null,
                isConsumingCredits: false,

                // Fetch user status from API
                fetchUserStatus: async () => {
                    set({ loading: true, error: null });
                    try {
                        const response = await fetch('/api/user/credits');
                        if (response.ok) {
                            const data = await response.json();
                            set({ userStatus: data, loading: false });
                        } else {
                            set({ error: 'Failed to fetch credits', loading: false });
                        }
                    } catch (error) {
                        console.error('Error fetching user status:', error);
                        set({ error: 'Network error', loading: false });
                    }
                },

                // Update credits locally (for optimistic updates)
                updateCredits: (newCredits: CreditData) => {
                    const currentStatus = get().userStatus;
                    if (currentStatus) {
                        set({
                            userStatus: {
                                ...currentStatus,
                                credits: newCredits,
                            },
                        });
                    }
                },

                // Set consuming credits state
                setConsumingCredits: (consuming: boolean) => set({ isConsumingCredits: consuming }),

                // Consume credits by calling the generate API
                consumeCredits: async (amount: number, action: string, description?: string) => {
                    const currentStatus = get().userStatus;
                    if (!currentStatus) {
                        return {
                            success: false,
                            message: 'User status not available',
                            error: 'No user data',
                        };
                    }

                    // Check if user has enough credits
                    if (currentStatus.credits.available < amount) {
                        return {
                            success: false,
                            message: `You need ${amount} credits to perform this action. You have ${currentStatus.credits.available} credits available.`,
                            error: 'Insufficient credits',
                            availableCredits: currentStatus.credits.available,
                            requiredCredits: amount,
                        };
                    }

                    // Optimistic update - immediately update the UI
                    const optimisticCredits: CreditData = {
                        ...currentStatus.credits,
                        available: currentStatus.credits.available - amount,
                        used: currentStatus.credits.used + amount,
                        percentage: Math.round(
                            ((currentStatus.credits.available - amount) /
                                currentStatus.credits.total) *
                                100
                        ),
                    };

                    get().updateCredits(optimisticCredits);
                    set({ isConsumingCredits: true, error: null });

                    try {
                        const response = await fetch('/api/generate', {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                            },
                        });

                        const result = await response.json();

                        if (result.success) {
                            // Update with actual server response
                            if (result.creditInfo) {
                                get().updateCredits(result.creditInfo);
                            }
                            set({ isConsumingCredits: false });
                        } else {
                            // Revert optimistic update on failure
                            get().updateCredits(currentStatus.credits);
                            set({
                                error: result.message || 'Failed to consume credits',
                                isConsumingCredits: false,
                            });
                        }

                        return result;
                    } catch (error) {
                        console.error('Error consuming credits:', error);
                        // Revert optimistic update on error
                        get().updateCredits(currentStatus.credits);
                        const errorResult = {
                            success: false,
                            message: 'Network error. Please try again.',
                            error: 'Network error',
                        };
                        set({ error: errorResult.message, isConsumingCredits: false });
                        return errorResult;
                    }
                },

                // Clear error state
                clearError: () => set({ error: null }),

                // Set loading state
                setLoading: (loading: boolean) => set({ loading }),
            }),
            {
                name: 'credit-store',
                // Only persist userStatus, not loading states
                partialize: (state) => ({ userStatus: state.userStatus }),
            }
        ),
        {
            name: 'credit-store',
        }
    )
);
