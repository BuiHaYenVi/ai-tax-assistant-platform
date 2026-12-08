// ==============================================================================
// OOP Strategy Pattern: Cổng thanh toán Sandbox (VNPay & MoMo) với HMAC-SHA256
// Hệ thống: ThuTra TNCN
// ==============================================================================

import crypto from 'crypto';

export type PaymentGatewayType = 'vnpay_sandbox' | 'momo_sandbox';

export interface PaymentCheckoutInput {
  txnRef: string;
  userId: string;
  amountVnd: number;
  orderInfo: string;
  returnUrl: string;
}

export interface PaymentCheckoutOutput {
  gateway: PaymentGatewayType;
  txnRef: string;
  amountVnd: number;
  signatureHmac: string;
  checkoutUrl: string;
}

export interface IPaymentGatewayStrategy {
  readonly gatewayName: PaymentGatewayType;
  createCheckout(input: PaymentCheckoutInput): PaymentCheckoutOutput;
  verifySignature(txnRef: string, amountVnd: number, userId: string, signatureHmac: string): boolean;
}

function getSandboxSecret(gateway: PaymentGatewayType): string {
  if (gateway === 'vnpay_sandbox') {
    return process.env.VNPAY_HASH_SECRET || 'THUTRA_VNPAY_SANDBOX_SECRET_2026';
  }
  return process.env.MOMO_SECRET_KEY || 'THUTRA_MOMO_SANDBOX_SECRET_2026';
}

function computeHmacSha256(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export class VNPaySandboxStrategy implements IPaymentGatewayStrategy {
  public readonly gatewayName: PaymentGatewayType = 'vnpay_sandbox';

  public createCheckout(input: PaymentCheckoutInput): PaymentCheckoutOutput {
    const rawData = `vnp_TxnRef=${input.txnRef}&vnp_Amount=${input.amountVnd}&vnp_User=${input.userId}`;
    const signatureHmac = computeHmacSha256(rawData, getSandboxSecret(this.gatewayName));
    const params = new URLSearchParams({
      vnp_TxnRef: input.txnRef,
      vnp_Amount: String(input.amountVnd * 100),
      vnp_OrderInfo: input.orderInfo,
      vnp_ReturnUrl: input.returnUrl,
      vnp_SecureHash: signatureHmac,
    });
    return {
      gateway: this.gatewayName,
      txnRef: input.txnRef,
      amountVnd: input.amountVnd,
      signatureHmac,
      checkoutUrl: `/sandbox-checkout/vnpay?${params.toString()}`,
    };
  }

  public verifySignature(txnRef: string, amountVnd: number, userId: string, signatureHmac: string): boolean {
    const rawData = `vnp_TxnRef=${txnRef}&vnp_Amount=${amountVnd}&vnp_User=${userId}`;
    const expected = computeHmacSha256(rawData, getSandboxSecret(this.gatewayName));
    return timingSafeEqualHex(expected, signatureHmac);
  }
}

export class MoMoSandboxStrategy implements IPaymentGatewayStrategy {
  public readonly gatewayName: PaymentGatewayType = 'momo_sandbox';

  public createCheckout(input: PaymentCheckoutInput): PaymentCheckoutOutput {
    const rawData = `orderId=${input.txnRef}&amount=${input.amountVnd}&extraData=${input.userId}`;
    const signatureHmac = computeHmacSha256(rawData, getSandboxSecret(this.gatewayName));
    const params = new URLSearchParams({
      orderId: input.txnRef,
      amount: String(input.amountVnd),
      orderInfo: input.orderInfo,
      redirectUrl: input.returnUrl,
      signature: signatureHmac,
    });
    return {
      gateway: this.gatewayName,
      txnRef: input.txnRef,
      amountVnd: input.amountVnd,
      signatureHmac,
      checkoutUrl: `/sandbox-checkout/momo?${params.toString()}`,
    };
  }

  public verifySignature(txnRef: string, amountVnd: number, userId: string, signatureHmac: string): boolean {
    const rawData = `orderId=${txnRef}&amount=${amountVnd}&extraData=${userId}`;
    const expected = computeHmacSha256(rawData, getSandboxSecret(this.gatewayName));
    return timingSafeEqualHex(expected, signatureHmac);
  }
}

export class PaymentGatewayFactory {
  public static getStrategy(gateway: PaymentGatewayType): IPaymentGatewayStrategy {
    if (gateway === 'vnpay_sandbox') {
      return new VNPaySandboxStrategy();
    }
    if (gateway === 'momo_sandbox') {
      return new MoMoSandboxStrategy();
    }
    throw new Error(`Cổng thanh toán không được hỗ trợ: ${gateway}`);
  }
}
