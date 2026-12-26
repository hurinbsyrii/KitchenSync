"use client";

import {
  SearchFilterBar,
  SearchFilterChoice,
} from "@/components/search-filter-bar";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Clock3,
  Heart,
  Search,
  ShoppingBag,
  Star,
} from "lucide-react";
import { useState } from "react";
import { formatMoney, type Cuisine, type Restaurant } from "./catalog";
import { useCustomer } from "./store-runtime";
import { FoodImage } from "./shared";

type CuisineFilter = "All" | Cuisine;
type SortOrder = "recommended" | "rating" | "fastest";

const cuisineOptions: { name: CuisineFilter; image: string; label: string }[] =
  [
    {
      name: "All",
      image: "/images/customer/hero-burger.webp",
      label: "All food",
    },
    {
      name: "Local",
      image: "/images/customer/chicken-chop.webp",
      label: "Local",
    },
    {
      name: "Western",
      image: "/images/customer/carbonara.webp",
      label: "Western",
    },
    { name: "Asian", image: "/images/cafe-morning.webp", label: "Asian" },
    {
      name: "Drinks",
      image: "/images/customer/iced-lemon-tea.webp",
      label: "Drinks",
    },
  ];

export function RestaurantCard({ restaurant }: { restaurant: Restaurant }) {
  const { favourites, toggleFavourite } = useCustomer();
  const isFavourite = favourites.includes(restaurant.id);
  return (
    <article className="ks-restaurant-card">
      <Link
        href={`/customer/restaurants/${restaurant.id}`}
        className="ks-restaurant-card-link"
        aria-label={`Browse ${restaurant.name} menu`}
      >
        <span className="ks-restaurant-visual">
          <FoodImage
            src={restaurant.cardImage ?? restaurant.image}
            alt={`${restaurant.name} food and dining`}
            className="ks-restaurant-photo"
          />
          <span
            className={
              restaurant.available ? "ks-market-open" : "ks-market-closed"
            }
          >
            {restaurant.available ? "Open now" : "Closed"}
          </span>
        </span>
        <span className="ks-restaurant-info">
          <span className="ks-restaurant-info-heading">
            <strong>{restaurant.name}</strong>
            <ArrowUpRight size={18} aria-hidden="true" />
          </span>
          <span className="ks-restaurant-cuisine">
            {restaurant.cuisineLabel}
          </span>
          <span className="ks-restaurant-meta">
            <span className="ks-rating">
              {restaurant.reviews ? (
                <>
                  <Star size={14} fill="currentColor" />{" "}
                  {restaurant.rating.toFixed(1)}
                </>
              ) : (
                "New"
              )}
            </span>
            {restaurant.preparationMinutes !== "Ask the restaurant" && (
              <span>
                <Clock3 size={14} /> {restaurant.preparationMinutes}
              </span>
            )}
          </span>
        </span>
      </Link>
      <button
        type="button"
        className={`ks-favourite ${isFavourite ? "ks-favourite-active" : ""}`}
        aria-label={`${isFavourite ? "Remove" : "Add"} ${restaurant.name} ${isFavourite ? "from" : "to"} favourites`}
        aria-pressed={isFavourite}
        onClick={() => toggleFavourite(restaurant.id)}
      >
        <Heart size={19} fill={isFavourite ? "currentColor" : "none"} />
      </button>
    </article>
  );
}

export function Discover({ listing = false }: { listing?: boolean }) {
  const { favourites, cartCount, restaurants, ready } = useCustomer();
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState<CuisineFilter>("All");
  const [savedOnly, setSavedOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>("recommended");
  const featured = restaurants.find((restaurant) => restaurant.menu.length > 0);
  const filtered = restaurants
    .filter((restaurant) => {
      const searchable =
        `${restaurant.name} ${restaurant.cuisineLabel} ${restaurant.description} ${restaurant.menu.map((item) => item.name).join(" ")}`.toLowerCase();
      return (
        searchable.includes(query.trim().toLowerCase()) &&
        (cuisine === "All" ||
          restaurant.cuisine === cuisine ||
          restaurant.cuisineLabel.includes(cuisine)) &&
        (!savedOnly || favourites.includes(restaurant.id)) &&
        (!openOnly || restaurant.available)
      );
    })
    .sort((a, b) =>
      sortOrder === "rating"
        ? b.rating - a.rating
        : sortOrder === "fastest"
          ? Number.parseInt(a.preparationMinutes, 10) -
            Number.parseInt(b.preparationMinutes, 10)
          : 0,
    );
  const shown = listing ? filtered : filtered.slice(0, 6);
  const activeFilterCount = [
    cuisine !== "All",
    savedOnly,
    openOnly,
    sortOrder !== "recommended",
  ].filter(Boolean).length;
  const hasFilters = Boolean(query.trim()) || activeFilterCount > 0;

  function resetFilters() {
    setCuisine("All");
    setSavedOnly(false);
    setOpenOnly(false);
    setSortOrder("recommended");
  }

  function showResults() {
    document.getElementById("browse-restaurants")?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "start",
    });
  }

  function chooseCuisine(value: CuisineFilter) {
    setCuisine(value);
    showResults();
  }

  return (
    <div
      className={`ks-page ks-discover ${listing ? "ks-discover-listing" : "ks-discover-home"}`}
    >
      <section className="ks-market-intro" aria-labelledby="ks-market-title">
        <div>
          <span className="ks-market-kicker">KITCHENSYNC FOOD</span>
          <h1 id="ks-market-title">
            {listing
              ? "Explore all restaurants"
              : "What are you craving today?"}
          </h1>
          <p>Good food from neighbourhood places, a little closer to you.</p>
        </div>
      </section>

      <section
        className="ks-market-search-section"
        aria-label="Search restaurants and dishes"
      >
        <SearchFilterBar
          className="ks-market-search-bar"
          label="Search restaurants, cuisines or dishes"
          placeholder="Search restaurants, cuisines or dishes"
          historyKey="ks-restaurant-searches"
          value={query}
          onChange={setQuery}
          onSubmit={showResults}
          suggestions={filtered.map((restaurant) => ({
            key: restaurant.id,
            name: restaurant.name,
            category: restaurant.cuisineLabel,
            image: restaurant.cardImage ?? restaurant.image,
          }))}
          matchLabel="Matching restaurants"
          activeFilterCount={activeFilterCount}
          onClearFilters={resetFilters}
        >
          <SearchFilterChoice
            floating
            label="Cuisine"
            value={cuisine}
            defaultValue="All"
            onChange={setCuisine}
            options={cuisineOptions.map(({ name, label }) => [name, label])}
          />
          <SearchFilterChoice
            floating
            label="Sort restaurants"
            value={sortOrder}
            defaultValue="recommended"
            onChange={setSortOrder}
            options={[
              ["recommended", "Recommended"],
              ["rating", "Top rated"],
              ["fastest", "Fastest"],
            ]}
          />
          <label>
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(event) => setOpenOnly(event.target.checked)}
            />{" "}
            Open now
          </label>
          <label>
            <input
              type="checkbox"
              checked={savedOnly}
              onChange={(event) => setSavedOnly(event.target.checked)}
            />{" "}
            Saved
          </label>
        </SearchFilterBar>
        <span className="ks-market-search-hint">
          Find your next favourite in a few taps.
        </span>
      </section>

      {!listing && (
        <section className="ks-market-banner" aria-label="Discover local food">
          <div className="ks-market-banner-copy">
            <span>MADE FOR THE WAY YOU EAT</span>
            <h2>Tonight’s good food starts here.</h2>
            <p>
              Browse local menus and pick something worth looking forward to.
            </p>
            <a href="#browse-restaurants">
              Find a restaurant <ArrowRight size={17} />
            </a>
          </div>
          <div className="ks-market-banner-art">
            <Image
              src="/images/customer/hero-burger.webp"
              alt="Burger, fries and iced tea"
              fill
              priority
              sizes="(max-width: 700px) 80vw, 500px"
            />
          </div>
        </section>
      )}

      <section
        className="ks-market-cuisines"
        aria-labelledby="ks-cuisine-title"
      >
        <div className="ks-market-section-heading">
          <div>
            <span className="ks-market-kicker">PICK YOUR MOOD</span>
            <h2 id="ks-cuisine-title">Browse by cuisine</h2>
          </div>
          {cuisine !== "All" && (
            <button type="button" onClick={() => chooseCuisine("All")}>
              Show all <ArrowRight size={16} />
            </button>
          )}
        </div>
        <div
          className="ks-cuisine-grid"
          role="group"
          aria-label="Filter by cuisine"
        >
          {cuisineOptions.map((option) => (
            <button
              type="button"
              key={option.name}
              className={`ks-cuisine-tile ${cuisine === option.name ? "ks-cuisine-tile-active" : ""}`}
              aria-pressed={cuisine === option.name}
              onClick={() => chooseCuisine(option.name)}
            >
              <span className="ks-cuisine-image">
                <Image src={option.image} alt="" fill sizes="110px" />
              </span>
              <strong>{option.label}</strong>
              <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>

      <section
        id="browse-restaurants"
        className="ks-market-results"
        aria-labelledby="ks-restaurants-title"
      >
        <div className="ks-market-section-heading">
          <div>
            <span className="ks-market-kicker">
              FROM AROUND THE NEIGHBOURHOOD
            </span>
            <h2 id="ks-restaurants-title">
              {listing ? "All restaurants" : "Restaurants near you"}
            </h2>
          </div>
          {!listing && (
            <Link href="/customer/restaurants">
              View all <ArrowRight size={17} />
            </Link>
          )}
        </div>
        <div className="ks-market-toolbar">
          <span className="ks-market-count" aria-live="polite">
            {filtered.length}{" "}
            {filtered.length === 1 ? "restaurant" : "restaurants"} found
          </span>
        </div>
        {shown.length ? (
          <div className="ks-restaurant-grid">
            {shown.map((restaurant) => (
              <RestaurantCard restaurant={restaurant} key={restaurant.id} />
            ))}
          </div>
        ) : (
          <div className="ks-inline-empty">
            <Search size={26} />
            <h3>
              {!ready
                ? "Loading restaurants..."
                : restaurants.length
                  ? "No restaurants found"
                  : "No restaurants available yet"}
            </h3>
            {ready && restaurants.length > 0 && (
              <p>Try another dish or remove a filter.</p>
            )}
            {ready && hasFilters && (
              <button
                type="button"
                className="ks-customer-button ks-button-outline"
                onClick={() => {
                  setQuery("");
                  resetFilters();
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </section>

      {!listing && featured && (
        <section className="ks-market-picks" aria-labelledby="ks-picks-title">
          <div className="ks-market-section-heading">
            <div>
              <span className="ks-market-kicker">A TASTE OF WHAT’S INSIDE</span>
              <h2 id="ks-picks-title">Popular picks</h2>
            </div>
            <Link href={`/customer/restaurants/${featured.id}`}>
              See {featured.name} menu <ArrowRight size={17} />
            </Link>
          </div>
          <div className="ks-market-picks-grid">
            {featured.menu.slice(0, 3).map((item) => (
              <Link
                key={item.id}
                href={`/customer/restaurants/${featured.id}`}
                className="ks-market-pick"
                aria-label={`See ${item.name} on the ${featured.name} menu`}
              >
                <FoodImage
                  src={item.image}
                  alt={item.name}
                  className="ks-market-pick-photo"
                />
                <span>
                  <strong>{item.name}</strong>
                  <small>{item.category}</small>
                  <span className="ks-promo-price">
                    {(item.discountPercent ?? 0) > 0 && (
                      <s>
                        {formatMoney(
                          item.originalPriceCents ?? item.priceCents,
                        )}
                      </s>
                    )}
                    <b>{formatMoney(item.priceCents)}</b>
                    {(item.discountPercent ?? 0) > 0 && (
                      <small className="ks-promo-badge">
                        {item.discountPercent}% off
                      </small>
                    )}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {cartCount > 0 && (
        <Link
          href="/customer/cart"
          className="ks-market-cart"
          aria-label={`View cart with ${cartCount} ${cartCount === 1 ? "item" : "items"}`}
        >
          <span>
            <ShoppingBag size={21} />{" "}
            <strong>
              {cartCount} {cartCount === 1 ? "item" : "items"} in your cart
            </strong>
          </span>
          <span>
            View cart <ArrowRight size={18} />
          </span>
        </Link>
      )}
    </div>
  );
}
