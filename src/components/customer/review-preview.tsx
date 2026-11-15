"use client";

import { Star } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

type ReviewDraft = {
  rating: number;
  comment: string;
  createdAt: string;
};

export function ReviewPreview({
  restaurantId,
  restaurantName,
}: {
  restaurantId: string;
  restaurantName: string;
}) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [saved, setSaved] = useState<ReviewDraft | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const raw: unknown = JSON.parse(
          localStorage.getItem(`ks-review-preview-${restaurantId}`) || "null",
        );
        if (!raw || typeof raw !== "object") return;
        const draft = raw as Partial<ReviewDraft>;
        if (
          !Number.isInteger(draft.rating) ||
          (draft.rating ?? 0) < 1 ||
          (draft.rating ?? 0) > 5 ||
          typeof draft.comment !== "string" ||
          !draft.comment.trim() ||
          draft.comment.length > 1000 ||
          typeof draft.createdAt !== "string" ||
          !Number.isFinite(new Date(draft.createdAt).getTime())
        )
          return;
        setRating(draft.rating!);
        setComment(draft.comment);
        setSaved(draft as ReviewDraft);
      } catch {
        // Browser storage can be unavailable or contain an older draft shape.
      }
    });
    return () => {
      active = false;
    };
  }, [restaurantId]);

  function savePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = comment.trim();
    if (!rating || !trimmed) return;
    const draft = {
      rating,
      comment: trimmed,
      createdAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(
        `ks-review-preview-${restaurantId}`,
        JSON.stringify(draft),
      );
      setSaved(draft);
      setComment(trimmed);
      setError("");
    } catch {
      setError("This browser could not save your preview. Please try again.");
    }
  }

  return (
    <div className="ks-review-composer">
      <form onSubmit={savePreview} aria-label={`Review ${restaurantName}`}>
        <span className="ks-review-field-label">Your rating</span>
        <div
          className="ks-review-star-picker"
          role="group"
          aria-label="Star rating"
        >
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              aria-label={`${star} ${star === 1 ? "star" : "stars"}`}
              aria-pressed={rating === star}
              onClick={() => setRating(star)}
            >
              <Star size={30} fill={star <= rating ? "currentColor" : "none"} />
            </button>
          ))}
        </div>
        <label htmlFor={`ks-review-comment-${restaurantId}`}>
          Your comment
        </label>
        <textarea
          id={`ks-review-comment-${restaurantId}`}
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          maxLength={1000}
          rows={4}
          placeholder="What did you enjoy?"
          required
        />
        <div className="ks-review-form-footer">
          <small>{comment.length}/1000 characters</small>
          <button
            type="submit"
            className="ks-customer-button ks-button-primary"
            disabled={!rating || !comment.trim()}
          >
            Save preview
          </button>
        </div>
        {error && (
          <p className="ks-review-error" role="alert">
            {error}
          </p>
        )}
      </form>
      {saved && (
        <div className="ks-review-preview-card" aria-live="polite">
          <span className="ks-customer-eyebrow">SAVED ON THIS DEVICE</span>
          <h3>Your preview</h3>
          <div
            className="ks-review-stars"
            aria-label={`${saved.rating} out of 5 stars`}
          >
            {[1, 2, 3, 4, 5].map((star) => (
              <Star
                key={star}
                size={20}
                fill={star <= saved.rating ? "currentColor" : "none"}
              />
            ))}
          </div>
          <p>{saved.comment}</p>
          <small>Only you can see this preview in this browser.</small>
        </div>
      )}
    </div>
  );
}
