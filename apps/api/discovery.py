import re

from urllib.parse import urljoin, urlsplit



from lxml import html



def candidates(page,origin):
    root=html.fromstring(page,parser=html.HTMLParser(encoding="utf-8",no_network=True))
    for node in root.xpath('//a[@href]|//link[@href]'):
        try:
            raw=urljoin(origin,node.get("href"))
            p=urlsplit(raw)
        except ValueError:
            continue
        if p.scheme!="https" or not p.hostname or p.netloc!=p.hostname or len(raw)>1024:continue
        path=p.path.rstrip("/")
        if re.search(r"/(?:share|sharer|login|joinchat|add|intent)(?:/|$)",path,re.IGNORECASE):continue
        mime = node.get("type", "").partition(";")[0].strip().lower()
        if p.hostname == urlsplit(origin).hostname and (
            mime == "application/feed+json" or path.lower().endswith("/feed.json")
        ):
            yield p._replace(fragment="").geturl(), "JSON Feed · требуется проверка ленты"
            continue
        if p.hostname==urlsplit(origin).hostname and (mime in ("application/rss+xml","application/atom+xml") or re.search(r"/(?:rss|feed|atom)(?:/|$|\.xml$)|\.(?:rss|atom)$",path,re.IGNORECASE)):
            method="RSS · требуется проверка ленты"
            yield p._replace(fragment="").geturl(),method
            continue
        elif p.hostname in ("t.me","max.ru","vk.com","dzen.ru","ok.ru","rutube.ru","www.youtube.com","2gis.ru","yandex.ru") and re.fullmatch(r"/(?:[A-Za-z0-9_.-]+|(?:group|channel|c|user)/[\w-]+|[\w-]+/firm/\d+|maps/org/[\w-]+/\d+)",path):
            method="API / публичная страница / поставщик · доступ не проверен"
        else:continue
        yield p.scheme+"://"+p.hostname+path,method
