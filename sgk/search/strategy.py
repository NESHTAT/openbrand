"""Project-local strategy and explainable, offline classification."""

import re
import unicodedata
from hashlib import sha256
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

Term = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]
Terms = Annotated[list[Term], Field(max_length=60)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Source(Strict):
    kind: Literal[
        "rss",
        "search_rss",
        "jsonfeed",
        "http",
        "api",
        "search",
        "file",
        "dynamic",
        "discourse",
        "reviews",
        "vk_wall",
    ]
    url: str = Field(max_length=1500)
    topic: str = Field(default="", max_length=160)
    geography: str = Field(default="", max_length=120)
    channel: Literal[
        "official",
        "industry",
        "regional",
        "community",
        "social",
        "reviews",
        "forum",
        "registry",
        "api",
        "custom",
    ] = "custom"
    restrictions: str = Field(default="", max_length=300)
    auth_required: bool | None = None
    approved: bool = False
    allow_ai: bool = False

    @field_validator("url")
    @classmethod
    def public(cls, value, info):
        if info.data.get("kind") == "file" and value == "file:import":
            return value
        p = urlsplit(value)
        if info.data.get("kind") == "search_rss" and (value.count("{q}") != 1 or "{q}" not in p.query):
            raise ValueError("Для поиска по RSS нужен один параметр запроса с {q}")
        if (
            p.scheme != "https"
            or not p.hostname
            or p.port not in (443, None)
            or "@" in p.netloc
            or p.fragment
            or "\\" in value
            or not value.isprintable()
            or re.search(r"(?i)(token|key|secret|password|signature)=", value)
        ):
            raise ValueError("Нужен публичный HTTPS URL без секретов")
        return value


class Fact(Strict):
    field: Term
    value: str = Field(max_length=500)
    url: str = Field(pattern=r"^https://www\.wikidata\.org/wiki/Q\d+(#P\d+)?$")
    fetched: str = Field(max_length=48)
    status: Literal["single_source", "user_confirmed"]


class MonitoringProject(Strict):
    subject: Term
    facts: list[Fact] = Field(default=[], max_length=200)
    mode: Literal["Hybrid", "Manual", "Automatic"] = "Hybrid"
    entity: str = Field(default="", pattern=r"^(Q[1-9]\d{0,12})?$")
    goals: Terms = []
    aliases: Terms = []
    brands: Terms = []
    products: Terms = []
    competitors: Terms = []
    regions: Terms = []
    languages: Terms = ["ru"]
    categories: Terms = []
    keywords: Terms = []
    exclude: Terms = []
    queries: Terms = []
    sources: list[Source] = Field(default=[], max_length=10)
    interval: int = Field(default=360, ge=15, le=43200)
    budget: int = Field(default=100, ge=1, le=500)
    retention: int = Field(default=90, ge=1, le=3650)
    relevance: Literal["subject", "context"] = "subject"
    provider: Literal["rules", "corporate"] = "rules"
    notify: Literal["off", "negative", "events"] = "events"
    report: Literal["json", "text"] = "json"

    @field_validator(
        "goals",
        "aliases",
        "brands",
        "products",
        "competitors",
        "regions",
        "languages",
        "categories",
        "keywords",
        "exclude",
        "queries",
        mode="before",
    )
    @classmethod
    def omit_blank_lines(cls, values):
        if isinstance(values, list):
            return [x for x in values if not isinstance(x, str) or x.strip()]
        return values


def norm(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().replace("ё", "е").split())


def unique(values):
    return list(dict.fromkeys(x[:180].strip() for x in values if x.strip()))[:60]


def propose(p):
    if p.mode == "Manual":
        return p
    words = re.findall(r"\w+", p.subject)
    variants = [" ".join(words)] if words else []
    if len(words) >= 3:
        variants.append("".join(w[0] for w in words).upper())
    names = unique([p.subject, *p.aliases, *p.brands, *variants])
    categories = p.categories or unique([*p.keywords, *p.products, *p.goals]) or ["Упоминания"]
    context = [*p.products, *p.regions, *p.goals, *p.keywords, *p.competitors, *categories, "сбой", "жалоба"]
    queries = unique([*p.queries, *names, *(f"{p.subject} {x}" for x in context)])
    return p.model_copy(
        update={
            "queries": queries,
            "categories": categories,
            "aliases": unique([*p.aliases, *(x for x in variants if x != p.subject)]),
        }
    )


def query_text(query, exclusions, operators=False):
    if not operators:
        return query
    return " ".join([query, *(f'-"{x.replace(chr(34), "")}"' for x in exclusions)])


def fingerprint(body):
    return sha256(norm(body).encode()).hexdigest()


def classify(p, body):
    return evaluate_rules(p, body).get("analysis")


def evaluate_record(p, item):
    """Keep live collection and source comparisons on the same language and topic rules."""
    language = item["language"].lower().split("-")[0]
    if language and p.languages and language not in p.languages:
        return {"reason": "language"}
    return evaluate_rules(p, item["body"])


def evaluate_rules(p, body):
    """Use the same decision path for ingestion and unsaved strategy previews."""
    text = norm(body)

    def hits(values):
        return [
            v
            for v in values
            if norm(v) in text and re.search(r"(?<!\w)" + re.escape(norm(v)) + r"(?!\w)", text)
        ]

    if not text:
        return {"reason": "empty"}
    excluded = hits(p.exclude)
    if excluded:
        return {"reason": "excluded", "excluded": excluded}
    identity = hits([p.subject, *p.aliases, *p.brands])
    if not identity:
        return {"reason": "identity"}
    context = hits([*p.keywords, *p.products, *p.categories, *p.regions])
    if p.relevance == "context" and not context:
        return {"reason": "context", "identity": identity}
    queries = [q for q in p.queries if all(norm(word) in text for word in q.split())]
    if p.queries and not queries:
        return {"reason": "queries", "identity": identity, "context": context}
    negative = hits(["сбой", "авария", "жалоба", "плохо", "отказ", "outage", "failure"])
    positive = hits(["спасибо", "отлично", "успех", "excellent"])
    events = hits(["сбой", "авария", "открытие", "запуск", "отзыв", "outage", "launch"])
    analysis = {
        "identity": identity,
        "context": context,
        "queries": queries,
        "sentiment": "negative" if negative else "positive" if positive else "neutral",
        "evidence": negative or positive,
        "categories": hits(p.categories),
        "events": events,
        "regions": hits(p.regions),
        "competitors": hits(p.competitors),
        "alert": bool((p.notify == "negative" and negative) or (p.notify == "events" and events)),
        "method": "rules-v1",
    }
    return {"reason": "matched", "analysis": analysis}
