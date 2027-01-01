import type { RestaurantChargeSettings } from "@/lib/restaurant-charges";

export type Cuisine = "Local" | "Western" | "Asian" | "Drinks";
export type MenuCategory = "Main Course" | "Snacks" | "Drinks" | "Dessert";

export type MenuItem = {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  originalPriceCents?: number;
  discountPercent?: number;
  promoServingsLeft?: number | null;
  category: MenuCategory;
  image: string;
  available: boolean;
  remainingQuantity?: number;
  rating?: number;
  reviews?: number;
  reviewEntries?: RestaurantReview[];
};

export type RestaurantReview = {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  itemName?: string | null;
};

export type Restaurant = {
  id: string;
  name: string;
  cuisine: Cuisine;
  cuisineLabel: string;
  description: string;
  image: string;
  cardImage?: string;
  rating: number;
  reviews: number;
  reviewEntries?: RestaurantReview[];
  preparationMinutes: string;
  address: string;
  available: boolean;
  halal: boolean;
  charges?: RestaurantChargeSettings;
  menu: MenuItem[];
};

const chicken = "/images/customer/chicken-chop.webp";
const carbonara = "/images/customer/carbonara.webp";
const tea = "/images/customer/iced-lemon-tea.webp";
const fries = "/images/customer/fries.webp";
const brownie = "/images/customer/brownie.webp";

export const restaurants: Restaurant[] = [
  {
    id: "taste-haven",
    name: "Taste Haven",
    cuisine: "Western",
    cuisineLabel: "Local & Western",
    description: "Comfort food, made with care and served warm.",
    image: "/images/customer/restaurant-interior.webp",
    rating: 4.8,
    reviews: 120,
    preparationMinutes: "20–30 min",
    address: "No. 12, Jalan Melati, 08000 Sungai Petani, Kedah",
    available: true,
    halal: true,
    menu: [
      {
        id: "chicken-chop",
        name: "Chicken Chop",
        description: "Grilled chicken with black pepper sauce.",
        priceCents: 1890,
        category: "Main Course",
        image: chicken,
        available: true,
      },
      {
        id: "spaghetti-carbonara",
        name: "Spaghetti Carbonara",
        description: "Creamy spaghetti with beef bacon.",
        priceCents: 1690,
        category: "Main Course",
        image: carbonara,
        available: true,
      },
      {
        id: "iced-lemon-tea",
        name: "Iced Lemon Tea",
        description: "Refreshing lemon tea over ice.",
        priceCents: 590,
        category: "Drinks",
        image: tea,
        available: true,
      },
      {
        id: "golden-fries",
        name: "Golden Fries",
        description: "Crisp seasoned fries with house dip.",
        priceCents: 790,
        category: "Snacks",
        image: fries,
        available: true,
      },
      {
        id: "chocolate-brownie",
        name: "Chocolate Brownie",
        description: "Warm brownie with vanilla ice cream.",
        priceCents: 990,
        category: "Dessert",
        image: brownie,
        available: true,
      },
    ],
  },
  {
    id: "spice-garden",
    name: "Spice Garden",
    cuisine: "Asian",
    cuisineLabel: "Asian Cuisine",
    description: "A lively table of familiar Asian flavours.",
    image: "/images/cafe-morning.webp",
    rating: 4.6,
    reviews: 98,
    preparationMinutes: "25–35 min",
    address: "18, Jalan Mawar, 08000 Sungai Petani, Kedah",
    available: true,
    halal: true,
    menu: [
      {
        id: "spice-grilled-chicken",
        name: "Spiced Grilled Chicken",
        description: "Tender chicken with house spices and wedges.",
        priceCents: 1990,
        category: "Main Course",
        image: chicken,
        available: true,
      },
      {
        id: "spice-creamy-pasta",
        name: "Creamy Mushroom Pasta",
        description: "Silky pasta with mushrooms and herbs.",
        priceCents: 1790,
        category: "Main Course",
        image: carbonara,
        available: true,
      },
      {
        id: "spice-lemon-tea",
        name: "Iced Lemon Tea",
        description: "Freshly brewed tea with lemon.",
        priceCents: 590,
        category: "Drinks",
        image: tea,
        available: true,
      },
    ],
  },
  {
    id: "warung-pakmat",
    name: "Warung Pakmat",
    cuisine: "Local",
    cuisineLabel: "Local Favourites",
    description: "Hearty neighbourhood meals for every day.",
    image: "/images/customer/restaurant-interior.webp",
    cardImage: chicken,
    rating: 4.7,
    reviews: 86,
    preparationMinutes: "15–25 min",
    address: "27, Jalan Kenanga, 08000 Sungai Petani, Kedah",
    available: true,
    halal: true,
    menu: [
      {
        id: "pakmat-chicken",
        name: "Black Pepper Chicken",
        description: "A generous plate with salad and potatoes.",
        priceCents: 1590,
        category: "Main Course",
        image: chicken,
        available: true,
      },
      {
        id: "pakmat-tea",
        name: "Iced Lemon Tea",
        description: "A cool glass of citrus tea.",
        priceCents: 490,
        category: "Drinks",
        image: tea,
        available: true,
      },
    ],
  },
  {
    id: "cili-kampung",
    name: "Cili Kampung",
    cuisine: "Local",
    cuisineLabel: "Local & Asian",
    description: "Bold flavours inspired by a home kitchen.",
    image: "/images/cafe-morning.webp",
    rating: 4.5,
    reviews: 74,
    preparationMinutes: "20–30 min",
    address: "9, Jalan Cempaka, 08000 Sungai Petani, Kedah",
    available: false,
    halal: true,
    menu: [
      {
        id: "cili-chicken",
        name: "Grilled Chicken Plate",
        description: "Chicken with a peppery house sauce.",
        priceCents: 1790,
        category: "Main Course",
        image: chicken,
        available: true,
      },
      {
        id: "cili-tea",
        name: "Iced Lemon Tea",
        description: "Bright lemon and freshly brewed tea.",
        priceCents: 550,
        category: "Drinks",
        image: tea,
        available: true,
      },
    ],
  },
  {
    id: "tea-corner",
    name: "Tea Corner",
    cuisine: "Drinks",
    cuisineLabel: "Drinks & Café",
    description: "A little pause and something refreshing.",
    image: tea,
    rating: 4.7,
    reviews: 62,
    preparationMinutes: "10–15 min",
    address: "4, Jalan Anggerik, 08000 Sungai Petani, Kedah",
    available: true,
    halal: true,
    menu: [
      {
        id: "corner-lemon-tea",
        name: "Iced Lemon Tea",
        description: "Refreshing lemon tea over ice.",
        priceCents: 590,
        category: "Drinks",
        image: tea,
        available: true,
      },
    ],
  },
];

export const getRestaurant = (id: string) =>
  restaurants.find((restaurant) => restaurant.id === id);

export const formatMoney = (cents: number) => `RM${(cents / 100).toFixed(2)}`;

export const serviceRate = 0.05;
