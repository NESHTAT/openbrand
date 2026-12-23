//! One bounded document on stdin; no network, filesystem or URL resolution.
mod article;
use roxmltree::{Document, Node, ParsingOptions};
use serde_json::{Value, json};
use std::io::{self, Read};

const LIMIT: u64 = 500_000;
const ITEMS: usize = 500;
const ATOM: &str = "http://www.w3.org/2005/Atom";
const CONTENT: &str = "http://purl.org/rss/1.0/modules/content/";
const LANG: (&str, &str) = ("http://www.w3.org/XML/1998/namespace", "lang");

fn child<'a>(node: Node<'a, '_>, name: &str) -> Option<Node<'a, 'a>> {
    node.children()
        .find(|n| n.has_tag_name(name) && n.tag_name().namespace() == node.tag_name().namespace())
}

fn text(node: Node<'_, '_>, name: &str) -> String {
    child(node, name).map(value).unwrap_or_default()
}

fn value(node: Node<'_, '_>) -> String {
    node.children()
        .filter(|n| n.is_text())
        .filter_map(|n| n.text())
        .collect::<String>()
        .trim()
        .to_owned()
}

fn part(node: Node<'_, '_>, default: &str) -> Value {
    if node.has_attribute("src") {
        return Value::Null;
    }
    let kind = node.attribute("type").unwrap_or(default);
    let mime = match kind {
        "html" => "text/html",
        "text" => "text/plain",
        "xhtml" => "application/xhtml+xml",
        other => other,
    };
    let body = if mime == "application/xhtml+xml" {
        node.children()
            .filter(|n| n.is_element())
            .map(|n| &n.document().input_text()[n.range()])
            .collect()
    } else {
        value(node)
    };
    json!({"type":mime,"value":body})
}

fn entry(node: Node<'_, '_>, atom: bool) -> Value {
    let title = child(node, "title").map(|n| part(n, "text"));
    let (link, summary, content, published, updated) = if atom {
        let link = node
            .children()
            .filter(|n| n.has_tag_name((ATOM, "link")))
            .filter(|n| n.attribute("rel").unwrap_or("alternate") == "alternate")
            .find_map(|n| n.attribute("href"))
            .unwrap_or("")
            .trim()
            .to_owned();
        let content: Vec<_> = node
            .children()
            .filter(|n| n.has_tag_name((ATOM, "content")))
            .map(|n| part(n, "text"))
            .collect();
        (
            link,
            child(node, "summary").map(|n| part(n, "text")),
            content,
            text(node, "published"),
            text(node, "updated"),
        )
    } else {
        let mut link = text(node, "link");
        if link.is_empty()
            && let Some(guid) = child(node, "guid")
            && guid.attribute("isPermaLink") != Some("false")
        {
            link = value(guid);
        }
        let content = node
            .children()
            .filter(|n| n.has_tag_name((CONTENT, "encoded")))
            .map(|n| part(n, "html"))
            .collect();
        let updated = node
            .children()
            .find(|n| n.has_tag_name(("http://purl.org/dc/elements/1.1/", "date")))
            .map(value);
        (
            link,
            child(node, "description").map(|n| part(n, "html")),
            content,
            text(node, "pubDate"),
            updated.unwrap_or_default(),
        )
    };
    json!({"title_detail":title,"summary_detail":summary,"content":content,"link":link,
           "published":published,"updated":updated,"language":node.attribute(LANG)})
}

fn xml(input: &str) -> Option<Value> {
    let options = ParsingOptions {
        nodes_limit: 60_000,
        allow_dtd: false,
        ..Default::default()
    };
    let doc = Document::parse_with_options(input, options).ok()?;
    let root = doc.root_element();
    let atom = root.has_tag_name((ATOM, "feed"));
    let (parent, name, language) = if atom {
        (root, "entry", root.attribute(LANG).unwrap_or("").to_owned())
    } else if root.has_tag_name("rss") && root.tag_name().namespace().is_none() {
        let channel = child(root, "channel")?;
        (channel, "item", text(channel, "language"))
    } else {
        return None;
    };
    let items: Vec<_> = parent
        .children()
        .filter(|n| {
            n.has_tag_name(name) && n.tag_name().namespace() == parent.tag_name().namespace()
        })
        .take(ITEMS)
        .map(|n| entry(n, atom))
        .collect();
    Some(json!({"language":language,"items":items}))
}

fn json_feed(input: &str) -> Option<Value> {
    let feed: Value = serde_json::from_str(input).ok()?;
    if !matches!(
        feed["version"].as_str()?,
        "https://jsonfeed.org/version/1" | "https://jsonfeed.org/version/1.1"
    ) {
        return None;
    }
    let mut items = Vec::new();
    for item in feed["items"]
        .as_array()?
        .iter()
        .take(ITEMS)
        .filter(|v| v.is_object())
    {
        let mut row = json!({});
        for key in [
            "title",
            "content_text",
            "content_html",
            "summary",
            "url",
            "external_url",
            "date_published",
            "language",
        ] {
            if let Some(s) = item[key].as_str() {
                row[key] = Value::String(s.trim().to_owned());
            }
        }
        items.push(row);
    }
    Some(json!({"version":feed["version"],"language":feed["language"].as_str(),"items":items}))
}

fn parse(kind: &str, input: &str) -> Option<Value> {
    if input.len() > LIMIT as usize {
        return None;
    }
    let input = input.trim_start_matches('\u{feff}');
    match kind {
        "html" => article::extract(input),
        "rss" => xml(input),
        "jsonfeed" => json_feed(input),
        _ => None,
    }
}

fn main() {
    let mut input = String::new();
    if io::stdin()
        .take(LIMIT + 1)
        .read_to_string(&mut input)
        .is_ok()
        && let Some(feed) = parse(&std::env::args().nth(1).unwrap_or_default(), &input)
    {
        println!("{feed}");
    } else {
        eprintln!("Invalid or unsupported feed");
        std::process::exit(2);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rss_preserves_inline_text_and_ignores_foreign_elements() {
        let feed = xml(
            r#"<rss xmlns:media="urn:media" xmlns:c="http://purl.org/rss/1.0/modules/content/">
            <channel><language>ru</language><media:item/><item>
            <media:title>ignore</media:title><title>Север &amp; Юг</title>
            <guid>https://news.example/1</guid><c:encoded><![CDATA[<p>Анонс</p>]]></c:encoded>
            </item></channel></rss>"#,
        )
        .unwrap();
        assert_eq!(feed["items"].as_array().unwrap().len(), 1);
        let item = &feed["items"][0];
        assert_eq!(item["title_detail"]["value"], "Север & Юг");
        assert_eq!(item["link"], "https://news.example/1");
        assert_eq!(item["content"][0]["value"], "<p>Анонс</p>");
    }

    #[test]
    fn atom_uses_alternate_link_and_skips_remote_content() {
        let feed = xml(r#"<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="ru"><entry xml:lang="en">
            <link rel="self" href="https://news.example/feed"/><link href="https://news.example/post"/>
            <content src="https://other.example/">ignore</content>
            <summary type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml">Hi <b>there</b></div></summary>
            </entry></feed>"#).unwrap();
        let item = &feed["items"][0];
        assert_eq!(item["language"], "en");
        assert_eq!(item["link"], "https://news.example/post");
        assert!(item["content"][0].is_null());
        assert!(
            item["summary_detail"]["value"]
                .as_str()
                .unwrap()
                .contains("<b>there</b>")
        );
    }

    #[test]
    fn rejects_invalid_and_oversized_inputs() {
        for input in [
            "<rss>",
            "<html/>",
            "<!DOCTYPE rss [<!ENTITY x 'test'>]><rss><channel>&x;</channel></rss>",
        ] {
            assert!(parse("rss", input).is_none());
        }
        assert!(
            parse(
                "rss",
                &format!("<rss><channel/>{}</rss>", " ".repeat(LIMIT as usize))
            )
            .is_none()
        );
        assert!(parse("jsonfeed", r#"{"version":"future","items":[]}"#).is_none());
    }

    #[test]
    fn caps_both_formats_and_drops_unused_json_fields() {
        let rss = format!("<rss><channel>{}</channel></rss>", "<item/>".repeat(501));
        assert_eq!(xml(&rss).unwrap()["items"].as_array().unwrap().len(), 500);
        let data = json!({"version":"https://jsonfeed.org/version/1.1",
            "items":vec![json!({"title":"  Тема ","attachments":[1]});501]});
        let feed = json_feed(&data.to_string()).unwrap();
        assert_eq!(feed["items"].as_array().unwrap().len(), 500);
        assert_eq!(feed["items"][0], json!({"title":"Тема"}));
    }
}
