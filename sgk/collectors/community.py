"""Local social exports and bounded public forum/review parsers. No network I/O."""

import json
from datetime import UTC, datetime
from urllib.parse import urlsplit

from lxml import html


def text(value):
    return value.strip() if isinstance(value, str) else ""


def batch(items):
    if not isinstance(items, list) or len(items) > 500:
        raise ValueError("Expected up to 500 records")
    return (item for item in items if isinstance(item, dict))


def vk_wall(data):
    response = data.get("response") if isinstance(data, dict) else None
    if not isinstance(response, dict) or "error" in data:
        raise ValueError("Invalid wall response")
    rows = []
    for item in batch(response.get("items")):
        owner, post = item.get("owner_id"), item.get("id")
        if type(owner) is not int or not owner or type(post) is not int or post < 1:
            continue
        stamp = item.get("date")
        published = ""
        if type(stamp) is int and 0 < stamp < 253402300800:
            published = datetime.fromtimestamp(stamp, UTC).isoformat()
        rows.append(
            {
                "body": text(item.get("text")),
                "published": published,
                "original_url": f"https://vk.com/wall{owner}_{post}",
            }
        )
    return rows


def social_export(data):
    if "response" in data:
        return vk_wall(data)
    if data.get("type") not in ("public_channel", "public_supergroup"):
        raise ValueError("Expected a public Telegram export")
    rows = []
    for message in batch(data.get("messages")):
        if message.get("type") != "message":
            continue
        body = message.get("text")
        if isinstance(body, list):
            parts = (part.get("text") if isinstance(part, dict) else part for part in body)
            body = "".join(part for part in parts if isinstance(part, str))
        if text(body):
            rows.append({"body": body, "published": text(message.get("date"))})
    return rows


def discourse(data, url):
    listing = data.get("topic_list") if isinstance(data, dict) else None
    if not isinstance(listing, dict) or "topics" not in listing:
        raise ValueError("Invalid topic list")
    origin = urlsplit(url)
    rows = []
    for item in batch(listing.get("topics")):
        number = item.get("id")
        if type(number) is not int or number < 1 or item.get("archetype") != "regular":
            continue
        title = text(item.get("title"))
        if title:
            rows.append(
                {
                    "body": title,
                    "published": text(item.get("created_at")),
                    "original_url": f"https://{origin.netloc}/t/{number}",
                }
            )
    return rows


def reviews(page, url):
    doc = html.fromstring(page, parser=html.HTMLParser(encoding="utf-8", no_network=True))
    rows = []
    for script in doc.xpath('//script[@type="application/ld+json"]')[:32]:
        try:
            stack = [json.loads(script.text or "")]
        except (ValueError, RecursionError):
            continue
        while stack and len(rows) < 500:
            node = stack.pop()
            if isinstance(node, list):
                stack.extend(reversed(node))
            elif isinstance(node, dict):
                stack.extend(node.get(k) for k in ("@graph", "review", "mainEntity"))
                kinds = node.get("@type")
                if kinds != "Review" and not (isinstance(kinds, list) and "Review" in kinds):
                    continue
                body = text(node.get("reviewBody"))
                if body:
                    rows.append(
                        {"body": body, "published": text(node.get("datePublished")), "original_url": url}
                    )
    return rows
