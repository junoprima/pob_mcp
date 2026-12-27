//! The page is written in Thai. For English, each piece of Thai text in its source is replaced by the one `web/en.txt` gives.
use axum::http::{HeaderMap, header};
use std::collections::HashMap;
use std::sync::LazyLock;

const PAGE: &str = include_str!("../web/index.html");
const SCRIPT: &str = include_str!("../web/app.js");

static ENGLISH: LazyLock<(String, String)> = LazyLock::new(|| {
    // One text a line: Thai, a tab, English
    let words: HashMap<_, _> = include_str!("../web/en.txt").lines().filter_map(|l| l.split_once('\t')).collect();
    (english(PAGE, &words).replacen("<html lang=\"th\">", "<html lang=\"en\">", 1), english(SCRIPT, &words))
});

/// Cut where a text can begin or end in HTML and JavaScript; code between texts holds no Thai and stays as it is.
fn english(source: &str, words: &HashMap<&str, &str>) -> String {
    let cut = |c: char| "\"`{}$<>\n\r\\".contains(c);
    source.split_inclusive(cut).map(|piece| {
        let text = piece.trim_end_matches(cut);
        words.get(text).map_or_else(|| piece.to_owned(), |en| format!("{en}{}", &piece[text.len()..]))
    }).collect()
}

fn in_english(headers: &HeaderMap) -> bool {
    headers.get_all(header::COOKIE).iter().filter_map(|c| c.to_str().ok()).flat_map(|c| c.split(';')).any(|c| c.trim() == "studio_lang=en")
}

pub fn page(headers: &HeaderMap) -> &'static str {
    if in_english(headers) { &ENGLISH.0 } else { PAGE }
}

pub fn script(headers: &HeaderMap) -> &'static str {
    if in_english(headers) { &ENGLISH.1 } else { SCRIPT }
}
