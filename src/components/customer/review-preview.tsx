"use client";

import { Star } from "lucide-react";
import type { RestaurantReview } from "./catalog";

export function ReviewPreview({
  reviewEntries,
}: {
  reviewEntries: RestaurantReview[];
}) {
  if (!reviewEntries.length) return null;

  return (
    <div className="ks-review-list">
      <h3>Recent reviews</h3>
      {reviewEntries.map((review) => (
        <article className="ks-review-entry" key={review.id}>
          <div className="ks-review-entry-top">
            <div
              className="ks-review-stars"
              aria-label={`${review.rating} out of 5 stars`}
            >
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  size={18}
                  fill={star <= review.rating ? "currentColor" : "none"}
                />
              ))}
            </div>
            <time dateTime={review.createdAt}>
              {new Date(review.createdAt).toLocaleDateString("en-MY", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </time>
          </div>
          {review.itemName && <strong>{review.itemName}</strong>}
          <p>{review.comment}</p>
        </article>
      ))}
    </div>
  );
}
