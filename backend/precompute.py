"""Precalcula los datos derivados del backend para que el arranque sea rápido.

Uso (desde la raíz del repositorio):

    python backend/precompute.py

Genera en `backend/data/processed/`:
  - listings.pkl  listings limpios que usa la API
  - reviews.pkl   reseñas ya procesadas (sentimiento y aspectos)
  - meta.json     metadatos y estadísticas base (barrios, baseline, reseñas)

Es un paso offline: el servidor en Render solo lee estos ficheros.
Hay que volver a ejecutarlo si cambian los CSV de `backend/data/`.
"""

from __future__ import annotations

import json
import re
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import app as app_module  # noqa: E402  (necesita el sys.path anterior)

DATA_DIR = BACKEND_DIR / "data"
PROCESSED_DIR = DATA_DIR / "processed"


def build_listings() -> pd.DataFrame:
    listings = pd.read_csv(DATA_DIR / "listings_clean.csv")
    listings["price"] = pd.to_numeric(listings["price"], errors="coerce").round(2)
    listings["latitude"] = pd.to_numeric(listings["latitude"], errors="coerce")
    listings["longitude"] = pd.to_numeric(listings["longitude"], errors="coerce")
    listings["number_of_reviews"] = (
        pd.to_numeric(listings["number_of_reviews"], errors="coerce")
        .fillna(0)
        .astype(int)
    )
    listings["review_scores_rating"] = pd.to_numeric(
        listings["review_scores_rating"], errors="coerce"
    )
    listings["neighbourhood_cleansed"] = listings["neighbourhood_cleansed"].astype(str)
    listings["room_type"] = listings["room_type"].astype(str)
    return listings.dropna(subset=["latitude", "longitude"]).reset_index(drop=True)


def build_reviews(listings: pd.DataFrame) -> pd.DataFrame:
    reviews = pd.read_csv(DATA_DIR / "reviews_clean.csv", parse_dates=["date"])
    reviews["listing_id"] = pd.to_numeric(reviews["listing_id"], errors="coerce")
    reviews = reviews.dropna(subset=["listing_id"]).copy()
    reviews["listing_id"] = reviews["listing_id"].astype(int)
    reviews["comments"] = reviews["comments"].fillna("").astype(str)
    reviews = reviews.merge(
        listings[["id", "neighbourhood_cleansed", "room_type", "price"]],
        left_on="listing_id",
        right_on="id",
        how="inner",
    ).drop(columns=["id"])

    aspects = app_module.ASPECTS
    positive_words = app_module.POSITIVE_WORDS
    negative_words = app_module.NEGATIVE_WORDS
    normalize_text = app_module.normalize_text

    sentiment_values = np.zeros(len(reviews), dtype=np.int8)
    aspect_scores = {key: np.zeros(len(reviews), dtype=np.int8) for key in aspects}
    aspect_mentions = {key: np.zeros(len(reviews), dtype=bool) for key in aspects}

    for index, comment in enumerate(reviews["comments"]):
        normalized = normalize_text(comment)
        positive_total = sum(normalized.count(word) for word in positive_words)
        negative_total = sum(normalized.count(word) for word in negative_words)
        if positive_total > negative_total:
            overall = 1
        elif negative_total > positive_total:
            overall = -1
        else:
            overall = 0
        sentiment_values[index] = overall
        sentences = [
            sentence
            for sentence in re.split(r"[.!?;\n]+", normalized)
            if sentence.strip()
        ]
        for key, (_, terms) in aspects.items():
            if not any(term in normalized for term in terms):
                continue
            aspect_mentions[key][index] = True
            positive_aspect = 0
            negative_aspect = 0
            for sentence in sentences:
                if not any(term in sentence for term in terms):
                    continue
                positive_aspect += sum(
                    sentence.count(word) for word in positive_words
                )
                negative_aspect += sum(
                    sentence.count(word) for word in negative_words
                )
            if positive_aspect == negative_aspect:
                aspect_scores[key][index] = overall
            else:
                aspect_scores[key][index] = (
                    1 if positive_aspect > negative_aspect else -1
                )

    reviews["sentiment"] = sentiment_values
    for key in aspects:
        reviews[f"mention_{key}"] = aspect_mentions[key]
        reviews[f"score_{key}"] = aspect_scores[key]
    return reviews


def build() -> None:
    started = time.time()
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

    geojson = app_module.load_geojson()
    geo_names = [feature["properties"]["neighbourhood"] for feature in geojson["features"]]
    geo_areas = {
        feature["properties"]["neighbourhood"]: app_module.geometry_area(feature["geometry"])
        for feature in geojson["features"]
    }

    listings = build_listings()
    valid_prices = listings["price"].dropna()
    price_p99 = float(valid_prices.quantile(0.99)) if not valid_prices.empty else 0.0
    print(f"listings listos: {len(listings)} filas ({time.time() - started:.1f}s)")

    reviews = build_reviews(listings)
    review_dates = reviews["date"].dropna()
    review_date_min = (
        review_dates.min().strftime("%Y-%m-%d") if not review_dates.empty else None
    )
    review_date_max = (
        review_dates.max().strftime("%Y-%m-%d") if not review_dates.empty else None
    )
    print(f"reseñas procesadas: {len(reviews)} filas ({time.time() - started:.1f}s)")

    # Columnas que necesita la API en tiempo de ejecución (sin comentarios ni fechas).
    review_columns = ["neighbourhood_cleansed", "room_type", "price", "sentiment"]
    for key in app_module.ASPECTS:
        review_columns += [f"mention_{key}", f"score_{key}"]
    reviews_out = reviews[review_columns].reset_index(drop=True)

    # Estadísticas base: se calculan una sola vez con las funciones del propio backend.
    app_module.GEO_NAMES = geo_names
    app_module.GEO_AREAS = geo_areas
    app_module.REVIEW_DATE_MIN = review_date_min
    app_module.REVIEW_DATE_MAX = review_date_max
    raw_per_barrio = app_module.neighbourhood_stats(
        listings, reviews_out, geo_names, geo_areas
    )
    ciudad_baseline = app_module.compute_ciudad_baseline(
        listings, geo_names, raw_per_barrio
    )
    neighbourhood_stats_base = [
        {**item, "vs_city": app_module.city_variation(item, ciudad_baseline)}
        for item in raw_per_barrio
    ]
    review_stats_base = app_module.review_statistics(reviews_out)

    listings.to_pickle(PROCESSED_DIR / "listings.pkl")
    reviews_out.to_pickle(PROCESSED_DIR / "reviews.pkl")
    meta = {
        "geo_names": geo_names,
        "geo_areas": geo_areas,
        "price_p99": price_p99,
        "review_date_min": review_date_min,
        "review_date_max": review_date_max,
        "neighbourhood_names": geo_names,
        "ciudad_baseline": ciudad_baseline,
        "neighbourhood_stats_base": neighbourhood_stats_base,
        "review_stats_base": review_stats_base,
    }
    (PROCESSED_DIR / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False), encoding="utf-8"
    )

    for name in ("listings.pkl", "reviews.pkl", "meta.json"):
        size = (PROCESSED_DIR / name).stat().st_size
        print(f"  {name}: {size / 1024:.1f} KB")
    print(f"precompute terminado en {time.time() - started:.1f}s")


if __name__ == "__main__":
    build()
