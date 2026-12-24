"""Public, bounded read-only connectors. Never follow links returned by a parser."""

import json
import os
import re
from datetime import UTC, datetime
from urllib.parse import quote, urlencode, urlsplit

from lxml import etree, html

from openbrand_core.collectors.articles import articles
from openbrand_core.collectors.community import discourse, reviews, vk_wall
from openbrand_core.collectors.custom import rss_records
from openbrand_core.collectors.native_feed import decode
from openbrand_core.collectors.network import fetch_feed, fetch_html, fetch_public, validated
from openbrand_core.search.strategy import Source, query_text

WIKI = "https://www.wikidata.org/w/api.php?"
PROPERTIES = {
    "P1448": "Официальное название",
    "P856": "Сайт",
    "P1019": "Веб-лента",
    "P1581": "Официальный блог",
    "P2397": "YouTube",
    "P3789": "Telegram",
    "P1454": "Правовая форма",
    "P1278": "LEI",
    "P452": "Отрасль",
    "P1056": "Продукты и услуги",
    "P1716": "Бренды",
    "P17": "Страна",
    "P2541": "Территория",
    "P355": "Дочерние организации",
    "P749": "Головная организация",
    "P159": "Штаб-квартира",
    "P2002": "X",
    "P2013": "Facebook",
    "P3185": "VK",
    "P527": "Подразделения",
    "P101": "Направления",
}


def wiki(**params):
    url = WIKI + urlencode(dict(format="json", **params))
    data = json.loads(fetch_public(urlsplit(url), 2_000_000, "application/json"))
    if "error" in data:
        raise ValueError("Wikidata API")
    return data


def current_claims(item, prop):
    for claim in item.get("claims", {}).get(prop, [])[:8]:
        if claim.get("rank") != "deprecated" and "P582" not in claim.get("qualifiers", {}):
            yield claim


def claim_ids(item, prop):
    for claim in current_claims(item, prop):
        value = claim["mainsnak"].get("datavalue", {}).get("value")
        if isinstance(value, dict) and re.fullmatch(r"Q[1-9]\d{0,12}", str(value.get("id", ""))):
            yield value["id"]


def discover(p):
    lang = "ru" if "ru" in p.languages else "en"
    now = datetime.now(UTC).isoformat()
    if not p.entity:
        found = wiki(action="wbsearchentities", search=p.subject, language=lang, limit=8)
        return {
            "candidates": [
                {
                    "id": x["id"],
                    "name": x.get("label"),
                    "description": x.get("description"),
                    "url": "https://www.wikidata.org/wiki/" + x["id"],
                    "fetched": now,
                    "status": "candidate",
                }
                for x in found["search"]
            ]
        }
    item = wiki(action="wbgetentities", ids=p.entity, languages=f"{lang}|en", props="labels|aliases|claims")[
        "entities"
    ][p.entity]
    if "missing" in item:
        raise ValueError("Unknown entity")
    origin = "https://www.wikidata.org/wiki/" + p.entity
    facts = []

    def add(label, value, prop=""):
        if value:
            facts.append(
                {
                    "field": label,
                    "value": str(value)[:500],
                    "url": origin + ("#" + prop if prop else ""),
                    "fetched": now,
                    "status": "single_source",
                }
            )

    for data in item.get("labels", {}).values():
        add("Название", data["value"])
    for entries in item.get("aliases", {}).values():
        for data in entries[:12]:
            add("Алиас", data["value"])
    refs = []
    for key, label in PROPERTIES.items():
        for claim in current_claims(item, key):
            value = claim["mainsnak"].get("datavalue", {}).get("value")
            if key in {"P856", "P1019", "P1581", "P2397", "P3789", "P3185"} and (
                not isinstance(value, str) or len(value) > 500
            ):
                continue
            if key in {"P1019", "P1581"}:
                try:
                    Source(kind="http", url=value)
                except ValueError:
                    continue
            if isinstance(value, dict) and "id" in value:
                refs.append((key, value["id"]))
            else:
                add(label, value.get("text") if isinstance(value, dict) else value, key)
    industry = None
    if refs:
        labels = wiki(
            action="wbgetentities",
            ids="|".join(dict.fromkeys(x for _, x in refs[:45])),
            languages=f"{lang}|en",
            props="labels",
        )["entities"]
        for key, ref in refs[:45]:
            names = labels.get(ref, {}).get("labels", {})
            label = (names.get(lang) or names.get("en") or {}).get("value")
            add(PROPERTIES[key], label, key)
            if key == "P452" and label and not industry and ref in claim_ids(item, "P452"):
                industry = {"id": ref, "label": label[:180]}
    if industry:
        industry["types"] = list(claim_ids(item, "P31"))
        industry["sectors"] = list(claim_ids(item, "P452"))
        industry["products"] = list(claim_ids(item, "P1056"))
        industry["related"] = set(claim_ids(item, "P749")) | set(claim_ids(item, "P355"))
    return {"facts": facts, "industry": industry}


def industry_peers(p, industry):
    """Search one industry index and check the returned claims, never following external URLs."""
    lang = "ru" if "ru" in p.languages else "en"
    result = wiki(
        action="query", list="search", srnamespace=0, srlimit=8, srprop="",
        srsearch=f"haswbstatement:P452={industry['id']}",
    )
    ids = list(dict.fromkeys(
        hit["title"] for hit in result["query"]["search"][:8]
        if re.fullmatch(r"Q[1-9]\d{0,12}", hit["title"]) and hit["title"] != p.entity
        and hit["title"] not in industry["related"]
    ))[:5]
    if not ids:
        return []
    entities = wiki(
        action="wbgetentities", ids="|".join(ids), languages=f"{lang}|en", props="labels|claims"
    )["entities"]
    peers = []
    for qid in ids:
        item = entities.get(qid, {})
        sectors = set(claim_ids(item, "P452"))
        types = set(claim_ids(item, "P31"))
        if not types or industry["id"] not in sectors or item.get("claims", {}).get("P576"):
            continue
        if p.entity in claim_ids(item, "P749") or p.entity in claim_ids(item, "P355"):
            continue
        matches = (
            ("продукт", "P1056", set(claim_ids(item, "P1056")).intersection(industry["products"])),
            ("ещё одна отрасль", "P452", sectors.intersection(industry["sectors"]) - {industry["id"]}),
            ("тип объекта", "P31", types.intersection(industry["types"]) - {"Q43229"}),
        )
        overlap = [label for label, _, ids_found in matches if ids_found]
        if not overlap:
            continue
        labels = item.get("labels", {})
        name = (labels.get(lang) or labels.get("en") or {}).get("value", "").strip()
        if name and len(name) <= 180 and name.isprintable():
            evidence = {"P452": [industry["id"]]}
            for _, prop, ids_found in matches:
                if ids_found:
                    evidence.setdefault(prop, []).extend(sorted(ids_found))
            peers.append({"name": name, "industry": industry["label"], "overlap": overlap,
                          "entity": qid, "shared_claims": evidence,
                          "url": f"https://www.wikidata.org/wiki/{qid}#P452"})
    return sorted(peers, key=lambda peer: len(peer["overlap"]), reverse=True)


def suggestions(p, facts, *, directory=True):
    candidates = [
        {"url": f["value"], "kind": "http", "channel": "official", "topic": "Официальный сайт"}
        for f in facts
        if f["field"] == "Сайт"
    ]
    endpoint = os.getenv("OB_DIRECTORY_URL")
    if directory and endpoint:
        # Operator-approved directory: JSON list of {url, kind, topic, geography}.
        url = endpoint.replace("{q}", quote(" ".join([p.subject, *p.regions]), safe=""))
        data = json.loads(fetch_feed(url, 250000, "application/json"))
        if not isinstance(data, list):
            raise ValueError("Invalid directory response")
        for result in data[:20]:
            if isinstance(result, dict):
                candidates.append({k: v for k, v in result.items() if k not in ("approved", "allow_ai")})
    output = {}
    for candidate in candidates:
        try:
            s = Source.model_validate(candidate)
        except ValueError:
            continue
        if s.kind != "file":
            output.setdefault(s.url, s.model_dump())
    return list(output.values())[:10]


def _feed_html(markup):
    try:
        doc = html.fragment_fromstring(
            markup[:32000], create_parent=True, parser=html.HTMLParser(no_network=True)
        )
    except (etree.ParserError, ValueError):
        return ""
    for node in doc.xpath(".//script|.//style|.//template|.//noscript"):
        node.drop_tree()
    # Keep words split by inline formatting intact, but separate adjacent blocks.
    for node in doc.iter("p", "div", "br", "li", "tr", "td", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote"):
        if node is not doc:
            node.text = " " + (node.text or "")
            node.tail = " " + (node.tail or "")
    return " ".join(doc.text_content().split())


def _rss_text(entry):
    """Use only inline text, never external Atom content or enclosures."""

    def extract(part):
        if part.get("src"):
            return ""
        kind = part.get("type", "text/plain").split(";")[0].strip().lower()
        value = part.get("value", "")
        if kind in ("text/html", "application/xhtml+xml"):
            value = _feed_html(value)
        elif kind != "text/plain":
            return ""
        return " ".join(value.split())

    title = extract(entry.get("title_detail", {})) or entry["title"].strip()
    summary = extract(entry.get("summary_detail", {}))
    # Atom may carry several representations of the same article.
    content = max(map(extract, entry.get("content", [])), key=len, default="")
    parts = []
    for text in (title, summary, content):
        if not text or any(kept == text or kept.startswith(text + " ") for kept in parts):
            continue
        parts = [kept for kept in parts if not text.startswith(kept + " ")]
        parts.append(text)
    return " ".join(parts)


def json_feed(payload):
    feed = decode("jsonfeed", payload)
    if feed is None:
        feed = json.loads(payload)
    if (
        not isinstance(feed, dict)
        or feed.get("version") not in ("https://jsonfeed.org/version/1", "https://jsonfeed.org/version/1.1")
        or not isinstance(feed.get("items"), list)
    ):
        raise ValueError("Invalid JSON Feed")

    def field(obj, key):
        value = obj.get(key)
        return value.strip() if isinstance(value, str) else ""

    rows = []
    for item in feed["items"][:500]:
        if not isinstance(item, dict):
            continue
        text = field(item, "content_text")
        markup = field(item, "content_html")
        if not text and markup:
            text = _feed_html(markup)
        title = field(item, "title")
        body = " ".join(dict.fromkeys([title, text or field(item, "summary")])).strip()
        link = field(item, "url") or field(item, "external_url")
        if link:
            try:
                address = urlsplit(link)
                if not address.hostname or address.scheme not in ("https", "http") or "@" in address.netloc:
                    continue
            except ValueError:
                continue
        rows.append(
            {
                "body": body,
                "original_url": link,
                "published": field(item, "date_published"),
                "language": field(item, "language") or field(feed, "language"),
            }
        )
    return rows


def records(source, p, imported, offset=0, *, allow_empty_search=False):
    url = source.url
    if source.kind == "file":
        rows = imported
    else:
        if not source.approved or source.auth_required:
            raise PermissionError("Не подтверждены условия доступа")
        host = validated(url).hostname
        if source.kind in ("search", "search_rss"):
            if "{q}" not in url or "{q}" in urlsplit(url).netloc:
                raise ValueError("Expected query template")
            queries = p.queries or ([p.subject] if source.kind == "search_rss" else [])
            if not queries:
                raise ValueError("Expected query")
            operators = host in os.getenv("OB_OPERATOR_HOSTS", "").split(",")
            q = query_text(queries[offset % len(queries)], p.exclude, operators)
            url = url.replace("{q}", quote(q, safe=""))
            if len(url) > 8192:
                raise ValueError("Query too long")
        if source.kind == "http":
            rows = articles(fetch_html(url, 500000), url)
        elif source.kind == "reviews":
            rows = reviews(fetch_html(url, 500000), url)
        elif source.kind in ("discourse", "vk_wall"):
            data = json.loads(fetch_feed(url, 500000, "application/json"))
            rows = discourse(data, url) if source.kind == "discourse" else vk_wall(data)
        elif source.kind == "dynamic":
            # Only pre-registered rendered feeds. No arbitrary browser navigation.
            if host not in os.getenv("OB_RENDERED_HOSTS", "").split(","):
                raise PermissionError("Не настроен поставщик рендеринга")
            rows = json.loads(fetch_feed(url, 500000, "application/json"))
        elif source.kind == "jsonfeed":
            rows = json_feed(fetch_feed(url, 500000, "application/feed+json,application/json"))
        elif source.kind in ("rss", "search_rss"):
            payload = fetch_feed(url, 500000)
            if re.search(rb"<!\s*(doctype|entity)", payload, re.IGNORECASE):
                raise ValueError("DTD")
            rows = json.loads(
                rss_records(payload, host, publication_only=True, entry_text=_rss_text)
            )
        else:
            rows = json.loads(fetch_feed(url, 500000, "application/json"))
    if allow_empty_search and source.kind in ("search", "search_rss") and rows == []:
        return []
    if not isinstance(rows, list) or not rows:
        raise ValueError("Нет проверяемых записей")
    valid = []
    for row in rows[:500]:
        if not isinstance(row, dict) or not isinstance(row.get("body"), str):
            continue
        body = " ".join(row["body"][:12000].replace("\x00", "").split())
        link = str(row.get("original_url") or url)[:2048]
        published = str(row.get("published") or "")[:64]
        language = str(row.get("language") or "")[:32]
        # PostgreSQL text and JSONB reject NUL and unpaired UTF-16 surrogates.
        if re.search(r"[\x00\ud800-\udfff]", body + link + published + language):
            continue
        if body and (link == "file:import" or link.startswith(("https://", "http://"))):
            valid.append(
                {
                    "body": body,
                    "link": link,
                    "published": published,
                    "language": language,
                }
            )
    if not valid:
        raise ValueError("Неверный формат")
    return valid
