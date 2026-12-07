import { env } from '../env.js';

export interface SmsProvider {
  readonly name: string;
  send(to: string, text: string): Promise<{ delivered: boolean; simulated: boolean }>;
}

/**
 * Log provider. Prints the OTP to the server console so local development and
 * demos work with no gateway account. Never used in production - if
 * NODE_ENV=production and SMS_PROVIDER=log, the server refuses to start.
 */
class LogSmsProvider implements SmsProvider {
  readonly name = 'log';
  async send(to: string, text: string) {
    console.log(`[sms:log] to=${to} :: ${text}`);
    return { delivered: false, simulated: true };
  }
}

/**
 * Aferabesh (Ethiopian SMS gateway). Set SMS_PROVIDER=aferabesh and
 * SMS_PROVIDER_TOKEN. Documentation: https://aferabesh.com
 */
class AferabeshSmsProvider implements SmsProvider {
  readonly name = 'aferabesh';
  constructor(
    private readonly token: string,
    private readonly sender: string,
  ) {}
  async send(to: string, text: string) {
    const res = await fetch('https://api.aferabesh.com/v1/sms/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ from: this.sender, to, message: text }),
    });
    return { delivered: res.ok, simulated: false };
  }
}

/**
 * Ethio Telecom SMS API. Set SMS_PROVIDER=ethiotelecom and SMS_PROVIDER_TOKEN.
 */
class EthioTelecomSmsProvider implements SmsProvider {
  readonly name = 'ethiotelecom';
  constructor(
    private readonly token: string,
    private readonly sender: string,
  ) {}
  async send(to: string, text: string) {
    const res = await fetch('https://api.ethiotelecom.et/v1/sms/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ from: this.sender, to, message: text }),
    });
    return { delivered: res.ok, simulated: false };
  }
}

export const sms: SmsProvider =
  env.SMS_PROVIDER === 'aferabesh'
    ? new AferabeshSmsProvider(env.SMS_PROVIDER_TOKEN!, env.SMS_PROVIDER_SENDER ?? 'AddisGo')
    : env.SMS_PROVIDER === 'ethiotelecom'
      ? new EthioTelecomSmsProvider(env.SMS_PROVIDER_TOKEN!, env.SMS_PROVIDER_SENDER ?? 'AddisGo')
      : new LogSmsProvider();
