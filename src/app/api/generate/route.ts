import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { CreditService } from '@/lib/credit-service';
import { headers } from 'next/headers';

export async function POST(request: NextRequest) {
    try {
        // 1. Check that the incoming API request is valid and authorized
        const headersList = await headers();
        const session = await auth.api.getSession({
            headers: headersList,
        });

        if (!session?.user?.id) {
            return NextResponse.json(
                { error: 'Unauthorized - Please log in to continue' },
                { status: 401 }
            );
        }

        const userId = session.user.id;
        const requiredCredits = 10;

        // 2. Check that user has 10 credits to perform a job
        const hasEnoughCredits = await CreditService.hasCredits(userId, requiredCredits);

        if (!hasEnoughCredits) {
            const userCredits = await CreditService.getUserCredits(userId);
            const availableCredits = userCredits?.availableCredits || 0;

            return NextResponse.json(
                {
                    error: 'Insufficient credits',
                    availableCredits,
                    requiredCredits,
                    message: `You need ${requiredCredits} credits to perform this action. You have ${availableCredits} credits available.`,
                },
                { status: 400 }
            );
        }

        // 3. Simulate the job for 2 seconds
        await new Promise((resolve) => setTimeout(resolve, 2000));

        // 4. Deduct the credit
        const creditResult = await CreditService.consumeCredits(
            userId,
            requiredCredits,
            'generate_job',
            'AI generation job completed'
        );

        if (!creditResult.success) {
            return NextResponse.json(
                { error: 'Failed to deduct credits. Please try again.' },
                { status: 500 }
            );
        }

        // 5. Send the response back with updated credit information
        const updatedCredits = await CreditService.getUserCredits(userId);

        return NextResponse.json({
            success: true,
            message: 'Job completed successfully!',
            jobId: `job_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            creditsUsed: requiredCredits,
            remainingCredits: creditResult.remainingCredits,
            creditInfo: updatedCredits
                ? {
                      available: updatedCredits.availableCredits,
                      total: updatedCredits.totalCredits,
                      used: updatedCredits.usedCredits,
                      subscription: updatedCredits.subscriptionCredits,
                      bonus: updatedCredits.bonusCredits,
                      percentage: Math.round(
                          (updatedCredits.availableCredits / updatedCredits.totalCredits) * 100
                      ),
                  }
                : null,
        });
    } catch (error) {
        console.error('Error in generate route:', error);
        return NextResponse.json(
            { error: 'Internal server error. Please try again later.' },
            { status: 500 }
        );
    }
}
