import { Schema, model, models } from 'mongoose';
import { PRICING_UNITS } from '@/lib/pricingUnits';

export enum OrderStatus {
  Pending = "pending",
  Confirmed = "confirmed",
  Shipped = "shipped",
  Delivered = "delivered",
  Cancelled = "cancelled"
}

export enum PaymentStatus {
  Pending = "pending",
  Paid = "paid",
}

export enum PaymentMethod {
  CashOnDelivery = "cash_on_delivery",
  Razorpay = "razorpay",
}

interface IPricing {
  quantity: number;
  unit: 'gm' | 'kg' | 'piece' | 'dozen' | 'ml' | 'mg' | 'l';
  price: number;
  sizeLabel?: string;
}

interface IOrderItem {
  productId: Schema.Types.ObjectId;
  productName: string; // Store product name for historical reference
  productImage: string; // Store product image for historical reference
  quantity: number;
  selectedPricing: IPricing;
  itemTotal: number; // Total for this item (selectedPricing.price * quantity)
}

interface IShippingAddress {
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  pincode?: string;
  landmark?: string;
}

export interface RefundRequest {
  id: string;
  amount: number; // paise
  reason: string;
  state: 'requested' | 'submitting' | 'pending' | 'processed' | 'failed' | 'rejected';
  requestedBy: string;
  requestedAt: Date;
  explanation?: string;
  reviewedBy?: string;
  reviewedAt?: Date;
  providerId?: string;
  finishedAt?: Date;
}

const refundSchema = new Schema<RefundRequest>({
  id: String, amount: Number, reason: String, state: String,
  explanation: String, requestedBy: String, requestedAt: Date, reviewedBy: String, reviewedAt: Date,
  providerId: String, finishedAt: Date,
}, { _id: false });

export interface IOrder {
  refundRequest?: RefundRequest;
  refundHistory?: RefundRequest[];
  _id?: string;
  orderId: string; // Custom order ID (e.g., ORD-2024-001)
  userId: string;
  userEmail?: string; // Store user email for reference
  items: IOrderItem[];
  shippingAddress: IShippingAddress;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  currency?: string;
  refundStatus?: 'none' | 'pending' | 'refunded';
  refundAmount?: number;
  processedRefundAmount?: number;
  subtotal: number; // Sum of all item totals
  shippingCost: number;
  tax: number;
  totalAmount: number; // subtotal + shippingCost + tax
  notes?: string; // Any special instructions from customer
  adminNotes?: string; // Internal notes for admin
  estimatedDelivery?: Date;
  deliveryAttemptedAt?: Date;
  deliveredAt?: Date;
  cancelledAt?: Date;
  cancellationReason?: string;
}

const PricingSchema = new Schema<IPricing>({
  quantity: { type: Number, required: true },
  unit: { 
    type: String, 
    enum: [...PRICING_UNITS],
    required: true 
  },
  price: { type: Number, required: true },
  sizeLabel: { type: String, trim: true, required: false },
});

const OrderItemSchema = new Schema<IOrderItem>({
  productId: { 
    type: Schema.Types.ObjectId, 
    required: true,
    ref: 'Product'
  },
  productName: { type: String, required: true },
  productImage: { type: String, required: true },
  quantity: { type: Number, required: true, min: 1 },
  selectedPricing: { 
    type: PricingSchema, 
    required: true 
  },
  itemTotal: { type: Number, required: true }
});

const ShippingAddressSchema = new Schema<IShippingAddress>({
  fullName: { type: String, required: true },
  phone: { type: String, required: true },
  addressLine1: { type: String, required: true },
  addressLine2: { type: String },
  city: { type: String, required: true },
  state: { type: String, required: true },
  pincode: { type: String },
  landmark: { type: String }
});

const OrderSchema = new Schema<IOrder>({
  orderId: { 
    type: String, 
    required: true, 
    unique: true 
  },
  userId: { type: String, required: true },
  userEmail: { type: String },
  items: { 
    type: [OrderItemSchema], 
    required: true,
    validate: {
      validator: function(v: IOrderItem[]) {
        return v && v.length > 0;
      },
      message: 'At least one item is required'
    }
  },
  shippingAddress: { 
    type: ShippingAddressSchema, 
    required: true 
  },
  orderStatus: {
    type: String,
    enum: Object.values(OrderStatus),
    default: OrderStatus.Confirmed
  },
  paymentStatus: {
    type: String,
    enum: Object.values(PaymentStatus),
    default: PaymentStatus.Pending
  },
  paymentMethod: {
    type: String,
    enum: Object.values(PaymentMethod),
    required: true
  },
  razorpayOrderId: { type: String, index: true, sparse: true },
  razorpayPaymentId: { type: String, unique: true, sparse: true },
  currency: { type: String, default: 'INR' },
  refundStatus: { type: String, enum: ['none', 'pending', 'refunded'], default: 'none' },
  refundAmount: { type: Number, default: 0 },
  processedRefundAmount: Number,
  refundRequest: refundSchema,
  refundHistory: { type: [refundSchema], default: undefined },
  subtotal: { type: Number, required: true },
  shippingCost: { type: Number, required: true, default: 0 },
  tax: { type: Number, required: true, default: 0 },
  totalAmount: { type: Number, required: true },
  notes: { type: String },
  adminNotes: { type: String },
  estimatedDelivery: { type: Date },
  deliveryAttemptedAt: Date,
  deliveredAt: { type: Date },
  cancelledAt: { type: Date },
  cancellationReason: { type: String }
}, {
  timestamps: true
});

// Improved pre-save hook with better error handling
OrderSchema.pre('save', async function (next) {
    if (this.isNew && !this.orderId) {
      try {
        // Cast `this.constructor` to the actual model type
        const OrderModel = this.constructor as typeof Order;
        const count = await OrderModel.countDocuments();
        const year = new Date().getFullYear();
        this.orderId = `ORD-${year}-${String(count + 1).padStart(4, '0')}`;
      } catch (error) {
        // Cast error to Error before passing to `next`
        return next(error as Error);
      }
    }
    next();
  });

export const Order = models.Order || model<IOrder>("Order", OrderSchema);