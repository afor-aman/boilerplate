import * as crypto from 'crypto';

/**
 * Verifies the signature of incoming webhook payloads
 * @param payload - The raw payload from the webhook
 * @param signature - The signature from the request header
 * @param secret - The webhook secret
 * @returns boolean indicating if the signature is valid
 */
export function verifyWebhookSignature(
    payload: string,
    signature: string,
    secret: string
): boolean {
    console.log('Verifying webhook signature with:', {
        payloadLength: payload.length,
        signature,
        secretLength: secret.length,
    });

    try {
        const computedSignature = crypto.createHmac('sha256', secret).update(payload).digest('hex');

        console.log('Computed signature:', computedSignature);
        console.log('Received signature:', signature);

        const isValid = crypto.timingSafeEqual(
            Buffer.from(computedSignature),
            Buffer.from(signature)
        );

        console.log('Signature verification result:', isValid);
        return isValid;
    } catch (error) {
        console.error('Webhook signature verification failed:', error);
        return false;
    }
}
