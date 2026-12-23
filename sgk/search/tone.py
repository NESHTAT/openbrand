"""Local word forms and short negation contexts, with evidence from the text."""

import re

NEGATIVE = {
    "сбой": r"сбо(?:й|я|ю|ем|е|и|ев|ям|ями|ях)",
    "авария": r"авари(?:я|и|ю|ей|й|ям|ями|ях)",
    "жалоба": r"жалоб(?:а|ы|у|е|ой|ам|ами|ах)?",
    "отказ": r"отказ(?:а|ы|у|е|ом|ов|ам|ами|ах)?",
    "задержка": r"задерж(?:к(?:а|и|у|е|ой|ам|ами|ах)|ек)",
    "ошибка": r"ошиб(?:к(?:а|и|у|е|ой|ам|ами|ах)|ок)",
    "плохо": "плохо",
    "outage": "outage",
    "failure": "failure",
}
POSITIVE = r"спасибо|отлично|успех(?:а|ом|и|ов)?|благодар(?:ю|им|ность|ности)|excellent"
TERMS = re.compile(r"\b(?:" + "|".join(f"(?P<{k}>{v})" for k, v in NEGATIVE.items())
                   + rf"|(?P<positive>{POSITIVE}))\b")
BEFORE = re.compile(r"\b(?:без|нет|не|не было|не выявлено|не обнаружено|не поступало|удалось избежать) "
                    r"(?:(?:единой|единого|каких-либо|новых|серьезных|всяких|технических) )?$")
AFTER = re.compile(r" (?:нет|не было|не (?:поступало|поступали|поступило|выявлено|обнаружено|зафиксировано|было|произошло|наблюдалось))\b")


def tone(text):
    negative, positive, events = {}, {}, {}
    for match in TERMS.finditer(text):
        word = match.group()
        if BEFORE.search(text[max(0, match.start()-64):match.start()]) or AFTER.match(text, match.end()):
            continue
        if match.lastgroup == "positive":
            positive.setdefault(word, None)
        else:
            negative.setdefault(word, None)
            if match.lastgroup in ("сбой", "авария", "outage"):
                events.setdefault(match.lastgroup, None)
    if re.search(r"\bне работает\b", text):
        negative["не работает"] = None
    return list(negative), list(positive), list(events)
