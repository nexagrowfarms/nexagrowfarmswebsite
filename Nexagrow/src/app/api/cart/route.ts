import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { Cart } from '@/models/Cart';
import { Product } from '@/models/Product';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { Types } from 'mongoose';
import { formatPricingDisplayLabel } from '@/lib/pricingDisplay';


interface Pricing {
  quantity: number;
  unit: string;
  price: number;
  sizeLabel?: string;
}

interface CartDbItem {
  productId: Types.ObjectId;
  quantity: number;
  selectedPricing?: Pricing;
  _id?: string;
}

interface ProductData {
  _id: string;
  name: string;
  pricing?: Pricing[];
  image?: string;
  type?: string;
  price?: number;
  gstPercentage?: number;
}

interface CartItem {
  lineId?: string;
  product: {
    _id: string;
    name: string;
    price: number;
    originalPrice?: number;
    image?: string;
    size?: string;
    type?: string;
    gstPercentage?: number;
    pricing?: Pricing[];
  };
  quantity: number;
  selectedPricing?: Pricing;
}

function pack(product: ProductData, selected?: Pricing) {
  return product.pricing?.find(p => p.quantity === selected?.quantity &&
    p.unit === selected.unit && (p.sizeLabel || '') === (selected.sizeLabel || ''));
}

export async function GET() {
  try {
    await connectDB();
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const cart = await Cart.findOne({ userId });

    if (!cart) {
      return NextResponse.json({ items: [] });
    }

    // Manually populate items by fetching from Product collection
    const populatedItems: CartItem[] = [];

    for (const item of cart.items) {
      const productData: ProductData | null = await Product.findById(item.productId);

      if (productData) {
        // Keep stale lines removable. The quote handler rejects obsolete packs.
        const selectedPricing = pack(productData, item.selectedPricing) ??
          (productData.pricing?.length ? item.selectedPricing : undefined);
        const cartItem: CartItem = {
          lineId: item._id?.toString(),
          product: {
            _id: productData._id.toString(),
            name: productData.name,
            price: selectedPricing?.price || productData.price || (productData.pricing?.[0]?.price ?? 0),
            image: productData.image,
            size: item.selectedPricing 
              ? formatPricingDisplayLabel(item.selectedPricing, productData.name)
              : undefined,
            type: productData.type || 'latest',
            gstPercentage: productData.gstPercentage ?? 18,
            pricing: productData.pricing,
          },
          quantity: item.quantity,
          selectedPricing,
        };
        populatedItems.push(cartItem);
      } else {
      }
    }

    return NextResponse.json({ items: populatedItems });
  } catch (error) {
    console.error('GET /api/cart error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    await connectDB();
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { 
      productId, 
      quantity, 
      selectedPricing: requested, guestLineId
    }: { 
      productId: string; 
      quantity: number; 
      selectedPricing?: Pricing;
      guestLineId?: string;
    } = await req.json();
    
    
    if (!productId || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
      return NextResponse.json({ error: 'Invalid product ID or quantity' }, { status: 400 });
    }

    // Validate ObjectId format
    if (!Types.ObjectId.isValid(productId)) {
      return NextResponse.json({ error: 'Invalid product ID format' }, { status: 400 });
    }

    // Verify the product exists in Product collection
    const product = await Product.findById(productId);
    if (!product) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    const selectedPricing = pack(product, requested);
    if (product.pricing?.length && !selectedPricing) {
      return NextResponse.json({ error: 'Choose an available pack' }, { status: 400 });
    }

    if (guestLineId !== undefined && (typeof guestLineId !== 'string' || !/^[a-f0-9-]{36}$/i.test(guestLineId))) {
      return NextResponse.json({ error: 'Invalid guest line' }, { status: 400 });
    }
    let cart = await Cart.findOne({ userId });
    if (guestLineId && cart?.guestImports?.includes(guestLineId)) {
      return NextResponse.json({ success: true });
    }

    const cartItem: {
      productId: Types.ObjectId;
      quantity: number;
      selectedPricing?: Pricing;
    } = {
      productId: new Types.ObjectId(productId),
      quantity,
    };
    
    // Add pricing information if provided
    if (selectedPricing) {
      const row: Pricing = {
        quantity: selectedPricing.quantity,
        unit: selectedPricing.unit,
        price: selectedPricing.price,
      };
      const sl = typeof selectedPricing.sizeLabel === 'string' ? selectedPricing.sizeLabel.trim() : '';
      if (sl) row.sizeLabel = sl;
      cartItem.selectedPricing = row;
    }

    if (!cart) {
      cart = await Cart.create({ 
        userId, 
        guestImports: guestLineId ? [guestLineId] : [],
        items: [cartItem] 
      });
    } else {
      const existingItemIndex = cart.items.findIndex((item: CartDbItem) => {
        const sameProduct = item.productId.equals(productId);
        
        if (!selectedPricing && !item.selectedPricing) {
          return sameProduct; // Both have no pricing
        }
        
        if (selectedPricing && item.selectedPricing) {
          const sameSizeLabel = (item.selectedPricing.sizeLabel || '') === (selectedPricing.sizeLabel || '');
          return sameProduct &&
            item.selectedPricing.quantity === selectedPricing.quantity &&
            item.selectedPricing.unit === selectedPricing.unit &&
            sameSizeLabel;
        }
        
        return false; // One has pricing, other doesn't
      });


      if (existingItemIndex >= 0) {
        // Update existing item quantity
        if (cart.items[existingItemIndex].quantity + quantity > 100) {
          return NextResponse.json({ error: 'Maximum quantity is 100' }, { status: 400 });
        }
        cart.items[existingItemIndex].quantity += quantity;
      } else {
        // Add new item
        cart.items.push(cartItem);
      }
      
      if (guestLineId) cart.guestImports = [...(cart.guestImports || []).slice(-199), guestLineId];
      await cart.save();
    }

    return NextResponse.json({ success: true, message: 'Item added to cart' });
  } catch (error) {
    console.error('POST /api/cart error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    await connectDB();
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { productId, quantity, lineId, selectedPricing }: { selectedPricing?: Pricing; productId: string; quantity: number; lineId?: string } = await req.json();
    
    if (!lineId || !productId || !Number.isInteger(quantity) || quantity > 100 || quantity < 0) {
      return NextResponse.json({ error: 'Invalid product ID or quantity' }, { status: 400 });
    }

    // Validate ObjectId format
    if (!Types.ObjectId.isValid(productId)) {
      return NextResponse.json({ error: 'Invalid product ID format' }, { status: 400 });
    }

    const cart = await Cart.findOne({ userId });
    
    if (!cart) {
      return NextResponse.json({ error: 'Cart not found' }, { status: 404 });
    }

    const itemIndex = cart.items.findIndex((item: CartDbItem) =>
      item._id?.toString() === lineId && item.productId.equals(productId)
    );


    if (itemIndex === -1) {
      return NextResponse.json({ error: 'Item not found in cart' }, { status: 404 });
    }

    if (quantity === 0) {
      // Remove item if quantity is 0
      cart.items.splice(itemIndex, 1);
    } else {
      if (selectedPricing) {
        const product = await Product.findById(productId);
        const selected = product && pack(product, selectedPricing);
        if (!selected) return NextResponse.json({ error: 'Pack unavailable' }, { status: 409 });
        cart.items[itemIndex].selectedPricing = selected;
      }
      cart.items[itemIndex].quantity = quantity;
    }

    await cart.save();
    return NextResponse.json({ success: true, message: 'Cart updated successfully' });
  } catch (error) {
    console.error('PUT /api/cart error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    await connectDB();
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { productId, lineId }: { productId: string; lineId?: string } = await req.json();

    if (!productId || !lineId) {
      return NextResponse.json({ error: 'Product ID required' }, { status: 400 });
    }

    // Validate ObjectId format
    if (!Types.ObjectId.isValid(productId)) {
      return NextResponse.json({ error: 'Invalid product ID format' }, { status: 400 });
    }

    const cart = await Cart.findOne({ userId });
    
    if (cart) {
      const itemIndex = cart.items.findIndex((item: CartDbItem) =>
        item._id?.toString() === lineId && item.productId.equals(productId)
      );

      if (itemIndex >= 0) {
        cart.items.splice(itemIndex, 1);
        await cart.save();
      }
    }

    return NextResponse.json({ success: true, message: 'Item removed from cart' });
  } catch (error) {
    console.error('DELETE /api/cart error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}