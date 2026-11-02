"use client";

import Link from "next/link";
import {
  ArrowLeft,
  CircleCheck,
  Clock3,
  Heart,
  MapPin,
  PackageOpen,
  Plus,
  Star,
  Store,
  Truck,
  UtensilsCrossed,
} from "lucide-react";
import { useEffect, useState } from "react";
import { formatMoney, getRestaurant, type MenuCategory } from "./catalog";
import { useCustomer } from "./store";
import { EmptyState, FoodImage, toast } from "./shared";

const menuCategories: Array<"All" | MenuCategory> = [
  "All",
  "Main Course",
  "Snacks",
  "Drinks",
  "Dessert",
];

export function MenuView({ restaurantId }: { restaurantId: string }) {
  const restaurant = getRestaurant(restaurantId);
  const { addItem } = useCustomer();
  const [activeTab, setActiveTab] = useState<"Menu" | "Reviews" | "Info">(
    "Menu",
  );
  const [category, setCategory] = useState<"All" | MenuCategory>("All");
  const [notice, setNotice] = useState("");
  const [likedItems, setLikedItems] = useState<string[]>([]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  if (!restaurant)
    return (
      <EmptyState
        icon={Store}
        title="Restaurant not found"
        description="The restaurant you requested is not in this preview."
        href="/customer/restaurants"
        action="Browse Restaurants"
      />
    );
  const menu = restaurant.menu.filter(
    (item) => category === "All" || item.category === category,
  );
  function add(itemId: string) {
    const result = addItem(restaurant!.id, itemId);
    setNotice(
      result === "added"
        ? "Added to cart!"
        : result === "different-restaurant"
          ? "Your cart has food from another restaurant. Clear it before switching."
          : "This item is currently unavailable.",
    );
  }
  return (
    <div className="ks-page ks-menu-page">
      <Link href="/customer/restaurants" className="ks-back">
        <ArrowLeft size={17} /> Back to Restaurants
      </Link>
      <section className="ks-restaurant-hero">
        <FoodImage
          src={restaurant.image}
          alt={`${restaurant.name} dining room`}
          className="ks-cover-image"
        />
        <div className="ks-restaurant-identity">
          <span className="ks-restaurant-avatar">
            <UtensilsCrossed size={34} />
          </span>
          <div className="ks-restaurant-title">
            <h1>{restaurant.name}</h1>
            <div className="ks-restaurant-title-meta">
              <span className="ks-rating">
                <Star size={16} fill="currentColor" />{" "}
                {restaurant.rating.toFixed(1)}{" "}
                <span>({restaurant.reviews} reviews)</span>
              </span>
              <span
                className={
                  restaurant.available ? "ks-status-open" : "ks-status-closed"
                }
              >
                {restaurant.available ? "● Open" : "● Closed"}
              </span>
            </div>
          </div>
        </div>
        <div className="ks-restaurant-facts">
          <span>
            <Clock3 size={18} /> {restaurant.preparationMinutes}
          </span>
          <span>
            <Truck size={18} />{" "}
            {restaurant.deliveryFeeCents === 0
              ? "Free delivery"
              : `${formatMoney(restaurant.deliveryFeeCents)} delivery`}
          </span>
          {restaurant.halal && (
            <span>
              <CircleCheck size={18} /> Halal
            </span>
          )}
        </div>
      </section>
      <div
        className="ks-menu-tabs"
        role="tablist"
        aria-label="Restaurant sections"
      >
        {(["Menu", "Reviews", "Info"] as const).map((tab) => (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            className={activeTab === tab ? "ks-menu-tab-active" : ""}
            key={tab}
            onClick={() => setActiveTab(tab)}
          >
            {tab}
          </button>
        ))}
      </div>
      {activeTab === "Menu" && (
        <section aria-label="Menu items">
          <div
            className="ks-pills ks-menu-categories"
            role="group"
            aria-label="Filter menu items"
          >
            {menuCategories.map((item) => (
              <button
                type="button"
                key={item}
                className={
                  category === item ? "ks-pill ks-pill-active" : "ks-pill"
                }
                aria-pressed={category === item}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>
          {menu.length ? (
            <div className="ks-menu-list">
              {menu.map((item) => (
                <article key={item.id} className="ks-menu-item">
                  <FoodImage
                    src={item.image}
                    alt={item.name}
                    className="ks-menu-item-image"
                  />
                  <div className="ks-menu-item-copy">
                    <h2>{item.name}</h2>
                    <p>{item.description}</p>
                    <strong>{formatMoney(item.priceCents)}</strong>
                  </div>
                  <div className="ks-menu-item-actions">
                    <button
                      type="button"
                      className={`ks-menu-heart ${likedItems.includes(item.id) ? "ks-favourite-active" : ""}`}
                      aria-label={`${likedItems.includes(item.id) ? "Remove" : "Add"} ${item.name} ${likedItems.includes(item.id) ? "from" : "to"} favourites`}
                      aria-pressed={likedItems.includes(item.id)}
                      onClick={() =>
                        setLikedItems((current) =>
                          current.includes(item.id)
                            ? current.filter((id) => id !== item.id)
                            : [...current, item.id],
                        )
                      }
                    >
                      <Heart
                        size={20}
                        fill={
                          likedItems.includes(item.id) ? "currentColor" : "none"
                        }
                      />
                    </button>
                    <button
                      type="button"
                      className="ks-button ks-button-primary ks-add-button"
                      disabled={!restaurant.available || !item.available}
                      onClick={() => add(item.id)}
                    >
                      <Plus size={15} /> Add
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="ks-inline-empty">
              <PackageOpen size={26} />
              <h3>Nothing in this category yet</h3>
              <p>Try another menu category.</p>
            </div>
          )}
        </section>
      )}
      {activeTab === "Reviews" && (
        <div className="ks-info-card">
          <Star size={24} fill="currentColor" />
          <h2>Guest Reviews</h2>
          <p>
            {restaurant.name} is rated {restaurant.rating.toFixed(1)} out of 5
            from {restaurant.reviews} guest reviews. Individual reviews will
            appear when restaurant accounts are connected.
          </p>
        </div>
      )}
      {activeTab === "Info" && (
        <div className="ks-info-card">
          <MapPin size={25} />
          <h2>Restaurant Info</h2>
          <p>{restaurant.description}</p>
          <p>
            <strong>Address:</strong> {restaurant.address}
          </p>
          <p>
            <strong>Preparation:</strong> {restaurant.preparationMinutes}
          </p>
        </div>
      )}
      {notice && toast(notice, () => setNotice(""))}
    </div>
  );
}
