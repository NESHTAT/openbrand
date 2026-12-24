"""Extract independent publications from one approved page, without following links."""

from urllib.parse import urljoin, urlsplit

from lxml import html

from openbrand_core.collectors.native_feed import decode

SKIP = {
    "script", "style", "nav", "aside", "footer", "form", "template", "noscript",
    "iframe", "svg", "button", "dialog",
}
BLOCKS = ("h1", "h2", "h3", "h4", "h5", "h6", "p", "div", "br", "li", "tr", "td",
          "blockquote", "section", "header", "time")


def _extract(page):
    encoding = "utf-8"
    try:
        page.decode(encoding)
    except UnicodeDecodeError:
        encoding = None  # Let libxml read the page's legacy charset declaration.
    doc = html.document_fromstring(page, parser=html.HTMLParser(encoding=encoding, no_network=True))
    for node in reversed(list(doc.iter())):
        if not isinstance(node.tag, str):
            continue
        if node.tag in SKIP or "hidden" in node.attrib or node.get("aria-hidden", "").lower() == "true":
            if node is doc:
                return
            node.drop_tree()
    roots = doc.xpath("//article[not(ancestor::article)]")[:500] or doc.xpath("//main")[:1]
    for root in roots:
        for nested in reversed(root.xpath(".//article")):
            nested.drop_tree()
        links = root.xpath(
            ".//a[@href and (ancestor::h1 or ancestor::h2 or ancestor::h3 or ancestor::h4 or "
            "ancestor::h5 or ancestor::h6 or contains(concat(' ',normalize-space(@rel),' '),' bookmark '))]"
        )
        for node in root.iter(*BLOCKS):
            node.text = " " + (node.text or "")
            node.tail = " " + (node.tail or "")
        body = " ".join(root.text_content().split())[:12000]
        if body:
            yield {"body": body, "href": links[0].get("href") if links else None}


def _permalink(url, href):
    if not href or len(href) > 2048 or "\\" in href or not href.isprintable():
        return url
    try:
        target = urlsplit(urljoin(url, href.strip()))
        if (target.scheme == "https" and target.netloc.lower() == urlsplit(url).netloc.lower()
                and "@" not in target.netloc and not target.query):
            link = target._replace(fragment="").geturl()
            if len(link) <= 2048:
                return link
    except ValueError:
        pass
    return url


def articles(page, url):
    parsed = decode("html", page)
    items = parsed["items"] if parsed is not None else _extract(page)
    rows = [{"body": item["body"], "original_url": _permalink(url, item.get("href"))} for item in items]
    if not rows:
        raise ValueError("No article")
    return rows
