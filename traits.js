// What a place IS, as a list of traits — the raw material for taste theses.
//
// Sources today: Google place type, price, and "atmosphere" attributes (outdoor seating,
// live music, cocktails…), plus words in Google's summaries where they exist (US/UK/India).
// Later: Gemini with Maps grounding adds vibe, aesthetic, menu and review themes
// (see docs/ROADMAP.md) by returning more trait ids through `extraTraits`.

// ---------- categories: likes only teach the thesis of their own category ----------

const CATEGORY_RULES = [
  ["bar", ["bar", "pub", "wine_bar", "cocktail_bar", "night_club", "brewery", "lounge_bar", "sports_bar", "beer_garden", "brewpub", "karaoke"]],
  ["cafe", ["cafe", "coffee_shop", "tea_house", "bakery", "coffee_stand", "cat_cafe", "dessert_shop", "ice_cream_shop", "juice_shop"]],
  ["bookstore", ["book_store", "library"]],
  ["museum", ["museum", "art_gallery", "art_museum", "history_museum", "cultural_center", "planetarium"]],
  ["outdoors", ["park", "beach", "garden", "hiking_area", "national_park", "botanical_garden", "nature_preserve", "playground", "marina", "lake", "scenic_spot"]],
  ["sight", ["tourist_attraction", "historical_landmark", "monument", "church", "castle", "historical_place", "plaza", "observation_deck", "landmark"]],
  ["hotel", ["lodging", "hotel", "hostel", "bed_and_breakfast", "resort_hotel", "guest_house"]],
  ["shop", ["store", "shopping_mall", "market", "clothing_store", "gift_shop", "supermarket", "department_store", "farmers_market"]],
  ["restaurant", ["restaurant", "food", "meal_takeaway", "fast_food_restaurant"]],
];

export const CATEGORY_LABELS = {
  bar: "Bars", cafe: "Cafés", bookstore: "Bookstores", museum: "Museums & galleries",
  outdoors: "Parks & outdoors", sight: "Sights", hotel: "Places to stay", shop: "Shops",
  restaurant: "Restaurants", other: "Other places",
};

/** Category of a place: its primary type first, then its other types in order. */
export function categoryOf(place) {
  const types = [place.type, ...(place.types || [])].filter(Boolean);
  for (const t of types) {
    for (const [cat, list] of CATEGORY_RULES) {
      if (list.includes(t) || (cat === "restaurant" && t.endsWith("_restaurant")) ||
          (cat === "shop" && t.endsWith("_store") && t !== "book_store")) return cat;
    }
  }
  return "other";
}

// ---------- traits ----------

// Every trait id has a label and a group (the group is only for display).
export const TRAITS = {
  // price
  "price:1": { label: "Inexpensive", group: "Price" },
  "price:2": { label: "Mid-priced", group: "Price" },
  "price:3": { label: "Pricey", group: "Price" },
  "price:4": { label: "Splurge", group: "Price" },
  // setting & amenities (Google atmosphere attributes)
  outdoor: { label: "Outdoor seating", group: "Setting" },
  live_music: { label: "Live music", group: "Setting" },
  sports_tv: { label: "Sports on TV", group: "Setting" },
  dogs: { label: "Dog-friendly", group: "Setting" },
  groups: { label: "Good for groups", group: "Setting" },
  kids: { label: "Kid-friendly", group: "Setting" },
  reservations: { label: "Takes reservations", group: "Setting" },
  // menu
  cocktails: { label: "Cocktails", group: "Menu" },
  wine: { label: "Wine", group: "Menu" },
  beer: { label: "Beer", group: "Menu" },
  coffee: { label: "Coffee", group: "Menu" },
  breakfast: { label: "Breakfast", group: "Menu" },
  brunch: { label: "Brunch", group: "Menu" },
  dessert: { label: "Desserts", group: "Menu" },
  vegetarian: { label: "Vegetarian options", group: "Menu" },
  // character, from summary text (and Gemini later)
  cozy: { label: "Cozy / intimate", group: "Vibe" },
  lively: { label: "Lively", group: "Vibe" },
  quiet: { label: "Quiet / calm", group: "Vibe" },
  views: { label: "Views / terrace", group: "Vibe" },
  historic: { label: "Historic / traditional", group: "Vibe" },
  modern: { label: "Modern / minimalist", group: "Vibe" },
  quirky: { label: "Quirky / vintage", group: "Vibe" },
  upscale: { label: "Upscale", group: "Vibe" },
  casual: { label: "Casual / no-frills", group: "Vibe" },
  local: { label: "Neighbourhood local", group: "Vibe" },
  craft: { label: "Craft / artisan", group: "Vibe" },
  romantic: { label: "Romantic", group: "Vibe" },
  // reputation
  top_rated: { label: "Highly rated", group: "Reputation" },
  hidden_gem: { label: "Hidden gem (few reviews, high rating)", group: "Reputation" },
  very_popular: { label: "Very popular", group: "Reputation" },
};

const ATTRIBUTE_TRAITS = {
  hasOutdoorSeating: "outdoor", hasLiveMusic: "live_music", isGoodForWatchingSports: "sports_tv",
  allowsDogs: "dogs", isGoodForGroups: "groups", isGoodForChildren: "kids", isReservable: "reservations",
  servesCocktails: "cocktails", servesWine: "wine", servesBeer: "beer", servesCoffee: "coffee",
  servesBreakfast: "breakfast", servesBrunch: "brunch", servesDessert: "dessert",
  servesVegetarianFood: "vegetarian",
};

export const ATTRIBUTE_FIELDS = Object.keys(ATTRIBUTE_TRAITS);

const PRICE = { INEXPENSIVE: 1, MODERATE: 2, EXPENSIVE: 3, VERY_EXPENSIVE: 4 };

const VIBE_WORDS = {
  cozy: /\b(cozy|cosy|intimate|snug|homey|warm atmosphere)\b/i,
  lively: /\b(lively|buzzing|vibrant|energetic|bustling|party)\b/i,
  quiet: /\b(quiet|calm|peaceful|relaxed|tranquil|serene)\b/i,
  views: /\b(views?|rooftop|terrace|overlook|seaside|waterfront|sea ?front)\b/i,
  historic: /\b(historic|traditional|centuries|heritage|old-world|classic)\b/i,
  modern: /\b(modern|contemporary|sleek|minimalist)\b/i,
  quirky: /\b(vintage|retro|quirky|eclectic|bohemian|kitsch)\b/i,
  upscale: /\b(upscale|elegant|chic|refined|fine dining|sophisticated)\b/i,
  casual: /\b(casual|laid-back|no-frills|down-to-earth|unpretentious)\b/i,
  local: /\b(locals?|neighbou?rhood)\b/i,
  craft: /\b(craft|artisan|homemade|house-made|handmade)\b/i,
  romantic: /\b(romantic|candlelit|date night)\b/i,
};

/** Trait ids for a place (as produced by rank() in app.js). */
export function traitsOf(place) {
  const out = new Set();

  // The specific kind of place is itself a trait within its category ("Cocktail Bar").
  if (place.type) out.add(`type:${place.type}`);

  const p = PRICE[place.priceLevel];
  if (p) out.add(`price:${p}`);

  for (const [field, trait] of Object.entries(ATTRIBUTE_TRAITS)) {
    if (place.attrs?.[field] === true) out.add(trait);
  }

  const text = (place.summaries || []).join(" ");
  if (text) for (const [trait, re] of Object.entries(VIBE_WORDS)) if (re.test(text)) out.add(trait);

  if (place.rating >= 4.6 && place.reviews >= 50) out.add("top_rated");
  if (place.rating >= 4.5 && place.reviews >= 20 && place.reviews < 300) out.add("hidden_gem");
  if (place.reviews >= 3000) out.add("very_popular");

  for (const t of place.extraTraits || []) out.add(t);
  return [...out];
}

export function traitLabel(id, place) {
  if (id.startsWith("type:")) {
    return (place && place.type === id.slice(5) && place.typeName) ||
      id.slice(5).replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  }
  return TRAITS[id]?.label || id;
}

export function traitGroup(id) {
  return id.startsWith("type:") ? "Kind of place" : TRAITS[id]?.group || "Other";
}
