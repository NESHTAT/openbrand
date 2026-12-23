use ego_tree::iter::Edge;
use scraper::{ElementRef, Html};
use serde_json::{Value, json};

fn skip(el: ElementRef<'_>) -> bool {
    matches!(
        el.value().name(),
        "script"
            | "style"
            | "nav"
            | "aside"
            | "footer"
            | "form"
            | "template"
            | "noscript"
            | "iframe"
            | "svg"
            | "button"
            | "dialog"
    ) || el.attr("hidden").is_some()
        || el
            .attr("aria-hidden")
            .is_some_and(|s| s.eq_ignore_ascii_case("true"))
}

fn read(root: ElementRef<'_>) -> Option<Value> {
    let mut body = String::new();
    let mut href = None;
    let mut heading = false;
    let mut ignored = None;
    for edge in root.traverse() {
        let (node, open) = match edge {
            Edge::Open(n) => (n, true),
            Edge::Close(n) => (n, false),
        };
        if let Some(id) = ignored {
            if !open && id == node.id() {
                ignored = None;
            }
            continue;
        }
        let Some(el) = ElementRef::wrap(node) else {
            if open && let Some(text) = node.value().as_text() {
                body.push_str(text);
            }
            continue;
        };
        let tag = el.value().name();
        if open && (skip(el) || (tag == "article" && el != root)) {
            ignored = Some(node.id());
            continue;
        }
        if matches!(tag, "h1" | "h2" | "h3" | "h4" | "h5" | "h6") {
            heading = open;
            body.push(' ');
        } else if matches!(
            tag,
            "p" | "div" | "br" | "li" | "tr" | "td" | "blockquote" | "section" | "header" | "time"
        ) {
            body.push(' ');
        } else if open
            && tag == "a"
            && href.is_none()
            && (heading
                || el
                    .attr("rel")
                    .is_some_and(|s| s.split_ascii_whitespace().any(|r| r == "bookmark")))
        {
            href = el.attr("href");
        }
    }
    let text = body.split_whitespace().collect::<Vec<_>>().join(" ");
    (!text.is_empty())
        .then(|| json!({"body":text.chars().take(12000).collect::<String>(), "href":href}))
}

pub fn extract(input: &str) -> Option<Value> {
    let doc = Html::parse_document(input);
    let mut articles = Vec::new();
    let mut main = None;
    let mut ignored = None;
    for edge in doc.tree.root().traverse() {
        match edge {
            Edge::Close(node) if ignored == Some(node.id()) => ignored = None,
            Edge::Open(node) if ignored.is_none() => {
                let Some(el) = ElementRef::wrap(node) else {
                    continue;
                };
                if skip(el) {
                    ignored = Some(node.id());
                } else if el.value().name() == "article" {
                    ignored = Some(node.id());
                    articles.push(el);
                    if articles.len() == super::ITEMS {
                        break;
                    }
                } else if el.value().name() == "main" && main.is_none() {
                    main = Some(el);
                }
            }
            _ => {}
        }
    }
    if articles.is_empty() {
        articles.extend(main);
    }
    let items: Vec<_> = articles.into_iter().filter_map(read).collect();
    Some(json!({"items":items}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skips_hidden_and_nested_articles_without_losing_sibling_text() {
        let page = r#"<main><nav><article>hidden</article></nav><article>
        <h2><a href="/news">Век<b>тор</b></a></h2><p>До<span hidden>шум</span>ставка</p>
        <article>комментарий</article></article><article>Север</article></main>"#;
        assert_eq!(
            extract(page).unwrap()["items"],
            json!([
                {"body":"Вектор Доставка","href":"/news"},{"body":"Север","href":null}
            ])
        );
    }

    #[test]
    fn bounds_article_count_and_unicode_length() {
        let html = format!("<main>{}</main>", "я".repeat(12001));
        assert_eq!(
            extract(&html).unwrap()["items"][0]["body"],
            "я".repeat(12000)
        );
        let page = "<article>one</article>".repeat(501);
        assert_eq!(
            extract(&page).unwrap()["items"].as_array().unwrap().len(),
            500
        );
    }
}
