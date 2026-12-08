export const MERCHANTS = [
  { merchantId: "m01", name: "Harbor Bistro", merchantType: "restaurant", city: "New York" },
  { merchantId: "m02", name: "Osteria Verde", merchantType: "restaurant", city: "New York" },
  { merchantId: "m03", name: "Midtown Taproom", merchantType: "restaurant_bar", city: "New York" },
  { merchantId: "m04", name: "Tidal Grill & Raw Bar", merchantType: "restaurant", city: "Boston" },
  { merchantId: "m05", name: "Soho Comfort Kitchen", merchantType: "restaurant", city: "New York" },
  { merchantId: "m06", name: "Corner Mart Bodega", merchantType: "bodega", city: "Brooklyn" },
  { merchantId: "m07", name: "Lexington Ave Deli & Bodega", merchantType: "bodega", city: "New York" },
  { merchantId: "m08", name: "Astoria 24/7 Mini Mart", merchantType: "convenience_store", city: "Queens" },
  { merchantId: "m09", name: "Metro Express Market", merchantType: "convenience_store", city: "Jersey City" },
  { merchantId: "m10", name: "Cellar & Barrel Wine Shop", merchantType: "wine_shop", city: "New York" },
  { merchantId: "m11", name: "Park Slope Craft & Bottles", merchantType: "beverage_retailer", city: "Brooklyn" },
  { merchantId: "m12", name: "Volt & Signal Electronics", merchantType: "electronics_store", city: "New York" },
  { merchantId: "m13", name: "Circuit Hub Gadgets", merchantType: "electronics_store", city: "Chicago" },
  { merchantId: "m14", name: "Apex Audio & Tech", merchantType: "electronics_store", city: "San Francisco" },
  { merchantId: "m15", name: "Marquee Stage Tickets", merchantType: "ticket_vendor", city: "New York" },
  { merchantId: "m16", name: "Blue Note & Underground Box Office", merchantType: "live_venue", city: "New York" },
];

export const MERCHANT_MAP = Object.fromEntries(MERCHANTS.map((m) => [m.merchantId, m]));
