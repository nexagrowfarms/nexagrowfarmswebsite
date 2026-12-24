// All balances are calculated in paise, including the final partial refund.
export function remainingRefund(total: number, processed: number) {
  return Math.max(0, total - processed);
}

export function cancellationBalance(order: {
  totalAmount: number; processedRefundAmount?: number;
}) {
  const processed = Math.round((order.processedRefundAmount ?? 0) * 100);
  const total = Math.round(order.totalAmount * 100);
  const due = remainingRefund(total, processed);
  return due > 0
    ? { refundStatus: 'pending' as const, refundAmount: due / 100 }
    : { refundStatus: 'refunded' as const, refundAmount: processed / 100 };
}
