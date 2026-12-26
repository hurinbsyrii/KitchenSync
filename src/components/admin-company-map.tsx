"use client";

import { useEffect, useRef, useState } from "react";
import type { AdminCompanyRow } from "@/lib/backend/admin-dashboard";

type GoogleMapsLatLng = { lat: number; lng: number };

type GoogleMapsInstance = {
  fitBounds: (bounds: unknown, padding?: number) => void;
  setCenter: (pos: GoogleMapsLatLng) => void;
  setZoom: (zoom: number) => void;
};

type GoogleMapsMarker = {
  setMap: (map: GoogleMapsInstance | null) => void;
  addListener: (event: string, handler: () => void) => void;
};

type GoogleMapsNamespace = {
  maps: {
    Map: new (
      el: HTMLElement,
      opts: Record<string, unknown>,
    ) => GoogleMapsInstance;
    Marker: new (opts: Record<string, unknown>) => GoogleMapsMarker;
    LatLngBounds: new () => { extend: (pos: GoogleMapsLatLng) => void };
    Geocoder: new () => {
      geocode: (
        req: { address: string; region?: string },
        cb: (
          results:
            | {
                geometry: {
                  location: { lat: () => number; lng: () => number };
                };
              }[]
            | null,
          status: string,
        ) => void,
      ) => void;
    };
    SymbolPath: { CIRCLE: number };
  };
};

declare global {
  interface Window {
    google?: GoogleMapsNamespace;
  }
}

const STATE_CENTERS: Record<string, GoogleMapsLatLng> = {
  "Kuala Lumpur": { lat: 3.139, lng: 101.6869 },
  Selangor: { lat: 3.0738, lng: 101.5183 },
  Penang: { lat: 5.4141, lng: 100.3288 },
  Melaka: { lat: 2.1896, lng: 102.2501 },
  Johor: { lat: 1.4927, lng: 103.7414 },
  Perak: { lat: 4.5975, lng: 101.0901 },
  Sabah: { lat: 5.9804, lng: 116.0735 },
  Sarawak: { lat: 1.5533, lng: 110.3592 },
  Other: { lat: 4.2105, lng: 101.9758 },
};

const geocodeCache = new Map<string, GoogleMapsLatLng>();
let loaderPromise: Promise<GoogleMapsNamespace> | null = null;

function loadGoogleMaps(apiKey: string): Promise<GoogleMapsNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Browser required."));
  }
  if (window.google?.maps) return Promise.resolve(window.google);
  if (loaderPromise) return loaderPromise;

  loaderPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      "script[data-ks-gmaps='true']",
    );
    if (existing) {
      existing.addEventListener("load", () =>
        window.google?.maps
          ? resolve(window.google)
          : reject(new Error("Google Maps failed to initialize.")),
      );
      existing.addEventListener("error", () =>
        reject(new Error("Could not load Google Maps script.")),
      );
      return;
    }

    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}`;
    script.async = true;
    script.defer = true;
    script.dataset.ksGmaps = "true";
    script.onload = () => {
      if (window.google?.maps) resolve(window.google);
      else reject(new Error("Google Maps failed to initialize."));
    };
    script.onerror = () =>
      reject(
        new Error(
          "Could not load Google Maps. Check your API key and website restrictions.",
        ),
      );
    document.head.appendChild(script);
  });

  return loaderPromise;
}

function fallbackCoords(
  company: AdminCompanyRow,
  idx: number,
): GoogleMapsLatLng {
  const base = STATE_CENTERS[company.state] ?? STATE_CENTERS.Other;
  const jitterLat = ((idx % 3) - 1) * 0.015;
  const jitterLng = (Math.floor(idx / 3) % 2) * 0.018 - 0.008;
  return { lat: base.lat + jitterLat, lng: base.lng + jitterLng };
}

export default function AdminCompanyMap({
  companies,
  selectedPinId,
  onSelectPin,
  onOpenDetails,
}: {
  companies: AdminCompanyRow[];
  selectedPinId: string | null;
  onSelectPin: (id: string) => void;
  onOpenDetails: (id: string) => void;
}) {
  const mapElRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GoogleMapsInstance | null>(null);
  const markersRef = useRef<GoogleMapsMarker[]>([]);
  const onSelectPinRef = useRef(onSelectPin);
  const lastFitKeyRef = useRef("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    onSelectPinRef.current = onSelectPin;
  }, [onSelectPin]);

  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";
  const selectedPin = companies.find((c) => c.id === selectedPinId) ?? null;
  const companiesKey = companies.map((c) => `${c.id}:${c.published}`).join("|");

  useEffect(() => {
    if (!apiKey) return;
    let cancelled = false;

    loadGoogleMaps(apiKey)
      .then((google) => {
        if (cancelled || !mapElRef.current) return;
        if (!mapRef.current) {
          mapRef.current = new google.maps.Map(mapElRef.current, {
            center: STATE_CENTERS.Other,
            zoom: 6,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: true,
          });
        }

        markersRef.current.forEach((m) => m.setMap(null));
        markersRef.current = [];

        const map = mapRef.current;
        const geocoder = new google.maps.Geocoder();
        const bounds = new google.maps.LatLngBounds();

        const resolvePos = (
          c: AdminCompanyRow,
          idx: number,
        ): Promise<GoogleMapsLatLng> => {
          const cached = geocodeCache.get(c.id);
          if (cached) return Promise.resolve(cached);
          const query =
            c.address && c.address !== "—"
              ? `${c.address}, Malaysia`
              : `${c.state}, Malaysia`;
          return new Promise((resolve) => {
            geocoder.geocode(
              { address: query, region: "my" },
              (results, status) => {
                if (status === "OK" && results?.[0]) {
                  const loc = results[0].geometry.location;
                  const pos = { lat: loc.lat(), lng: loc.lng() };
                  geocodeCache.set(c.id, pos);
                  resolve(pos);
                } else {
                  resolve(fallbackCoords(c, idx));
                }
              },
            );
          });
        };

        Promise.all(companies.map((c, idx) => resolvePos(c, idx))).then(
          (positions) => {
            if (cancelled) return;
            positions.forEach((pos, idx) => {
              const company = companies[idx];
              const marker = new google.maps.Marker({
                map,
                position: pos,
                title: `${company.name} (${company.usersCount} users)`,
                label: {
                  text: company.initials,
                  color: "#ffffff",
                  fontSize: "11px",
                  fontWeight: "700",
                },
                icon: {
                  path: google.maps.SymbolPath.CIRCLE,
                  scale: 16,
                  fillColor: company.published ? "#243b27" : "#dd8e58",
                  fillOpacity: 1,
                  strokeColor: "#ffffff",
                  strokeWeight: 2,
                },
              });
              marker.addListener("click", () =>
                onSelectPinRef.current(company.id),
              );
              markersRef.current.push(marker);
              bounds.extend(pos);
            });

            const fitKey = companies.map((c) => c.id).join("|");
            if (lastFitKeyRef.current !== fitKey) {
              lastFitKeyRef.current = fitKey;
              if (positions.length === 1) {
                map.setCenter(positions[0]);
                map.setZoom(13);
              } else if (positions.length > 1) {
                map.fitBounds(bounds, 64);
              }
            }
            setReady(true);
            setError("");
          },
        );
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not load Google Maps.",
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [apiKey, companies, companiesKey]);

  const activeError = !apiKey
    ? "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is missing in .env.local."
    : error;

  return (
    <div className="ks-admin-map" style={{ background: "#f2f4f0" }}>
      <div
        ref={mapElRef}
        style={{ width: "100%", height: "100%" }}
        aria-label="KitchenSync company locations map"
      />
      {!ready && !activeError && (
        <div className="ks-admin-map-badge">Loading Google Maps…</div>
      )}
      {activeError && (
        <div
          className="ks-admin-map-badge"
          style={{ color: "#a33c2d", borderColor: "#e8cbc7" }}
        >
          {activeError}
        </div>
      )}
      <div className="ks-admin-map-info">
        {selectedPin ? (
          <>
            <div>
              <strong>{selectedPin.name}</strong>
              <div style={{ fontSize: 12, color: "#6b7067" }}>
                {selectedPin.state} · {selectedPin.usersCount} users ·{" "}
                {selectedPin.ownerName}
              </div>
            </div>
            <button
              type="button"
              className="ks-admin-btn ks-admin-btn-sm ks-admin-btn-primary"
              onClick={() => onOpenDetails(selectedPin.id)}
            >
              Details
            </button>
          </>
        ) : (
          <div>
            <strong>Tap any pin</strong>
            <div style={{ fontSize: 12, color: "#6b7067" }}>
              {companies.length} registered companies plotted via Google Maps
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
