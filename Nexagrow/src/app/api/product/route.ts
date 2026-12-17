import { validGst, validPrice } from '@/lib/checkoutTotals';
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import cloudinary from "@/lib/cloudinary";
import { Product } from "@/models/Product";
import { isValidPricingUnit } from "@/lib/pricingUnits";
import { DEFAULT_PRODUCTS } from "@/lib/defaultProducts";
import { requireAdmin } from "@/lib/adminAuth";

interface Pricing {
  quantity: number;
  unit: string;
  price: number;
  sizeLabel?: string;
}

// GET: Read-only product listing (zero DB writes during browsing)
export async function GET() {
  try {
    const conn = await connectDB();

    if (conn) {
      const products = await Product.find({}).lean();
      if (products && products.length > 0) {
        const seenNames = new Set<string>();
        const uniqueProducts = [];
        for (const p of products) {
          const norm = (p.name || "").trim().toLowerCase();
          if (!seenNames.has(norm)) {
            seenNames.add(norm);
            uniqueProducts.push(p);
          }
        }
        return NextResponse.json(uniqueProducts, { status: 200 });
      }
    }

    // Fallback when DB is unreachable or empty: mark as unavailable for purchase
    const fallbackProducts = DEFAULT_PRODUCTS.map((prod, idx) => ({
      _id: `seed-product-${idx + 1}`,
      ...prod,
      isUnavailable: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
    return NextResponse.json(fallbackProducts, { status: 200 });
  } catch (error) {
    console.error("Get products error, returning fallback:", error);
    const fallbackProducts = DEFAULT_PRODUCTS.map((prod, idx) => ({
      _id: `seed-product-${idx + 1}`,
      ...prod,
      isUnavailable: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
    return NextResponse.json(fallbackProducts, { status: 200 });
  }
}

// POST: Create a new product
export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    const conn = await connectDB();
    if (!conn) {
      return NextResponse.json({ message: "Database connection unavailable" }, { status: 503 });
    }
  
    const body = await req.json();
    const { name, description, type = "latest", imageBase64, pricing, gstPercentage } = body;
    if (gstPercentage !== undefined && !validGst(gstPercentage)) {
      return NextResponse.json({ message: 'Invalid GST rate' }, { status: 400 });
    }

    // Validate required fields
    if (!name || !description) {
      return NextResponse.json({ message: "Name and description are required" }, { status: 400 });
    }

    // Validate pricing
    if (!pricing || !Array.isArray(pricing) || pricing.length === 0) {
      return NextResponse.json({ message: "At least one pricing option is required" }, { status: 400 });
    }

    // Validate each pricing option
    for (const price of pricing) {
      if (!Number.isFinite(price?.quantity) || price.quantity <= 0) {
        return NextResponse.json({ message: "All pricing options must have a valid quantity greater than 0" }, { status: 400 });
      }
      if (!validPrice(price.price)) {
        return NextResponse.json({ message: "Enter a positive base price with at most two decimal places" }, { status: 400 });
      }
      if (!isValidPricingUnit(price.unit)) {
        return NextResponse.json({ message: "Invalid pricing unit" }, { status: 400 });
      }
    }

    let imageUrl = "";
    if (imageBase64?.startsWith("data:image")) {
      try {
        const uploaded = await cloudinary.uploader.upload(imageBase64, {
          folder: "products",
        });
        imageUrl = uploaded.secure_url;
      } catch (err) {
        console.error("Cloudinary upload error:", err);
        return NextResponse.json({ message: "Failed to upload image" }, { status: 500 });
      }
    }

    // Validate that image is provided
    if (!imageUrl) {
      return NextResponse.json({ message: "Product image is required" }, { status: 400 });
    }

    const productData: Record<string, unknown> = {
      name,
      description,
      type,
      image: imageUrl,
      pricing: pricing.map((p: Pricing) => {
        const row: Record<string, unknown> = {
          quantity: Number(p.quantity),
          unit: p.unit,
          price: Number(p.price),
        };
        const sl = typeof p.sizeLabel === 'string' ? p.sizeLabel.trim() : '';
        if (sl) row.sizeLabel = sl;
        return row;
      })
    };
    if (gstPercentage !== undefined) {
      productData.gstPercentage = gstPercentage;
    }
    // Ensure product name is not duplicate
    const existingProduct = await Product.findOne({
      name: { $regex: new RegExp(`^${name.trim()}$`, 'i') }
    });
    if (existingProduct) {
      return NextResponse.json({ message: "A product with this name already exists in the database" }, { status: 409 });
    }

    const product = await Product.create(productData);

    return NextResponse.json(product, { status: 201 });
  } catch (error: unknown) {
    console.error("Create product error:", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to create product";
    return NextResponse.json({ message: errorMessage, error: String(error) }, { status: 500 });
  }
}

// DELETE: Delete product by ID (using query parameter)
export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;

    const conn = await connectDB();
    if (!conn) {
      return NextResponse.json({ message: "Database connection unavailable" }, { status: 503 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ message: "Missing product ID" }, { status: 400 });
    }

    if (!/^[0-9a-fA-F]{24}$/.test(id)) {
      return NextResponse.json({ message: "Invalid product ID format" }, { status: 400 });
    }

    const product = await Product.findById(id);
    if (!product) {
      return NextResponse.json({ message: "Product not found" }, { status: 404 });
    }

    // Delete image from Cloudinary
    if (product.image) {
      try {
        const urlParts = product.image.split('/');
        const publicIdWithExtension = urlParts[urlParts.length - 1];
        const publicId = `products/${publicIdWithExtension.split('.')[0]}`;
        
        await cloudinary.uploader.destroy(publicId);
      } catch (imageDeleteError) {
        console.error("Failed to delete image from Cloudinary:", imageDeleteError);
      }
    }

    await Product.findByIdAndDelete(id);

    return NextResponse.json({ message: "Product deleted successfully" }, { status: 200 });
  } catch (error) {
    console.error("Delete product error:", error);
    return NextResponse.json({ message: "Failed to delete product" }, { status: 500 });
  }
}