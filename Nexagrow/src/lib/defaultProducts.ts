export interface DefaultProduct {
  name: string;
  description: string;
  image: string;
  type: string;
  gstPercentage: number;
  pricing: Array<{
    quantity: number;
    unit: import('./pricingUnits').PricingUnit;
    price: number;
    sizeLabel?: string;
  }>;
}

export const DEFAULT_PRODUCTS: DefaultProduct[] = [
  {
    name: "Moringa Leaf Powder (100g Sachet)",
    description: "Currently unavailable. Contact the farm for availability.",
    image: "/powder_packaging.webp",
    type: "popular",
    gstPercentage: 5,
    pricing: [
      { quantity: 100, unit: "gm", price: 299, sizeLabel: "100g Sachet" },
      { quantity: 200, unit: "gm", price: 549, sizeLabel: "Pack of 2 (200g)" },
      { quantity: 500, unit: "gm", price: 1249, sizeLabel: "Value Pack of 5 (500g)" },
    ],
  },
  {
    name: "Moringa Capsules (500mg)",
    description: "Currently unavailable. Contact the farm for availability.",
    image: "/capsule.webp",
    type: "healthy",
    gstPercentage: 12,
    pricing: [
      { quantity: 60, unit: "piece", price: 499, sizeLabel: "Bottle of 60 Veg Capsules" },
      { quantity: 120, unit: "piece", price: 899, sizeLabel: "Bottle of 120 Veg Capsules" },
    ],
  },
];

