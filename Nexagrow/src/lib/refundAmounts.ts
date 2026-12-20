// Round the refund once per payment, in paise, before subtracting partial refunds.
export function remainingRefund(total: number, processed: number) {
  return Math.max(0, Math.round(total * 97 / 100) - processed);
}

export function cancellationBalance(order: {
  paymentMethod: string; totalAmount: number; processedRefundAmount?: number;
}) {
  const processed = Math.round((order.processedRefundAmount ?? 0) * 100);
  const total = Math.round(order.totalAmount * 100);
  const due = order.paymentMethod === 'razorpay' ? remainingRefund(total, processed) : total - processed;
  return due > 0
    ? { refundStatus: 'pending' as const, refundAmount: due / 100 }
    : { refundStatus: 'refunded' as const, refundAmount: processed / 100 };
}
