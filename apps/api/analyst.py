"""Local questions select fixed, read-only analyses; publication text is data."""

import re
from datetime import timedelta
from typing import Literal

from fastapi import HTTPException
from pydantic import Field

from openbrand_core.search.strategy import Strict, norm
from openbrand_core.storage.database import rows, sql

from .connection_map import connections
from .discoveries import discoveries
from .expansion import expansion
from .incidents import response_stats, workload
from .issues import issues
from .optimization import plan
from .outcomes import outcome
from .project_audit import project_audit
from .quality import quality
from .query_performance import performance
from .recommendations import recommendations
from .relevance import learning
from .reputation import reputation
from .risks import risks


class Question(Strict):
    question: str = Field(default="", max_length=500)
    intent: Literal[
        "auto",
        "summary",
        "brief",
        "mentions",
        "risks",
        "reputation",
        "issues",
        "recommendations",
        "quality",
        "relevance",
        "expansion",
        "query_performance",
        "optimization",
        "optimization_outcome",
        "audit",
        "discoveries",
        "radar",
        "connections",
        "incidents",
        "response_time",
    ] = "auto"
    days: Literal[1, 7, 30] | None = None
    phrase: str = Field(default="", max_length=180)
    sentiment: Literal["negative", "neutral", "positive", "mixed"] | None = None


def interpret(request):
    quoted = re.search(r'«([^»]+)»|"([^"]+)"', request.question)
    text = norm(
        request.question
        if not quoted
        else request.question[: quoted.start()] + request.question[quoted.end() :]
    )
    phrase = request.phrase.strip()
    if quoted and not phrase:
        phrase = (quoted.group(1) or quoted.group(2)).strip()
    if (
        not phrase
        and request.intent == "auto"
        and re.search(r"\b(покажи|найди|отзыв|упоминани|публикаци)", text)
    ):
        topic = re.search(
            r"\b(?:про|о|об)\s+(.+?)(?:\s+за\s+(?:неделю|месяц|сутки|\d+ дней)|\s+вчера)?[?.!]*$",
            request.question.strip(),
            re.IGNORECASE,
        )
        if topic:
            phrase = topic.group(1).strip()
    days = request.days or (
        30
        if re.search(r"\b(месяц|30 д)", text)
        else 1
        if re.search(r"\b(вчера|сутки|1 день|24 час)", text)
        else 7
    )
    intent = request.intent
    if intent == "auto":
        if phrase or request.sentiment:
            intent = "mentions"
        elif re.search(r"\b(карт\w* связ|граф связ|совместн\w* упоминани|кого упоминают вместе)", text):
            intent = "connections"
        elif re.search(r"\b(аудит|что проверить в первую очередь|приоритеты проекта)", text):
            intent = "audit"
        elif re.search(
            r"\b(после оптимизаци|результат\w* оптимизаци|эффект\w* оптимизаци|помогла ли оптимизаци)", text
        ):
            intent = "optimization_outcome"
        elif re.search(r"\bоптимиз\w* (?:стратеги|мониторинг|поиск|запрос)", text):
            intent = "optimization"
        elif re.search(
            r"\b(эффективност\w* (?:стратегии|(?:поисковых )?запросов)|запрос\w* (?:работают|приносят|создают|заменить|эффективн)|шумн\w* запрос)",
            text,
        ):
            intent = "query_performance"
        elif re.search(
            r"\b(расширить поиск|поисков\w* (?:запрос|фраз)|вариант\w* написания|какие запросы добавить)",
            text,
        ):
            intent = "expansion"
        elif re.search(r"\b(исключени|что исключить|снизить шум|убрать шум|по разметке)", text):
            intent = "relevance"
        elif re.search(r"\b(качеств\w* (?:сбора|мониторинга)|пробел|нерелевант|пропущенн\w* источник)", text):
            intent = "quality"
        elif re.search(
            r"\b(врем\w* (?:первой )?реакци|скорост\w* реакци|как быстро (?:команда )?(?:реагир|отвеча)|sla\b)",
            text,
        ):
            intent = "response_time"
        elif re.search(r"\b(инцидент|просроч|срок\w* реакци)", text):
            intent = "incidents"
        elif re.search(r"\b(записк|дайджест|сводк\w* (за|для))", text):
            intent = "brief"
        elif re.search(
            r"\b(информационн\w* пол|спикер|персон\w* упомин|участник\w* рынка|нов\w* (?:организаци|темы|компани|участник)|кого упоминают)",
            text,
        ):
            intent = "radar"
        elif re.search(r"\b(конкурент|инфоповод|информационн\w* повод|сюжет|с кем сравни)", text):
            intent = "discoveries"
        elif re.search(r"\b(риск|угроз|кризис|всплеск|аномали|тревог|рост негатив|вырос негатив)", text):
            intent = "risks"
        elif re.search(r"\b(репутаци|индекс)", text):
            intent = "reputation"
        elif re.search(r"\b(рекоменд|совет|улучш|настро|что делать)", text):
            intent = "recommendations"
        elif re.search(r"\b(покажи|найди)", text) and re.search(
            r"\b(жалоб|негатив|позитив|отзыв|публикаци|упоминани|сообщени)", text
        ):
            intent = "mentions"
        elif re.search(r"\b(жалоб|жалу|повторя|проблем|недоволь)", text):
            intent = "issues"
        elif re.search(r"\b(публикаци|отзыв|упоминани|сообщени)", text):
            intent = "mentions"
        else:
            intent = "summary" if not text or re.search(r"\b(сводк|тональност|статистик)", text) else "help"
    return intent, days, phrase, text


def tone_samples(db, project):
    """Keep the original excerpts and URLs local, including for corporate answers."""
    return rows(
        db,
        """select distinct on (item->>'sentiment',item->>'source'='file:import')
                  item->>'sentiment' as tone,item->>'source'='file:import' as imported,
                  fingerprint,created,left(item->>'body',240) as excerpt,item->>'link' as link
           from ob_mentions where project=:pid and version=:v
           order by item->>'sentiment',item->>'source'='file:import',created desc,fingerprint desc""",
        pid=project["id"], v=project["version"],
    )


def summary(db, project):
    counts = rows(
        db,
        """select item->>'source'='file:import' as imported,item->>'sentiment' as tone,count(*) as n
           from ob_mentions where project=:pid and version=:v group by 1,2""",
        pid=project["id"],
        v=project["version"],
    )
    labels = {"positive": "позитив", "negative": "негатив", "neutral": "нейтральные", "mixed": "смешанные"}
    stats, lines = {}, []
    for imported, key, title in ((False, "network", "Сетевые публикации"), (True, "imports", "Импорт")):
        group = {r["tone"]: r["n"] for r in counts if r["imported"] == imported}
        stats[key] = group
        if group:
            detail = ", ".join(f"{label}: {group.get(tone, 0)}" for tone, label in labels.items())
            lines.append(f"{title} — {sum(group.values())} ({detail}).")
    return {"answer": " ".join(lines) or "В текущей версии проекта пока нет публикаций.",
            "metrics": stats, "examples": tone_samples(db, project)}


def mentions(db, project, days, phrase, sentiment, yesterday):
    end = sql(db, "select date_trunc('day',now(),'UTC')" if yesterday else "select now()").scalar_one()
    start = end - timedelta(days=days)
    archive = rows(
        db,
        """select fingerprint,created,item->>'body' as body,item->>'link' as link,
                  item->>'sentiment' as sentiment,item->>'source' as source
             from ob_mentions where project=:pid and version=:v and created>=:start and created<:end
             order by created desc,fingerprint desc limit 1001""",
        pid=project["id"],
        v=project["version"],
        start=start,
        end=end,
    )
    pattern = re.compile(re.escape(phrase), re.IGNORECASE)
    examples, network, imports = [], 0, 0
    for post in archive[:1000]:
        if sentiment and post["sentiment"] != sentiment:
            continue
        match = pattern.search(post["body"])
        if not match:
            continue
        imported = post["source"] == "file:import"
        imports += int(imported)
        network += int(not imported)
        if len(examples) < 5:
            left = max(0, match.start() - 70)
            examples.append(
                {
                    **{k: post[k] for k in ("fingerprint", "created", "sentiment", "source")},
                    "link": post["link"] if post["link"] != "file:import" else None,
                    "excerpt": post["body"][left : match.end() + 120],
                }
            )
    partial = len(archive) > 1000
    period = "За вчера (UTC)" if yesterday else f"За последние {days} сут."
    answer = f"{period} по времени сбора найдено: {network} из сети, {imports} из импорта."
    if partial:
        answer += " Проверены только 1000 последних записей."
    return {
        "answer": answer,
        "start": start,
        "end": end,
        "partial": partial,
        "phrase": phrase,
        "sentiment": sentiment,
        "metrics": {"network": network, "imports": imports},
        "examples": examples,
    }


def analyze(db, project, request):
    intent, days, phrase, text = interpret(request)
    head = {"version": project["version"], "intent": intent, "method": "local"}
    if intent == "connections":
        data = connections(db, project, days)
        if data["status"] == "archive_changed":
            return dict(head, answer="Архив изменился. Повторите запрос.", evidence=data)
        names = {n["id"]: n["label"] for n in data["nodes"]}
        pairs = [e for e in data["edges"] if e["relation"] == "co_mention"]
        lines = [f"Повторяющихся пар на карте: {len(pairs)}."]
        for edge in pairs[:3]:
            lines.append(
                f"«{names[edge['source']]}» и «{names[edge['target']]}»: текстов — {edge['mentions']}."
            )
        if data["status"] == "partial":
            lines.append("Выборка или карта неполная.")
        lines.append("Совместное упоминание не подтверждает деловую связь.")
        return dict(head, answer=" ".join(lines), evidence=data)
    if intent == "audit":
        data = project_audit(db, project, days)
        lines = [f"Задач для проверки: {len(data['findings'])}."]
        lines.extend(f["action"] for f in data["findings"][:3])
        if data["risk_status"] != "evaluated":
            lines.append("Оценка текущих рисков неполная.")
        if data["limits"]:
            lines.append("Выборка ограничена.")
        return dict(head, answer=" ".join(lines), evidence=data)
    if intent == "optimization_outcome":
        if project["access"] != "owner":
            raise HTTPException(403, "Оценка доступна владельцу проекта")
        data = outcome(db, project, days)
        messages = {
            "not_optimized": "Текущая версия не создана через подтверждение плана оптимизации.",
            "awaiting_start": "После оптимизации ещё не было планового сбора.",
            "collecting": "Период наблюдения после возобновления сбора ещё не завершён.",
            "incomplete_coverage": "Не хватает сопоставимых плановых сборов или данных архива.",
            "insufficient_reviews": "В каждом периоде нужно оценить минимум пять публикаций и не менее половины текстов.",
        }
        if change := data["change"]:
            answer = (
                f"За {days} сут. до и после: публикаций {data['before']['total']} и {data['after']['total']}. "
                f"Изменение доли полезных среди оценённых: {change['relevant_pp']:+g} п. п. "
            )
            if change["direction"] == "uncertain":
                answer += "Неоценённые публикации могут изменить вывод. "
            answer += "Сравнение не устанавливает причину изменений."
        else:
            answer = messages[data["status"]]
        return dict(head, answer=answer, evidence=data)
    if intent == "optimization":
        if project["access"] != "owner":
            raise HTTPException(403, "План доступен владельцу проекта")
        data = plan(db, project, "all")
        messages = {
            "no_data": "Нет сетевых публикаций текущей версии для проверки.",
            "archive_limit": "В архиве больше 500 публикаций текущей версии. План не сформирован.",
            "no_changes": "Нет подходящих изменений. Проверьте разметку и статистику запросов.",
        }
        if data["status"] == "ready":
            answer = (
                f"Предлагаю добавить исключений: {len(data['add_exclusions'])}, "
                f"удалить запросов: {len(data['remove_queries'])}. "
                f"На архиве из {data['examined']} текстов фильтр отсеял бы "
                f"{data['impact']['filtered_irrelevant']} с оценкой «не по теме». "
                "Будущая выдача может отличаться. План не применён."
            )
        else:
            answer = messages[data["status"]]
        return dict(head, answer=answer, evidence=data)
    if intent == "query_performance":
        data = performance(db, project, days)
        lines = [f"Плановых сборов в выборке: {data['runs']}."]
        if not data["search_slots"]:
            lines.append(
                "Нет поисковых источников. Совпадения в текстах не показывают результативность поиска."
            )
        else:
            for action, title in (
                ("keep", "Сохранить"),
                ("refine", "Уточнить"),
                ("review_query", "Проверить запросы без новых публикаций"),
            ):
                names = [x["query"] for x in data["items"] if x["action"] == action]
                if names:
                    lines.append(title + ": " + "; ".join(names[:3]) + ".")
            if len(lines) == 1:
                lines.append("Нет однозначных рекомендаций. Проверьте полноту сборов и разметку примеров.")
        if data["truncated"] or data["retention_limited"]:
            lines.append("Выборка ограничена.")
        return dict(head, answer=" ".join(lines), evidence=data)
    if intent == "expansion":
        data = expansion(db, project)
        lines = [f"Проверено сетевых публикаций текущей версии: {data['examined']}."]
        if data["aliases"]:
            lines.append("Варианты названия: " + ", ".join(x["term"] for x in data["aliases"][:3]) + ".")
        if data["queries"]:
            lines.append("Поисковые фразы: " + "; ".join(x["query"] for x in data["queries"][:3]) + ".")
        if not data["aliases"] and not data["queries"]:
            lines.append("Недостаточно повторяющихся примеров для расширения поиска.")
        else:
            lines.append("Проверьте примеры перед добавлением в стратегию.")
        return dict(head, answer=" ".join(lines), evidence=data)
    if intent == "relevance":
        data = learning(db, project)
        if data["status"] == "review_limit":
            answer = "Размечено больше 500 публикаций. Для безопасного подбора исключений выборка неполная."
        elif data["status"] == "insufficient_labels":
            answer = "Отметьте хотя бы две сетевые публикации по теме и две не по теме."
        elif data["suggestions"]:
            terms = ", ".join(s["term"] for s in data["suggestions"][:5])
            answer = (
                f"Кандидаты в исключения по разметке: {terms}. Проверьте примеры перед изменением стратегии."
            )
            if data["pending_truncated"]:
                answer += " Проверены только 500 последних неразмеченных публикаций."
        else:
            answer = "В размеченных публикациях нет подходящих повторяющихся слов для исключения."
        return dict(head, answer=answer, evidence=data)
    if intent == "quality":
        data = quality(db, project, days)
        review = data["review"]
        lines = [f"За последние {days} сут. проверено плановых сборов: {data['runs']}."]
        if data["runs"]:
            affected = sum(bool(s["gaps"]) for s in data["sources"])
            lines.append(
                f"Источников с неподтверждённой полнотой сбора: {affected} из {len(data['sources'])}."
            )
            lines.append(f"Удлинённых интервалов между сборами: {len(data['interval_gaps'])}.")
            if data["long_silence"]:
                lines.append("С последнего сбора прошло больше полутора плановых интервалов.")
        else:
            lines.append("Для оценки полноты сбора недостаточно данных.")
        if data["unconfigured_candidates"]:
            lines.append(f"Не подключены источники из профиля: {len(data['unconfigured_candidates'])}.")
        if review["without_context"]:
            lines.append(
                f"Без совпадения по контексту: {review['without_context']} из {review['examined']}. "
                f"Осталось проверить вручную: {review['pending']}."
            )
        if data["runs_truncated"] or review["truncated"] or data["retention_limited"]:
            lines.append("Выборка ограничена.")
        return dict(head, answer=" ".join(lines), evidence=data)
    if intent == "response_time":
        data = response_stats(db, project, days)
        stats = data["overall"]
        lines = [
            (
                f"За последние {days} сут. создано инцидентов: {stats['total']}. "
                f"В срок: {stats['on_time']}, с опозданием: {stats['late']}, "
                f"просрочено без ответа: {stats['overdue']}, ещё есть время: {stats['pending']}."
            )
        ]
        if stats["median_seconds"] is not None:
            lines.append(f"Медиана первой реакции: {stats['median_seconds']:g} сек.")
        if stats["on_time_share"] is not None:
            lines.append(
                f"Доля своевременных реакций без ожидающих в пределах срока: {stats['on_time_share']:.1%}."
            )
        if data["retention_limited"]:
            lines.append("Период длиннее срока хранения, часть закрытых карточек могла быть удалена.")
        return dict(head, answer=" ".join(lines), evidence=data)
    if intent == "incidents":
        data = workload(db, project["id"])
        answer = (
            f"Открытых инцидентов по всем версиям проекта: {data['active']}. "
            f"Ждут реакции: {data['awaiting_response']}, из них просрочено: {data['overdue']}. "
            f"В работе: {data['working']}. Требуют назначения: {data['needs_assignment']}."
        )
        return dict(head, answer=answer, evidence=data)
    if intent == "radar":
        data = discoveries(db, project, days)
        if data["status"] == "archive_changed":
            return dict(head, answer="Архив изменился во время анализа. Повторите запрос.", evidence=data)
        lines = []
        labels = {
            "new_in_window": "нет в прошлом периоде",
            "seen_before": "упоминалось ранее",
            "unknown": "нет оценки",
        }
        for kind, title in (
            ("organizations", "Организации"),
            ("speakers", "Имена рядом с должностью или ролью"),
            ("themes", "Темы"),
        ):
            items = data["radar"][kind]
            if items:
                entries = [f"«{i['name']}» ({labels[i['novelty']]})" for i in items[:3]]
                lines.append(title + ": " + "; ".join(entries) + ".")
        if not lines:
            lines.append("Повторяющихся упоминаний на разных сайтах недостаточно.")
        if data["status"] != "evaluated":
            lines.append("Данные неполные, новизна не установлена.")
        lines.append("Названия и роли из публикаций требуют проверки.")
        return dict(head, answer=" ".join(lines), evidence=data)
    if intent == "discoveries":
        data = discoveries(db, project, days)
        lines = []
        if data["status"] == "archive_changed":
            return dict(head, answer="Архив изменился во время анализа. Повторите запрос.", evidence=data)
        if data["status"] == "partial":
            lines.append("Выборка неполная. Установить новизну нельзя.")
        if data["candidates"]:
            names = ", ".join(item["name"] for item in data["candidates"][:3])
            lines.append(f"В публикациях объект сравнивают с: {names}. Конкуренция не подтверждена.")
        if data["stories"]:
            story = data["stories"][0]
            label = (
                "Новый относительно прошлого периода сюжет"
                if story["novelty"] == "new_in_window"
                else "Сюжет"
            )
            lines.append(f"{label}: {', '.join(story['terms'][:5])}. Упоминаний: {story['mentions']}.")
        if not data["stories"] and not data["candidates"]:
            lines.append("В просмотренных публикациях недостаточно совпадений для предложений.")
        return dict(head, answer=" ".join(lines), evidence=data)
    if intent == "brief":
        if request.days == 30 or re.search(r"\b(месяц|30 д)", text):
            return dict(head, answer="Записки доступны за завершённые сутки или неделю.", evidence=None)
        period = "week" if request.days == 7 or (request.days is None and "недел" in text) else "day"
        data = sql(
            db,
            """select summary from ob_digests where project=:pid and version=:v and period=:period
               and period_end=date_trunc(:period,now(),'UTC')
               and period_end>now()-make_interval(days=>:days)""",
            pid=project["id"],
            v=project["version"],
            period=period,
            days=project["config"]["retention"],
        ).scalar()
        if not data:
            return dict(
                head, answer="За последний закрытый период сводка ещё не сформирована.", evidence=None
            )
        answer = data["text"]
        if brief := data.get("brief"):
            answer = " ".join([brief["headline"], answer, *brief["actions"]])
        return dict(head, period=period, answer=answer, evidence=data)
    if intent == "summary":
        return {**head, **summary(db, project)}
    if intent == "mentions":
        tone = request.sentiment
        if not tone and request.intent == "auto":
            for prefix, value in (
                ("негатив|жалоб|отрицательн", "negative"),
                ("позитив|положительн", "positive"),
                ("нейтральн", "neutral"),
                ("смешанн", "mixed"),
            ):
                if re.search(rf"\b({prefix})", text):
                    tone = value
                    break
        yesterday = days == 1 and "вчера" in text
        result = mentions(db, project, days, phrase, tone, yesterday)
        if phrase:
            result["answer"] = f"Поиск по фразе «{phrase}». " + result["answer"]
        return {**head, **result}
    if intent == "risks":
        data = risks(db, project)
        lines = []
        if data.get("trend", {}).get("detected"):
            trend = data["trend"]
            lines.append(
                f"За три сбора доля негатива выросла на {trend['increase_pp']:g} п. п. "
                "относительно предыдущих трёх."
            )
        for key, label in (
            ("accelerating_story", "Ускорился рост негативного сюжета."),
            ("negative_shift", "В последнем сборе выросла доля негатива."),
            ("volume_spike", "Выросло число упоминаний."),
        ):
            if key in data["reasons"]:
                lines.append(label)
        if data["status"] != "evaluated":
            lines.append("Для полной оценки недостаточно сопоставимых свежих сборов.")
        elif not lines:
            lines.append("В последнем сборе пороги предупреждений не достигнуты.")
        return dict(head, answer=" ".join(lines + data["actions"]), evidence=data)
    if intent == "recommendations":
        data = recommendations(db, project)
        lines = list(dict.fromkeys(item["message"] for item in data["items"]))
        return dict(
            head,
            answer=" ".join(lines) or "По последним сборам нет обоснованных рекомендаций.",
            evidence=data,
        )
    period = f"За {days} полн. сут. UTC"
    if intent == "reputation":
        data = reputation(db, project, days)
        delta = data["change_points"]
        if delta is None:
            answer = f"{period} не хватает данных для сравнения индекса с предыдущим периодом."
        else:
            answer = (
                f"{period} индекс: {data['current']['index']:g}, ранее {data['previous']['index']:g}. "
                f"Изменение: {delta:+g} пункта."
            )
            if data["sources"]:
                lead = data["sources"][0]
                answer += (
                    f" Наибольший вклад по модулю: {lead['source']} ({lead['change_points']:+g}). "
                    "Это разложение показателя, а не причина изменения."
                )
        return dict(head, answer=answer, evidence=data)
    if intent == "issues":
        data = issues(db, project, days)
        if data["items"]:
            lead = data["items"][0]
            answer = (
                f"{period} в негативных публикациях встречается «{lead['label']}»: "
                f"{lead['current']['negative']} текстов. Причину нужно проверить по примерам."
            )
        elif data["status"] == "evaluated":
            answer = f"{period} темы с повышенной долей негатива не выявлены в доступной выборке."
        else:
            answer = f"{period} надёжно оценить темы жалоб не удалось."
        return dict(head, answer=answer, evidence=data)
    return dict(
        head,
        answer="Спросите о рисках, репутации, жалобах или настройках. "
        "Пример поиска: покажи негативные отзывы про «доставку».",
    )
