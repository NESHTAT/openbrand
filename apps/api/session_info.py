"""Coarse display hints only; never use client-supplied hints to grant access."""

_BROWSERS = (
    (("edg/", "edga/", "edgios/"), "Edge"),
    (("opr/", "opios/"), "Opera"),
    (("samsungbrowser/",), "Samsung Internet"),
    (("yabrowser/",), "Яндекс Браузер"),
    (("firefox/", "fxios/"), "Firefox"),
    (("chrome/", "crios/"), "Chrome"),
    (("safari/",), "Safari"),
)
_SYSTEMS = (
    (("iphone", "ipad", "ipod"), "iOS"),
    (("android",), "Android"),
    (("windows nt",), "Windows"),
    (("cros ",), "ChromeOS"),
    (("macintosh",), "macOS"),
    (("linux",), "Linux"),
)


def session_info(user_agent):
    agent = user_agent[:512].lower()

    def match(groups):
        return next((name for markers, name in groups if any(m in agent for m in markers)), None)

    return {"browser": match(_BROWSERS), "platform": match(_SYSTEMS)}
