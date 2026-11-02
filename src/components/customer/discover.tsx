"use client";

import Image from "next/image";
import Link from "next/link";
import { ChevronRight, Heart, Search, Star } from "lucide-react";
import { useState } from "react";
import { restaurants, type Cuisine, type Restaurant } from "./catalog";
import { useCustomer } from "./store";
import { FoodImage } from "./shared";

const cuisines: Array<"All" | Cuisine> = [
  "All",
  "Local",
  "Western",
  "Asian",
  "Drinks",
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
        <FoodImage
          src={restaurant.image}
          alt={`${restaurant.name} restaurant`}
          className="ks-restaurant-photo"
        />
        <div className="ks-restaurant-info">
          <div>
            <h3>{restaurant.name}</h3>
            <span
              className={
                restaurant.available ? "ks-open-mini" : "ks-closed-mini"
              }
            >
              {restaurant.available ? "Open" : "Closed"}
            </span>
          </div>
          <p className="ks-rating">
            <Star size={15} fill="currentColor" />
            {restaurant.rating.toFixed(1)} <span>({restaurant.reviews})</span>
          </p>
          <p>{restaurant.cuisineLabel}</p>
        </div>
      </Link>
      <button
        type="button"
        className={`ks-favourite ${isFavourite ? "ks-favourite-active" : ""}`}
        aria-label={`${isFavourite ? "Remove" : "Add"} ${restaurant.name} ${isFavourite ? "from" : "to"} favourites`}
        aria-pressed={isFavourite}
        onClick={() => toggleFavourite(restaurant.id)}
      >
        <Heart size={20} fill={isFavourite ? "currentColor" : "none"} />
      </button>
    </article>
  );
}

export function Discover({ listing = false }: { listing?: boolean }) {
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState<"All" | Cuisine>("All");
  const matching = restaurants.filter((restaurant) => {
    const textMatch =
      `${restaurant.name} ${restaurant.cuisineLabel} ${restaurant.description}`
        .toLowerCase()
        .includes(query.trim().toLowerCase());
    const cuisineMatch =
      cuisine === "All" ||
      restaurant.cuisine === cuisine ||
      restaurant.cuisineLabel.includes(cuisine);
    return textMatch && cuisineMatch;
  });
  const shown = listing ? matching : matching.slice(0, 4);
  return (
    <div className="ks-page ks-discover">
      {!listing ? (
        <section className="ks-hero">
          <div className="ks-hero-copy">
            <span className="ks-eyebrow">WELCOME TO KITCHENSYNC</span>
            <h1>Order Your Favourite Food with KitchenSync</h1>
            <p>
              Browse restaurants, explore menus, and place your order easily.
            </p>
          </div>
          <div className="ks-hero-art">
            <Image
              src="/images/customer/hero-burger.webp"
              alt="Burger, fries and iced tea"
              fill
              priority
              sizes="(max-width: 760px) 100vw, 580px"
            />
          </div>
        </section>
      ) : (
        <div className="ks-listing-heading">
          <span className="ks-eyebrow">FIND YOUR NEXT FAVOURITE</span>
          <h1>Discover Restaurants</h1>
          <p>Explore comforting meals and refreshing drinks nearby.</p>
        </div>
      )}
      <div className="ks-discovery-tools">
        <label className="ks-search">
          <Search size={20} />
          <span className="ks-sr-only">Search restaurants or cuisine</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search restaurant or cuisine..."
          />
        </label>
        <div className="ks-pills" role="group" aria-label="Filter by cuisine">
          {cuisines.map((item) => (
            <button
              type="button"
              key={item}
              className={
                cuisine === item ? "ks-pill ks-pill-active" : "ks-pill"
              }
              aria-pressed={cuisine === item}
              onClick={() => setCuisine(item)}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
      <div className="ks-section-heading">
        <h2>{listing ? "All Restaurants" : "Featured Restaurants"}</h2>
        {!listing && (
          <Link href="/customer/restaurants">
            See All <ChevronRight size={17} />
          </Link>
        )}
      </div>
      {shown.length ? (
        <div className="ks-restaurant-grid">
          {shown.map((restaurant) => (
            <RestaurantCard restaurant={restaurant} key={restaurant.id} />
          ))}
        </div>
      ) : (
        <div className="ks-inline-empty">
          <Search size={25} />
          <h3>No restaurants found</h3>
          <p>Try another search or cuisine category.</p>
        </div>
      )}
    </div>
  );
}
