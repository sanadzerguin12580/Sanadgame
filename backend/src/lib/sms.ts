import { env, isProduction } from '../config/env';
import { AppError } from './errors';
import { logger } from './logger';

export interface SmsProvider {
  readonly name: string;
  sendOtp(phone: string, code: string): Promise<void>;
}

export function maskPhone(phone: string): string {
  if (phone.length <= 5) return '*****';
  return `${phone.slice(0, 4)}*****${phone.slice(-2)}`;
}

/** Development provider. Prints the OTP to the server console instead of sending an SMS. */
export class ConsoleSmsProvider implements SmsProvider {
  readonly name = 'console';

  async sendOtp(phone: string, code: string): Promise<void> {
    if (isProduction) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Console SMS provider cannot be used in production');
    }
    // eslint-disable-next-line no-console
    console.log(`[sms:console] to=${maskPhone(phone)} code=${code} (valid for ${Math.round(300 / 60)} minutes)`);
  }
}

export class TwilioSmsProvider implements SmsProvider {
  readonly name = 'twilio';

  async sendOtp(phone: string, code: string): Promise<void> {
    const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM } = env;
    if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM) {
      throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'SMS provider is not configured');
    }
    const body = new URLSearchParams({ To: phone, From: TWILIO_FROM, Body: `Your verification code is ${code}. It expires in 5 minutes.` });
    let response: Response;
    try {
      response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(TWILIO_ACCOUNT_SID)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'Could not reach the SMS provider');
    }
    if (!response.ok) {
      logger.error({ status: response.status }, 'Twilio SMS request failed');
      throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'Could not send the verification SMS');
    }
  }
}

export class VonageSmsProvider implements SmsProvider {
  readonly name = 'vonage';

  async sendOtp(phone: string, code: string): Promise<void> {
    const { VONAGE_API_KEY, VONAGE_API_SECRET, VONAGE_FROM } = env;
    if (!VONAGE_API_KEY || !VONAGE_API_SECRET || !VONAGE_FROM) {
      throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'SMS provider is not configured');
    }
    const body = new URLSearchParams({
      api_key: VONAGE_API_KEY,
      api_secret: VONAGE_API_SECRET,
      to: phone.replace(/^\+/, ''),
      from: VONAGE_FROM,
      text: `Your verification code is ${code}. It expires in 5 minutes.`,
    });
    let response: Response;
    try {
      response = await fetch('https://rest.nexmo.com/sms/json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'Could not reach the SMS provider');
    }
    if (!response.ok) {
      logger.error({ status: response.status }, 'Vonage SMS request failed');
      throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'Could not send the verification SMS');
    }
    const payload = (await response.json()) as { messages?: Array<{ status?: string }> };
    const firstStatus = payload.messages?.[0]?.status;
    if (firstStatus !== '0') {
      logger.error({ status: firstStatus }, 'Vonage SMS rejected');
      throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'Could not send the verification SMS');
    }
  }
}

export function createSmsProvider(): SmsProvider {
  switch (env.SMS_PROVIDER) {
    case 'twilio':
      return new TwilioSmsProvider();
    case 'vonage':
      return new VonageSmsProvider();
    default:
      return new ConsoleSmsProvider();
  }
}
