import math
import os
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd
import uvicorn
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

BASE_DIR = Path(__file__).resolve().parent
APP_DIR = BASE_DIR.parent / "app"
DATA_DIR = BASE_DIR / "data"
GEOJSON_PATH = APP_DIR / "data" / "barrios.geojson"

ROOM_LABELS = {
    "Entire home/apt": "Vivienda entera",
    "Private room": "Habitación privada",
    "Shared room": "Habitación compartida",
    "Hotel room": "Habitación de hotel",
}
ROOM_CODES = {
    "Entire home/apt": "E",
    "Private room": "P",
    "Shared room": "S",
    "Hotel room": "H",
}
PRICE_BINS = [0, 50, 100, 150, 200, 300, 400, 600, 1000, math.inf]
PRICE_LABELS = [
    "0–50",
    "50–100",
    "100–150",
    "150–200",
    "200–300",
    "300–400",
    "400–600",
    "600–1.000",
    "1.000+",
]
ASPECTS = {
    "noise": (
        "Ruido",
        ("ruid", "noise", "noisy", "loud", "silencio", "silent", "quiet", "tranquil"),
    ),
    "location": (
        "Ubicación",
        (
            "ubicacion",
            "ubicad",
            "situad",
            "centrico",
            "cerca",
            "lejos",
            "location",
            "located",
            "walk",
            "close",
            "far",
            "near",
        ),
    ),
    "cleanliness": (
        "Limpieza",
        ("limpi", "suci", "clean", "dirty", "spotless", "tidy", "higien"),
    ),
    "price": (
        "Precio",
        (
            "precio",
            "caro",
            "barat",
            "price",
            "cost",
            "expensive",
            "cheap",
            "value",
            "dinero",
            "money",
        ),
    ),
    "host": (
        "Anfitrión",
        (
            "anfitrion",
            "host",
            "propietari",
            "dueno",
            "comunicacion",
            "respuesta",
            "atencion",
            "helpful",
            "responsive",
            "friendly",
            "amable",
            "atento",
        ),
    ),
}
POSITIVE_WORDS = (
    "great",
    "amazing",
    "excellent",
    "perfect",
    "wonderful",
    "lovely",
    "beautiful",
    "comfortable",
    "clean",
    "spotless",
    "friendly",
    "helpful",
    "recommend",
    "best",
    "good",
    "nice",
    "superb",
    "fantastic",
    "ideal",
    "quiet",
    "tranquil",
    "convenient",
    "excelente",
    "perfecto",
    "perfecta",
    "maravillos",
    "increible",
    "espectacular",
    "encant",
    "recomend",
    "limpio",
    "limpia",
    "comodo",
    "comoda",
    "amable",
    "atento",
    "atenta",
    "bueno",
    "buena",
    "genial",
    "tranquilo",
    "tranquila",
    "centrico",
    "facil",
    "fabuloso",
    "estupendo",
    "magnifico",
)
NEGATIVE_WORDS = (
    "bad",
    "terrible",
    "awful",
    "horrible",
    "dirty",
    "noisy",
    "noise",
    "uncomfortable",
    "disappointing",
    "rude",
    "expensive",
    "overpriced",
    "problem",
    "issue",
    "smell",
    "far",
    "cold",
    "hot",
    "cramped",
    "dificil",
    "sucio",
    "sucia",
    "ruido",
    "ruidoso",
    "ruidosa",
    "malo",
    "mala",
    "pesimo",
    "decepcion",
    "incomodo",
    "caro",
    "lejos",
    "problema",
    "suciedad",
    "olor",
    "frio",
    "calor",
    "pequeno",
    "estafa",
    "molest",
    "desagradable",
)


def normalize_text(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", str(value).casefold())
    return "".join(char for char in decomposed if not unicodedata.combining(char))


def load_geojson() -> dict:
    if not GEOJSON_PATH.exists():
        return {"type": "FeatureCollection", "features": []}
    import json

    with GEOJSON_PATH.open("r", encoding="utf-8") as handle:
        return json.load(handle)


GEOJSON = load_geojson()
GEO_NAMES = [
    feature["properties"]["neighbourhood"] for feature in GEOJSON["features"]
]


def ring_area(ring: list) -> float:
    if len(ring) < 3:
        return 0.0
    mean_latitude = sum(point[1] for point in ring) / len(ring)
    latitude_scale = math.cos(math.radians(mean_latitude))
    points = [
        (
            math.radians(point[0]) * 6371.0088 * latitude_scale,
            math.radians(point[1]) * 6371.0088,
        )
        for point in ring
    ]
    return abs(
        sum(
            points[index][0] * points[(index + 1) % len(points)][1]
            - points[(index + 1) % len(points)][0] * points[index][1]
            for index in range(len(points))
        )
    ) / 2


def geometry_area(geometry: dict) -> float:
    coordinates = geometry.get("coordinates", [])
    if geometry.get("type") == "Polygon":
        polygons = [coordinates]
    elif geometry.get("type") == "MultiPolygon":
        polygons = coordinates
    else:
        return 0.0
    total = 0.0
    for polygon in polygons:
        if not polygon:
            continue
        total += ring_area(polygon[0])
        total -= sum(ring_area(hole) for hole in polygon[1:])
    return max(total, 0.0)


GEO_AREAS = {
    feature["properties"]["neighbourhood"]: geometry_area(feature["geometry"])
    for feature in GEOJSON["features"]
}


LISTINGS = pd.read_csv(DATA_DIR / "listings_clean.csv")
LISTINGS["price"] = pd.to_numeric(LISTINGS["price"], errors="coerce").round(2)
LISTINGS["latitude"] = pd.to_numeric(LISTINGS["latitude"], errors="coerce")
LISTINGS["longitude"] = pd.to_numeric(LISTINGS["longitude"], errors="coerce")
LISTINGS["number_of_reviews"] = (
    pd.to_numeric(LISTINGS["number_of_reviews"], errors="coerce").fillna(0).astype(int)
)
LISTINGS["review_scores_rating"] = pd.to_numeric(
    LISTINGS["review_scores_rating"], errors="coerce"
)
LISTINGS["neighbourhood_cleansed"] = LISTINGS["neighbourhood_cleansed"].astype(str)
LISTINGS["room_type"] = LISTINGS["room_type"].astype(str)
LISTINGS = LISTINGS.dropna(subset=["latitude", "longitude"]).reset_index(drop=True)

VALID_PRICES = LISTINGS["price"].dropna()
PRICE_P99 = (
    float(VALID_PRICES.quantile(0.99)) if not VALID_PRICES.empty else 0.0
)

REVIEWS = pd.read_csv(DATA_DIR / "reviews_clean.csv", parse_dates=["date"])
REVIEWS["listing_id"] = pd.to_numeric(REVIEWS["listing_id"], errors="coerce")
REVIEWS = REVIEWS.dropna(subset=["listing_id"]).copy()
REVIEWS["listing_id"] = REVIEWS["listing_id"].astype(int)
REVIEWS["comments"] = REVIEWS["comments"].fillna("").astype(str)
REVIEWS = REVIEWS.merge(
    LISTINGS[
        [
            "id",
            "neighbourhood_cleansed",
            "room_type",
            "price",
        ]
    ],
    left_on="listing_id",
    right_on="id",
    how="inner",
).drop(columns=["id"])

sentiment_values = np.zeros(len(REVIEWS), dtype=np.int8)
aspect_scores = {
    key: np.zeros(len(REVIEWS), dtype=np.int8) for key in ASPECTS
}
aspect_mentions = {
    key: np.zeros(len(REVIEWS), dtype=bool) for key in ASPECTS
}

for index, comment in enumerate(REVIEWS["comments"]):
    normalized = normalize_text(comment)
    positive_total = sum(normalized.count(word) for word in POSITIVE_WORDS)
    negative_total = sum(normalized.count(word) for word in NEGATIVE_WORDS)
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
    for key, (_, terms) in ASPECTS.items():
        if not any(term in normalized for term in terms):
            continue
        aspect_mentions[key][index] = True
        positive_aspect = 0
        negative_aspect = 0
        for sentence in sentences:
            if not any(term in sentence for term in terms):
                continue
            positive_aspect += sum(
                sentence.count(word) for word in POSITIVE_WORDS
            )
            negative_aspect += sum(
                sentence.count(word) for word in NEGATIVE_WORDS
            )
        if positive_aspect == negative_aspect:
            aspect_scores[key][index] = overall
        else:
            aspect_scores[key][index] = (
                1 if positive_aspect > negative_aspect else -1
            )

REVIEWS["sentiment"] = sentiment_values
for key in ASPECTS:
    REVIEWS[f"mention_{key}"] = aspect_mentions[key]
    REVIEWS[f"score_{key}"] = aspect_scores[key]

REVIEW_DATES = REVIEWS["date"].dropna()
REVIEW_DATE_MIN = (
    REVIEW_DATES.min().strftime("%Y-%m-%d") if not REVIEW_DATES.empty else None
)
REVIEW_DATE_MAX = (
    REVIEW_DATES.max().strftime("%Y-%m-%d") if not REVIEW_DATES.empty else None
)


def safe_float(value, digits: int = 2):
    if value is None or pd.isna(value):
        return None
    return round(float(value), digits)


def filtered_listings(
    neighbourhood: Optional[str],
    room_type: Optional[str],
    price_min: Optional[float],
    price_max: Optional[float],
) -> pd.DataFrame:
    result = LISTINGS
    if neighbourhood:
        result = result[result["neighbourhood_cleansed"] == neighbourhood]
    if room_type:
        result = result[result["room_type"] == room_type]
    if price_min is not None or price_max is not None:
        result = result[result["price"].notna()]
        if price_min is not None:
            result = result[result["price"] >= price_min]
        if price_max is not None:
            result = result[result["price"] <= price_max]
    return result


def filtered_reviews(
    neighbourhood: Optional[str],
    room_type: Optional[str],
    price_min: Optional[float],
    price_max: Optional[float],
) -> pd.DataFrame:
    result = REVIEWS
    if neighbourhood:
        result = result[result["neighbourhood_cleansed"] == neighbourhood]
    if room_type:
        result = result[result["room_type"] == room_type]
    if price_min is not None or price_max is not None:
        result = result[result["price"].notna()]
        if price_min is not None:
            result = result[result["price"] >= price_min]
        if price_max is not None:
            result = result[result["price"] <= price_max]
    return result


def neighbourhood_stats(
    listings: pd.DataFrame, reviews: pd.DataFrame
) -> list[dict]:
    review_counts = reviews.groupby("neighbourhood_cleansed").size()
    names = GEO_NAMES or sorted(listings["neighbourhood_cleansed"].unique())
    output = []
    for name in names:
        subset = listings[listings["neighbourhood_cleansed"] == name]
        total = int(len(subset))
        area = GEO_AREAS.get(name)
        prices = subset["price"].dropna()
        ratings = subset["review_scores_rating"].dropna()
        whole = int((subset["room_type"] == "Entire home/apt").sum())
        private = int((subset["room_type"] == "Private room").sum())
        shared = int((subset["room_type"] == "Shared room").sum())
        hotel = int((subset["room_type"] == "Hotel room").sum())
        output.append(
            {
                "name": name,
                "listings": total,
                "avg_price": safe_float(prices.mean()) if not prices.empty else None,
                "avg_rating": safe_float(ratings.mean()) if not ratings.empty else None,
                "entire_pct": round(whole / total * 100, 1) if total else None,
                "private_pct": round(private / total * 100, 1) if total else None,
                "shared_pct": round(shared / total * 100, 1) if total else None,
                "hotel_pct": round(hotel / total * 100, 1) if total else None,
                "density": round(total / area, 2) if area and total else 0.0,
                "area_km2": safe_float(area, 2),
                "reviews": int(review_counts.get(name, 0)),
            }
        )
    return sorted(output, key=lambda item: item["listings"], reverse=True)


def review_statistics(reviews: pd.DataFrame) -> dict:
    total = int(len(reviews))
    if total == 0:
        return {
            "sample_size": 0,
            "date_range": [REVIEW_DATE_MIN, REVIEW_DATE_MAX],
            "overall": {
                "positive": 0,
                "negative": 0,
                "neutral": 0,
                "positive_pct": 0.0,
                "negative_pct": 0.0,
                "neutral_pct": 0.0,
                "score": 0.0,
            },
            "keywords": [],
            "by_neighbourhood": [],
        }
    sentiments = reviews["sentiment"]
    positive = int((sentiments == 1).sum())
    negative = int((sentiments == -1).sum())
    neutral = total - positive - negative
    keywords = []
    for key, (label, _) in ASPECTS.items():
        mentions = reviews[f"mention_{key}"]
        scores = reviews[f"score_{key}"]
        mentioned = int(mentions.sum())
        positive_mentions = int(((scores == 1) & mentions).sum())
        negative_mentions = int(((scores == -1) & mentions).sum())
        keywords.append(
            {
                "key": key,
                "label": label,
                "mentions": mentioned,
                "positive": positive_mentions,
                "negative": negative_mentions,
                "neutral": mentioned - positive_mentions - negative_mentions,
            }
        )
    keywords.sort(key=lambda item: item["mentions"], reverse=True)
    by_neighbourhood = []
    names = GEO_NAMES or sorted(reviews["neighbourhood_cleansed"].unique())
    for name in names:
        subset = reviews[reviews["neighbourhood_cleansed"] == name]
        count = int(len(subset))
        if count == 0:
            by_neighbourhood.append(
                {
                    "name": name,
                    "reviews": 0,
                    "positive": 0,
                    "negative": 0,
                    "neutral": 0,
                    "score": 0.0,
                    "keywords": {},
                }
            )
            continue
        local_positive = int((subset["sentiment"] == 1).sum())
        local_negative = int((subset["sentiment"] == -1).sum())
        local_neutral = count - local_positive - local_negative
        local_keywords = {}
        for key, _ in ASPECTS.items():
            mentioned = subset[f"mention_{key}"]
            scores = subset[f"score_{key}"]
            local_keywords[key] = {
                "mentions": int(mentioned.sum()),
                "positive": int(((scores == 1) & mentioned).sum()),
                "negative": int(((scores == -1) & mentioned).sum()),
            }
        by_neighbourhood.append(
            {
                "name": name,
                "reviews": count,
                "positive": local_positive,
                "negative": local_negative,
                "neutral": local_neutral,
                "score": round(
                    (local_positive - local_negative) / count * 100, 1
                ),
                "keywords": local_keywords,
            }
        )
    by_neighbourhood.sort(key=lambda item: item["reviews"], reverse=True)
    return {
        "sample_size": total,
        "date_range": [REVIEW_DATE_MIN, REVIEW_DATE_MAX],
        "overall": {
            "positive": positive,
            "negative": negative,
            "neutral": neutral,
            "positive_pct": round(positive / total * 100, 1),
            "negative_pct": round(negative / total * 100, 1),
            "neutral_pct": round(neutral / total * 100, 1),
            "score": round((positive - negative) / total * 100, 1),
        },
        "keywords": keywords,
        "by_neighbourhood": by_neighbourhood,
    }


app = FastAPI(title="Monitor de Presión Turística", version="1.0.0")
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.getenv("ALLOWED_ORIGINS", "").split(",")
        if origin.strip()
    ],
    allow_origin_regex=(
        r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$"
        r"|^https://[a-z0-9-]+\.github\.io$"
        r"|^https://[a-z0-9-]+\.onrender\.com$"
    ),
    allow_credentials=False,
    allow_methods=["GET", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "listings": int(len(LISTINGS)),
        "reviews_sample": int(len(REVIEWS)),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


NEIGHBOURHOOD_NAMES = (
    GEO_NAMES
    if GEO_NAMES
    else sorted(LISTINGS["neighbourhood_cleansed"].dropna().unique().tolist())
)


@app.get("/api/meta")
def meta():
    room_counts = LISTINGS["room_type"].value_counts()
    price_values = LISTINGS["price"].dropna()
    return {
        "city": "Málaga",
        "country": "España",
        "source": "Inside Airbnb",
        "snapshot": "2026-09-28",
        "currency": "USD",
        "totals": {
            "listings": int(len(LISTINGS)),
            "reviews": int(len(REVIEWS)),
            "neighbourhoods": int(len(GEO_NAMES)),
        },
        "price": {
            "min": safe_float(price_values.min()) if not price_values.empty else None,
            "max": safe_float(price_values.max()) if not price_values.empty else None,
            "p99": safe_float(PRICE_P99) if not price_values.empty else None,
        },
        "review_dates": [REVIEW_DATE_MIN, REVIEW_DATE_MAX],
        "neighbourhoods": NEIGHBOURHOOD_NAMES,
        "room_types": [
            {
                "value": room_type,
                "label": ROOM_LABELS.get(room_type, room_type),
                "count": int(room_counts.get(room_type, 0)),
            }
            for room_type in [
                "Entire home/apt",
                "Private room",
                "Shared room",
                "Hotel room",
            ]
        ],
    }


@app.get("/api/dashboard")
def dashboard(
    neighbourhood: Optional[str] = Query(default=None),
    room_type: Optional[str] = Query(default=None),
    price_min: Optional[float] = Query(default=None, ge=0),
    price_max: Optional[float] = Query(default=None, ge=0),
):
    listings = filtered_listings(neighbourhood, room_type, price_min, price_max)
    reviews = filtered_reviews(neighbourhood, room_type, price_min, price_max)
    stats = neighbourhood_stats(listings, reviews)
    total = int(len(listings))
    prices = listings["price"].dropna()
    ratings = listings["review_scores_rating"].dropna()
    entire = int((listings["room_type"] == "Entire home/apt").sum())
    active_neighbourhoods = int((listings.groupby("neighbourhood_cleansed").size() > 0).sum())
    points = []
    for row in listings.itertuples():
        points.append(
            [
                round(float(row.latitude), 5),
                round(float(row.longitude), 5),
                safe_float(row.price),
                ROOM_CODES.get(row.room_type, "E"),
                int(row.id),
                safe_float(row.review_scores_rating),
                int(row.number_of_reviews),
            ]
        )
    price_counts = (
        pd.cut(
            prices,
            bins=PRICE_BINS,
            labels=PRICE_LABELS,
            right=False,
            include_lowest=True,
        )
        .value_counts()
        .reindex(PRICE_LABELS, fill_value=0)
    )
    room_counts = listings["room_type"].value_counts()
    supply = [
        {
            "name": item["name"],
            "listings": item["listings"],
            "avg_price": item["avg_price"],
        }
        for item in stats
    ]
    return {
        "filters": {
            "neighbourhood": neighbourhood,
            "room_type": room_type,
            "price_min": price_min,
            "price_max": price_max,
        },
        "kpis": {
            "listings": total,
            "avg_price": safe_float(prices.mean()) if not prices.empty else None,
            "entire_pct": round(entire / total * 100, 1) if total else None,
            "avg_rating": safe_float(ratings.mean()) if not ratings.empty else None,
            "reviews": int(len(reviews)),
            "neighbourhoods": active_neighbourhoods,
        },
        "neighbourhoods": stats,
        "points": points,
        "charts": {
            "price_distribution": {
                "labels": PRICE_LABELS,
                "values": [int(value) for value in price_counts.tolist()],
            },
            "supply_by_neighbourhood": supply,
            "room_types": [
                {
                    "value": room_type,
                    "label": ROOM_LABELS.get(room_type, room_type),
                    "count": int(room_counts.get(room_type, 0)),
                }
                for room_type in [
                    "Entire home/apt",
                    "Private room",
                    "Shared room",
                    "Hotel room",
                ]
            ],
        },
    }


@app.get("/api/reviews")
def reviews_analysis(
    neighbourhood: Optional[str] = Query(default=None),
    room_type: Optional[str] = Query(default=None),
    price_min: Optional[float] = Query(default=None, ge=0),
    price_max: Optional[float] = Query(default=None, ge=0),
):
    reviews = filtered_reviews(neighbourhood, room_type, price_min, price_max)
    return review_statistics(reviews)


if APP_DIR.exists():
    app.mount("/", StaticFiles(directory=str(APP_DIR), html=True), name="app")


if __name__ == "__main__":
    uvicorn.run(
        "app:app",
        host="0.0.0.0",
        port=int(os.getenv("PORT", "8000")),
        reload=False,
    )
