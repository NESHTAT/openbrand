"""Shared, bounded report content and local document renderers for OpenBrand."""

import re
from datetime import date, timedelta
from io import BytesIO
from pathlib import Path
from threading import Lock
from xml.sax.saxutils import escape

from docx import Document
from docx.oxml import OxmlElement
from docx.shared import Pt, RGBColor
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Alignment, Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

MIME = {
    "pdf": "application/pdf",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
BRAND = "OpenBrand × НЕШТАТ"
INK = "20262E"
ACCENT = "14655D"
_PDF_LOCK = Lock()
_INVALID = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")
_TONES = {"negative": "Негативная", "positive": "Позитивная", "neutral": "Нейтральная", "mixed": "Смешанная"}


def content(project, period, data):
    title = project["config"]["subject"]
    subtitle = f"Проект {project['id']}  ·  Стратегия {project['version']}  ·  "
    sections = {}
    metrics = [("Упоминания", data["mentions"]), ("Негативные", data["negative"])]
    sections["Показатели"] = [("Показатель", "Значение"), *metrics]
    if period == "all":
        subtitle += "Все сохранённые версии, включая импорт"
        note = "Даты соответствуют времени сбора (UTC)."
        sections["Показатели"].extend(
            [("С маркерами событий", data["events"]), ("За последние 24 часа", data["fresh"])]
        )
        points = data["points"][-30:]
        if points:
            sections["Динамика"] = [
                ("Дата UTC", "Всего", "Негативные", "Позитивные"),
                *((p["label"], p["value"], p["negative"], p["positive"]) for p in points),
            ]
            if len(data["points"]) > 30:
                note += " Динамика приведена за последние 30 дат с упоминаниями."
        for key, label in (("categories", "Темы"), ("cities", "Регионы")):
            values = data["facets"].get(key, [])[:10]
            if values:
                sections[label] = [("Название", "Упоминания"), *((v["label"], v["value"]) for v in values)]
        if data["examples"]:
            sections["Последние публикации"] = [
                ("Дата UTC", "Тональность", "Отрывок"),
                *((e["day"], _TONES.get(e["tone"], "Не указана"), e["excerpt"]) for e in data["examples"]),
            ]
    else:
        start = date.fromisoformat(data["start"][:10])
        last = date.fromisoformat(data["end"][:10]) - timedelta(days=1)
        subtitle += (f"Сутки: {start}" if period == "day" else f"Неделя: {start} — {last}") + " UTC"
        note = data["text"]
        sections["Показатели"].extend(
            [("Плановые сборы", data["runs"]), ("Сборы с сигналами", data["signal_runs"])]
        )
        if brief := data.get("brief"):
            sections["Записка руководителю"] = [
                ("Раздел", "Решения и наблюдения"),
                ("Приоритет", brief["headline"]),
                *((f"Действие {i}", action) for i, action in enumerate(brief["actions"], 1)),
            ]
            if brief["sources"]:
                sections["Негатив по источникам"] = [
                    ("Хост ленты", "Негативные", "Изменение"),
                    *((s["host"] or "—", s["negative"], s["change"] if s["change"] is not None else "—")
                      for s in brief["sources"]),
                ]
        if (review := data.get("audit")) and review["actions"]:
            priorities = {"urgent":"Срочно","attention":"Внимание","review":"Проверка"}
            sections["Аудит проекта"] = [
                ("Приоритет", "Действия на " + review["as_of"][:16].replace("T"," ") + " UTC"),
                *((priorities[f["priority"]],f["action"]) for f in review["actions"]),
            ]
        findings = data.get("discoveries", {})
        if findings.get("stories"):
            labels = {"new_in_window": "Не найден ранее", "seen_before": "Встречался", "unknown": "Нет оценки"}
            sections["Сюжеты по общим словам"] = [
                ("Общие слова", "Тексты", "Прошлый период"),
                *((", ".join(s["terms"][:5]), s["mentions"], labels[s["novelty"]]) for s in findings["stories"]),
            ]
        if findings.get("candidates"):
            sections["Сравнения для проверки"] = [
                ("Название в тексте", "Тексты", "Хосты"),
                *((c["name"], c["mentions"], c["hosts"]) for c in findings["candidates"]),
            ]
        radar = findings.get("radar", {})
        if any(radar.values()):
            labels = {"new_in_window":"Не найдено","seen_before":"Есть","unknown":"Нет оценки"}
            sections["Информационное поле"] = [
                ("Тип","Упоминание","Хосты","Прошлый период"),
                *((title,item["name"],item["hosts"],labels[item["novelty"]])
                  for key,title in (("organizations","Организация"),("speakers","Имя при роли"),("themes","Тема"))
                  for item in radar.get(key,[])),
            ]
        if data["events"]:
            sections["События"] = [
                ("Маркер", "Всего", "Негативные"),
                *((e["label"], e["total"], e["negative"]) for e in data["events"]),
            ]
        if data["recent_signals"]:
            names = {"volume_spike": "Всплеск упоминаний", "negative_shift": "Рост доли негатива"}
            sections["Сигналы для проверки"] = [
                ("Сбор", "Сигналы"),
                *((s["run"], ", ".join(names.get(k, k) for k in s["kinds"])) for s in data["recent_signals"]),
            ]
    return title, subtitle, note, sections


def clean(value):
    return _INVALID.sub(" ", str(value))


def excel(out, title, subtitle, note, sections):
    book = Workbook()
    book.remove(book.active)
    for name, table in sections.items():
        sheet = book.create_sheet(name)
        sheet.sheet_view.showGridLines = False
        widths = (22, 22, 82) if name == "Последние публикации" else (42, 54, 22, 22)
        for col in range(len(table[0])):
            sheet.column_dimensions[chr(65 + col)].width = widths[col]
        for index, value in enumerate((BRAND, title, subtitle, note), 1):
            sheet.merge_cells(start_row=index, start_column=1, end_row=index, end_column=len(table[0]))
            cell = sheet.cell(index, 1, clean(value))
            cell.data_type = "s"
            cell.font = Font(
                name="Calibri",
                size=15 if index == 2 else 11,
                bold=index <= 2,
                color=ACCENT if index == 1 else INK,
            )
            cell.alignment = Alignment(wrap_text=True, vertical="center")
            sheet.row_dimensions[index].height = (23, 62, 32, 74)[index - 1]
        for i, row in enumerate(table, 6):
            for j, value in enumerate(row, 1):
                cell = sheet.cell(i, j)
                if isinstance(value, str):
                    cell.value = clean(value)
                    cell.data_type = "s"
                else:
                    cell.value = value
                cell.fill = PatternFill("solid", fgColor=INK if i == 6 else ("EDF3F2" if i % 2 else "FFFFFF"))
                cell.font = Font(name="Calibri", size=11, color="FFFFFF" if i == 6 else INK, bold=i == 6)
                cell.alignment = Alignment(wrap_text=True, vertical="center")
            sheet.row_dimensions[i].height = (
                22
                if i == 6
                else max(24, 18 * max((len(str(v)) // (widths[j] - 6) + 1) for j, v in enumerate(row)))
            )
        sheet.freeze_panes = "A7"
        sheet.auto_filter.ref = f"A6:{sheet.cell(sheet.max_row, sheet.max_column).coordinate}"
        if name == "Динамика":
            chart = BarChart()
            chart.type = "col"
            chart.title = "Упоминания по датам сбора"
            chart.legend.position = "b"
            chart.width = 24
            chart.height = 10
            chart.add_data(
                Reference(sheet, min_col=2, max_col=4, min_row=6, max_row=sheet.max_row),
                titles_from_data=True,
            )
            chart.set_categories(Reference(sheet, min_col=1, min_row=7, max_row=sheet.max_row))
            for series, color in zip(chart.series, (INK, "AE4942", ACCENT), strict=True):
                series.graphicalProperties.solidFill = color
            sheet.add_chart(chart, f"A{sheet.max_row + 2}")
    book.save(out)


def word(out, title, subtitle, note, sections):
    doc = Document()
    doc.core_properties.author = BRAND
    doc.styles["Normal"].font.size = Pt(10)
    doc.styles["Title"].font.color.rgb = RGBColor.from_string(INK)
    doc.styles["Heading 1"].font.color.rgb = RGBColor.from_string(ACCENT)
    doc.sections[0].header.paragraphs[0].text = BRAND
    doc.add_heading(clean(title), 0)
    doc.add_paragraph(subtitle, style="Subtitle")
    doc.add_paragraph(clean(note))
    for name, table in sections.items():
        doc.add_heading(name, 1)
        grid = doc.add_table(rows=0, cols=len(table[0]))
        grid.style = "Light Shading Accent 1"
        for row in table:
            for cell, value in zip(grid.add_row().cells, row, strict=True):
                cell.text = clean(value)
        grid.rows[0]._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
    doc.save(out)


def pdf(out, title, subtitle, note, sections):
    font = "OpenBrandSans"
    if font not in pdfmetrics.getRegisteredFontNames():
        path = Path(__file__).resolve().parents[2] / "assets/fonts/DejaVuSans.ttf"
        pdfmetrics.registerFont(TTFont(font, str(path)))
    doc = SimpleDocTemplate(
        out,
        pagesize=A4,
        leftMargin=42,
        rightMargin=42,
        topMargin=62,
        bottomMargin=48,
        title=clean(title),
        author=BRAND,
    )

    def frame(canvas, document):
        canvas.setFont(font, 9)
        canvas.setFillColor(colors.HexColor("#" + ACCENT))
        canvas.drawString(42, 805, BRAND)
        canvas.drawRightString(A4[0] - 42, 25, f"Страница {document.page}")

    def text(value, size=9, color=INK):
        style = ParagraphStyle(
            "body", fontName=font, fontSize=size, leading=size * 1.4, textColor=colors.HexColor("#" + color)
        )
        return Paragraph(escape(clean(value)), style)

    flow = [text(title, 19), Spacer(1, 6), text(subtitle, 9, ACCENT), Spacer(1, 12), text(note, 10)]
    for name, table in sections.items():
        heading = text(name, 13, ACCENT)
        heading.keepWithNext = True
        flow.extend([Spacer(1, 16), heading, Spacer(1, 6)])
        weights = (
            (0.17, 0.23, 0.60)
            if name == "Последние публикации"
            else {2: (0.55, 0.45), 3: (0.48, 0.20, 0.32), 4: (0.24, 0.18, 0.29, 0.29)}[len(table[0])]
        )
        cells = [[text(v, 9, INK if i else "FFFFFF") for v in row] for i, row in enumerate(table)]
        grid = Table(cells, colWidths=[(doc.width - 12) * w for w in weights], repeatRows=1)
        grid.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#" + INK)),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.HexColor("#EDF3F2"), colors.white]),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        flow.append(grid)
    doc.build(flow, onFirstPage=frame, onLaterPages=frame)


def render(project, period, data, fmt):
    out = BytesIO()
    args = content(project, period, data)
    if fmt == "pdf":
        with _PDF_LOCK:
            pdf(out, *args)
    elif fmt == "xlsx":
        excel(out, *args)
    else:
        word(out, *args)
    return out.getvalue()
