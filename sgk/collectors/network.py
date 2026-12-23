"""HTTPS RSS only. Pin validated address; authenticate original hostname with TLS."""

import hashlib
import http.client
import ipaddress
import json
import os
import socket
import ssl
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser

from lxml import html

INTERVAL = 360  # minutes


class UpstreamError(Exception):
    def __init__(self, reason, wait=INTERVAL * 60, limited=False):
        super().__init__(reason)
        self.wait, self.limited = wait, limited


def retry_delay(value):
    try:
        seconds = int(value)
    except (TypeError, ValueError):
        try:
            seconds = int((parsedate_to_datetime(value) - datetime.now(timezone.utc)).total_seconds()) + 1
        except (TypeError, ValueError, OverflowError):
            seconds = 0
    return max(INTERVAL * 60, seconds)


def validated(url):
    p = urlsplit(url)
    hosts = {x.strip().lower() for x in os.getenv("RSS_HOSTS", "").split(",") if x.strip()}
    if not (
        p.scheme == "https"
        and p.hostname in hosts
        and p.port in (443, None)
        and not p.username
        and not p.password
        and not p.fragment
    ):
        raise ValueError("Адрес не разрешён")
    return p


def fetch_feed(url, limit, accept="application/rss+xml,application/atom+xml,application/xml"):
    p = validated(url)
    return fetch_public(p, limit, accept)


def fetch_public(p, limit, accept="application/rss+xml,application/atom+xml,application/xml"):
    if p.scheme != "https" or not p.hostname or p.port not in (443, None) or "@" in p.netloc or p.fragment:
        raise ValueError("Нужен адрес HTTPS без порта и параметров входа")
    answers = socket.getaddrinfo(p.hostname, 443, type=socket.SOCK_STREAM)
    if not answers or any(
        not ipaddress.ip_address(a[4][0]).is_global or ipaddress.ip_address(a[4][0]).is_multicast
        for a in answers
    ):
        raise ValueError("Непубличный адрес")
    family, kind, proto, _, addr = answers[0]
    with socket.socket(family, kind, proto) as sock:
        sock.settimeout(5)
        sock.connect(addr)
        with ssl.create_default_context().wrap_socket(sock, server_hostname=p.hostname) as tls:
            conn = http.client.HTTPSConnection(p.hostname, timeout=5)
            conn.sock = tls
            try:
                conn.request(
                    "GET",
                    (p.path or "/") + ("?" + p.query if p.query else ""),
                    headers={"Accept": accept, "User-Agent": "OpenBrand/0.1"},
                )
                resp = conn.getresponse()
                if resp.status != 200:
                    raise ValueError("HTTP " + str(resp.status))
                data = resp.read(limit + 1)
                if len(data) > limit:
                    raise ValueError("Feed too large")
                return data
            finally:
                conn.close()


def fetch_html(url, limit):
    p = validated(url)
    robots = RobotFileParser()
    robots.parse(
        fetch_feed("https://" + p.hostname + "/robots.txt", 128000, "text/plain")
        .decode("utf-8", "replace")
        .splitlines()
    )
    if not robots.can_fetch("OpenBrand", url) or (robots.crawl_delay("OpenBrand") or 0) > 0:
        raise ValueError("robots policy")
    return fetch_feed(url, limit, "text/html")


def fetch_article(url, limit):
    doc = html.fromstring(fetch_html(url, limit), parser=html.HTMLParser(no_network=True))
    for node in doc.xpath("//script|//style|//nav|//aside|//footer|//form"):
        node.drop_tree()
    main = doc.xpath("//article|//main")
    if not main:
        raise ValueError("No article")
    return json.dumps(
        [
            {
                "external_id": hashlib.sha256(url.encode()).hexdigest(),
                "original_url": url,
                "body": " ".join(main[0].text_content().split())[:12000],
            }
        ]
    ).encode()
