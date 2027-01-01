"use client";

import {
  SearchFilterBar,
  SearchFilterChoice,
} from "@/components/search-filter-bar";
import { LoadingIndicator } from "@/components/loading-indicator";
import { defaultMenuImage } from "@/lib/menu-image";
import Link from "next/link";
import {
  ArrowRight,
  CircleCheck,
  Clock3,
  Heart,
  MapPin,
  PackageOpen,
  Plus,
  ShoppingBag,
  Star,
  Store,
} from "lucide-react";
import { useEffect, useState } from "react";
import { formatMoney, type MenuCategory } from "./catalog";
import { ReviewPreview } from "./review-preview";
import { cartLinePricing, tableHref, useCustomer } from "./store-runtime";
import { EmptyState, FoodImage, toast } from "./shared";

const menuCategories: Array<"All" | MenuCategory> = [
  "All",
  "Main Course",
  "Snacks",
  "Drinks",
  "Dessert",
];

export function MenuView({ restaurantId }: { restaurantId: string }) {
  const { addItem, cart, restaurants, ready, table, tableCode } = useCustomer();
  const restaurant = restaurants.find((entry) => entry.id === restaurantId);
  const cartHref = tableHref("/customer/cart", tableCode);
  const [activeTab, setActiveTab] = useState<"Menu" | "Reviews" | "Info">(
    "Menu",
  );
  const [category, setCategory] = useState<"All" | MenuCategory>("All");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [likedItems, setLikedItems] = useState<string[]>([]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (!ready) return <LoadingIndicator />;
  if (!restaurant || (table && table.restaurantId !== restaurantId))
    return (
      <EmptyState
        icon={Store}
        title="Restaurant not found"
        description="This restaurant menu is unavailable."
        href="/customer"
        action="How to order"
      />
    );

  const menu = restaurant.menu.filter(
    (item) =>
      (category === "All" || item.category === category) &&
      item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const restaurantCart = cart.filter(
    (line) => line.restaurantId === restaurant.id,
  );
  const cartCount = restaurantCart.reduce(
    (sum, line) => sum + line.quantity,
    0,
  );
  const cartSubtotal = restaurantCart.reduce((sum, line) => {
    const item = restaurant.menu.find((entry) => entry.id === line.itemId);
    return item ? sum + cartLinePricing(item, line.quantity).amountCents : sum;
  }, 0);
  const cartSavings = restaurantCart.reduce((sum, line) => {
    const item = restaurant.menu.find((entry) => entry.id === line.itemId);
    if (!item) return sum;
    const pricing = cartLinePricing(item, line.quantity);
    return (
      sum +
      Math.max(pricing.originalPriceCents - item.priceCents, 0) *
        pricing.promoQty
    );
  }, 0);
  const bagItems = restaurantCart.flatMap((line) => {
    const item = restaurant.menu.find((entry) => entry.id === line.itemId);
    return item ? [{ ...line, name: item.name }] : [];
  });
  const otherRestaurantCart = cart.length > 0 && restaurantCart.length === 0;

  function add(itemId: string, itemName: string) {
    const result = addItem(restaurant!.id, itemId);
    setNotice(
      result === "added"
        ? `${itemName} added to cart.`
        : result === "different-restaurant"
          ? "Your cart has food from another restaurant. Clear it before switching."
          : "No more portions are available for this item.",
    );
  }

  return (
    <div
      className={`ks-page ks-menu-page ${cartCount ? "ks-menu-page-has-cart" : ""}`}
    >
      <section
        className="ks-restaurant-hero"
        aria-labelledby="ks-restaurant-name"
      >
        <div className="ks-restaurant-banner">
          <FoodImage
            src={restaurant.image}
            alt={`${restaurant.name} dining room`}
            className="ks-cover-image"
          />
          <div className="ks-restaurant-banner-copy">
            <span className="ks-menu-kicker">
              {table ? `DINE IN · TABLE ${table.label}` : "RESTAURANT MENU"}
            </span>
            <h1 id="ks-restaurant-name">{restaurant.name}</h1>
            <p>{restaurant.description}</p>
            <span className="ks-restaurant-banner-cuisine">
              {restaurant.cuisineLabel}
            </span>
          </div>
          <span
            className={
              restaurant.available ? "ks-status-open" : "ks-status-closed"
            }
          >
            {restaurant.available ? "Open now" : "Currently closed"}
          </span>
        </div>
        <div className="ks-restaurant-facts">
          <span>
            {restaurant.reviews ? (
              <>
                <Star size={17} fill="currentColor" />{" "}
                <strong>{restaurant.rating.toFixed(1)}</strong>{" "}
                <small>
                  ({restaurant.reviews}{" "}
                  {restaurant.reviews === 1 ? "review" : "reviews"})
                </small>
              </>
            ) : (
              <strong>No reviews yet</strong>
            )}
          </span>
          {restaurant.preparationMinutes !== "Ask the restaurant" && (
            <span>
              <Clock3 size={18} /> {restaurant.preparationMinutes}
            </span>
          )}
          {restaurant.halal && (
            <span>
              <CircleCheck size={18} /> Halal
            </span>
          )}
        </div>
      </section>

      {!restaurant.available && (
        <p className="ks-info-card" role="status">
          <strong>Kitchen closed.</strong> You can browse the menu, but new
          orders are paused until the kitchen reopens.
        </p>
      )}
      {!table && (
        <p className="ks-info-card" role="status">
          Scan the QR code at your table to start an order.
        </p>
      )}

      <div className="ks-menu-content">
        <div className="ks-menu-main">
          <div className="ks-menu-heading">
            <div>
              <span className="ks-customer-eyebrow">
                {activeTab === "Reviews"
                  ? "CUSTOMER FEEDBACK"
                  : activeTab === "Info"
                    ? "ABOUT THE RESTAURANT"
                    : "MADE FOR YOUR TABLE"}
              </span>
              <h2>
                {activeTab === "Reviews"
                  ? "What customers are saying"
                  : activeTab === "Info"
                    ? "Restaurant details"
                    : "Explore the menu"}
              </h2>
            </div>
            {activeTab === "Menu" && (
              <span>{restaurant.menu.length} items to explore</span>
            )}
          </div>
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
            <section id="menu-items" aria-label="Menu items">
              <SearchFilterBar
                className="ks-menu-search"
                label="Find a dish"
                placeholder="Search the menu…"
                historyKey={`ks-customer-menu-searches:${restaurant.id}`}
                value={search}
                onChange={setSearch}
                suggestions={menu.map((item) => ({
                  key: item.id,
                  name: item.name,
                  category: item.category,
                  image: item.image || defaultMenuImage,
                }))}
                matchLabel="Matching dishes"
                emptyLabel="No matching dishes"
                activeFilterCount={Number(category !== "All")}
                onClearFilters={() => setCategory("All")}
              >
                <SearchFilterChoice
                  floating
                  label="Category"
                  value={category}
                  defaultValue="All"
                  onChange={setCategory}
                  options={menuCategories.map((name) => [
                    name,
                    name === "All" ? "All categories" : name,
                  ])}
                />
              </SearchFilterBar>
              {menu.length ? (
                <div className="ks-menu-list">
                  {menu.map((item) => (
                    <article
                      key={item.id}
                      className="ks-menu-item"
                      data-kitchen-closed={!restaurant.available}
                      data-sold-out={
                        !item.available || item.remainingQuantity === 0
                      }
                    >
                      <FoodImage
                        src={item.image}
                        alt={item.name}
                        className="ks-menu-item-image"
                      />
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
                          size={19}
                          fill={
                            likedItems.includes(item.id)
                              ? "currentColor"
                              : "none"
                          }
                        />
                      </button>
                      <div className="ks-menu-item-copy">
                        <span>{item.category}</span>
                        <h2>{item.name}</h2>
                        <p>{item.description}</p>
                        {(!item.available || item.remainingQuantity === 0) && (
                          <span className="ks-menu-sold-out">
                            {!item.available
                              ? "Temporarily unavailable"
                              : "Sold Out"}
                          </span>
                        )}
                        <div className="ks-item-rating">
                          {item.reviews ? (
                            <>
                              <Star size={16} fill="currentColor" />
                              <strong>{(item.rating ?? 0).toFixed(1)}</strong>
                              <span>
                                ({item.reviews}{" "}
                                {item.reviews === 1 ? "review" : "reviews"})
                              </span>
                            </>
                          ) : (
                            <span>No reviews yet</span>
                          )}
                        </div>
                        <div className="ks-menu-item-bottom">
                          <span className="ks-promo-price">
                            {(item.discountPercent ?? 0) > 0 && (
                              <s>
                                {formatMoney(
                                  item.originalPriceCents ?? item.priceCents,
                                )}
                              </s>
                            )}
                            <strong>{formatMoney(item.priceCents)}</strong>
                            {(item.discountPercent ?? 0) > 0 && (
                              <span className="ks-promo-badge">
                                {item.discountPercent}% off
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            className="ks-customer-button ks-button-primary ks-add-button"
                            disabled={
                              !table ||
                              !restaurant.available ||
                              !item.available ||
                              item.remainingQuantity === 0 ||
                              (item.remainingQuantity !== undefined &&
                                (restaurantCart.find(
                                  (line) => line.itemId === item.id,
                                )?.quantity ?? 0) >= item.remainingQuantity)
                            }
                            onClick={() => add(item.id, item.name)}
                          >
                            {!restaurant.available ? (
                              "Kitchen closed"
                            ) : !item.available ? (
                              "Temporarily unavailable"
                            ) : item.remainingQuantity === 0 ? (
                              "Sold Out"
                            ) : (
                              <>
                                <Plus size={16} /> Add
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="ks-inline-empty">
                  <PackageOpen size={26} />
                  <h3>
                    {restaurant.menu.length
                      ? search.trim()
                        ? "No matching dishes"
                        : "Nothing in this category yet"
                      : "No menu items available yet"}
                  </h3>
                  <p>
                    {restaurant.menu.length
                      ? "Try another dish name or menu category."
                      : "Please check with the restaurant for its menu."}
                  </p>
                </div>
              )}
            </section>
          )}
          {activeTab === "Reviews" && (
            <section
              className="ks-restaurant-reviews"
              aria-label="Restaurant reviews"
            >
              <div className="ks-restaurant-reviews-heading">
                <h2>Guest reviews</h2>
                <p>
                  {restaurant.reviews
                    ? `${restaurant.rating.toFixed(1)} out of 5 · ${restaurant.reviews} ${restaurant.reviews === 1 ? "review" : "reviews"}`
                    : "No published reviews yet. Share your experience after a completed order."}
                </p>
              </div>
              <ReviewPreview reviewEntries={restaurant.reviewEntries ?? []} />
            </section>
          )}
          {activeTab === "Info" && (
            <div className="ks-info-card">
              <MapPin size={25} />
              <h2>Restaurant Info</h2>
              <p>{restaurant.description}</p>
              <p>
                <strong>Address:</strong> {restaurant.address}
              </p>
              {restaurant.preparationMinutes !== "Ask the restaurant" && (
                <p>
                  <strong>Preparation:</strong> {restaurant.preparationMinutes}
                </p>
              )}
            </div>
          )}
        </div>

        <aside className="ks-menu-bag" aria-label="Your cart summary">
          <span className="ks-menu-bag-icon">
            <ShoppingBag size={23} />
          </span>
          <h2>
            {!restaurant.available
              ? "Ordering paused"
              : cartCount
                ? "Ready when you are"
                : "Your cart is empty"}
          </h2>
          <p>
            {otherRestaurantCart
              ? "Your cart has items from another restaurant."
              : cartCount
                ? `${cartCount} ${cartCount === 1 ? "item" : "items"} from ${restaurant.name}`
                : "Choose something from the menu to get started."}
          </p>
          {bagItems.length > 0 && (
            <ul className="ks-menu-bag-items">
              {bagItems.map((item) => (
                <li key={item.itemId}>
                  <span>{item.name}</span>
                  <strong>×{item.quantity}</strong>
                </li>
              ))}
            </ul>
          )}
          {cartCount > 0 && (
            <div className="ks-menu-bag-total">
              <span>Subtotal</span>
              <strong>{formatMoney(cartSubtotal)}</strong>
            </div>
          )}
          {cartSavings > 0 && (
            <div className="ks-menu-bag-savings">
              <span>Promo</span>
              <strong>Save {formatMoney(cartSavings)}</strong>
            </div>
          )}
          {cartCount > 0 || otherRestaurantCart ? (
            <Link
              href={cartHref}
              className="ks-customer-button ks-button-primary"
            >
              View cart <ArrowRight size={17} />
            </Link>
          ) : (
            <a
              href="#menu-items"
              className="ks-customer-button ks-button-outline"
            >
              Browse menu <ArrowRight size={17} />
            </a>
          )}
          <small>
            {restaurant.available
              ? "Review your order at checkout."
              : "Ordering resumes when the kitchen reopens."}
          </small>
        </aside>
      </div>
      {cartCount > 0 && (
        <Link href={cartHref} className="ks-menu-mobile-cart">
          <span className="ks-menu-mobile-cart-details">
            <span>
              <ShoppingBag size={19} />
              <strong>
                {bagItems.length > 1
                  ? `${bagItems[0].name} +${bagItems.length - 1} more`
                  : (bagItems[0]?.name ?? "Your cart")}
              </strong>
            </span>
            <small>
              {cartCount} {cartCount === 1 ? "item" : "items"} ·{" "}
              {formatMoney(cartSubtotal)}
            </small>
          </span>
          <strong className="ks-menu-mobile-cart-link">
            View cart <ArrowRight size={17} />
          </strong>
        </Link>
      )}
      {notice && toast(notice, () => setNotice(""))}
    </div>
  );
}
