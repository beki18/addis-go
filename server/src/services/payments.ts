import { env } from '../env.js';

export type PaymentMethod = 'telebirr' | 'cbe_birr' | 'cash' | 'bank';

export interface PaymentIntent {
  provider: string;
  method: PaymentMethod;
  amountBirr: number;
  reference: string;
  /** A URL the driver opens to complete payment, when the provider supports it. */
  checkoutUrl: string | null;
  instructions: string;
}

export interface PaymentProvider {
  readonly name: string;
  createIntent(input: {
    driverId: number;
    amountBirr: number;
    method: PaymentMethod;
    months: number;
  }): Promise<PaymentIntent>;
  /**
   * Confirm a payment. The manual provider cannot confirm automatically -
   * an admin approves the receipt, which calls this.
   */
  confirm(reference: string): Promise<{ confirmed: boolean; note: string }>;
}

/**
 * Manual provider: the driver pays by Telebirr / CBE Birr / cash / bank
 * transfer and uploads the receipt. An admin reviews it in the panel and
 * approves, which activates the subscription.
 *
 * This is the default because it needs no merchant account and works with
 * intermittent connectivity - the reality for most drivers in Addis.
 */
class ManualPaymentProvider implements PaymentProvider {
  readonly name = 'manual';

  async createIntent(input: {
    driverId: number;
    amountBirr: number;
    method: PaymentMethod;
    months: number;
  }): Promise<PaymentIntent> {
    const reference = `AG-${input.driverId}-${Date.now().toString(36).toUpperCase()}`;
    const instructions = MANUAL_INSTRUCTIONS[input.method];
    return {
      provider: this.name,
      method: input.method,
      amountBirr: input.amountBirr,
      reference,
      checkoutUrl: null,
      instructions,
    };
  }

  async confirm(reference: string): Promise<{ confirmed: boolean; note: string }> {
    return { confirmed: true, note: `Payment ${reference} approved by an admin.` };
  }
}

const MANUAL_INSTRUCTIONS: Record<PaymentMethod, string> = {
  telebirr:
    'Send the exact amount to the Addis Go Telebirr number from the driver panel, then upload a screenshot of the payment and enter the transaction reference.',
  cbe_birr:
    'Transfer the exact amount to the Addis Go CBE Birr account from the driver panel, then upload a screenshot of the payment and enter the transaction reference.',
  cash: 'Pay at the Addis Go office (Bole Medhanialem) and upload the signed receipt, or ask the driver to confirm your payment in person.',
  bank: 'Transfer to the Addis Go bank account, then upload the bank transfer slip and enter the reference.',
};

export const payment: PaymentProvider =
  env.PAYMENT_PROVIDER === 'manual' ? new ManualPaymentProvider() : new ManualPaymentProvider();

export const MANUAL_PROVIDER = new ManualPaymentProvider();
