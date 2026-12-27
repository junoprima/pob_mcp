//! Item and gem pictures from poe2db.tw: PoB has none. Only a unique's, a base type's or a gem's public name is
//! sent; each picture is fetched once, then kept in .data.
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::{Mutex, Semaphore};

const PAGES: &str = "https://poe2db.tw/us/";
const PICTURES: &str = "https://cdn.poe2db.tw/image/Art/2DItems/";
/// In lower case: the site writes these folders both ways.
const ICONS: [&str; 2] = ["https://cdn.poe2db.tw/image/art/2dart/skillicons/", "https://cdn.poe2db.tw/image/art/2dart/bufficons/"];
/// Pages that show every gem and everything that goes into a socket, with pictures. Their own pages often have none.
const LISTS: [&str; 3] = ["Support_Gems", "Skill_Gems", "Augment"];
const GEAR: [&str; 9] = ["Weapons/", "Armours/", "Offhand/", "Quivers/", "Rings/", "Amulets/", "Belts/", "Flasks/", "Charms/"];
/// A name without a picture is asked about again after this long.
const RETRY: Duration = Duration::from_secs(7 * 86400);
/// The lists are asked for again after this long when they could not be read.
const LIST_RETRY: Duration = Duration::from_secs(600);

pub struct Pictures {
    dir: PathBuf,
    /// Few at a time, to be a polite visitor.
    line: Semaphore,
    http: ureq::Agent,
    /// Page name to picture address, once read; and when it was tried.
    gems: Mutex<Option<(Instant, HashMap<String, String>)>>,
}

impl Pictures {
    pub fn new(dir: PathBuf) -> Self {
        let tls = ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build();
        let http = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(20)))
            .https_only(true)
            .max_redirects(0)
            .http_status_as_error(false)
            .user_agent("Mozilla/5.0 (compatible; personal-build-helper)")
            .tls_config(tls)
            .build()
            .new_agent();
        Pictures { dir, line: Semaphore::new(2), http, gems: Mutex::new(None) }
    }

    /// The picture of a gem or a rune: from the lists of all of them, else like an item's.
    pub async fn gem(&self, name: &str) -> Option<Vec<u8>> {
        let name = gem_name(name);
        let slug = slug(name)?;
        let file = self.dir.join(format!("gem-{slug}.webp"));
        if let Ok(picture) = fs::read(&file) {
            return Some(picture);
        }
        let Some(url) = self.gem_url(&slug).await else { return self.get(name).await };
        let _place = self.line.acquire().await.ok()?;
        let http = self.http.clone();
        match tokio::task::spawn_blocking(move || download(&http, &url)).await.ok()? {
            Ok(picture) => {
                let _ = fs::create_dir_all(&self.dir);
                let _ = fs::write(&file, &picture);
                Some(picture)
            }
            Err(e) => {
                eprintln!("picture of {name}: {e}");
                None
            }
        }
    }

    async fn gem_url(&self, slug: &str) -> Option<String> {
        // Held while the lists are read: the page asks for many gems at once, and one reading serves them all
        let mut gems = self.gems.lock().await;
        if gems.as_ref().is_none_or(|(at, list)| at.elapsed() > if list.is_empty() { LIST_RETRY } else { RETRY }) {
            let (file, http) = (self.dir.join("lists.json"), self.http.clone());
            let list = tokio::task::spawn_blocking(move || read_lists(&http, &file)).await.ok()?;
            *gems = Some((Instant::now(), list));
        }
        gems.as_ref()?.1.get(slug).cloned()
    }

    /// The picture as WebP; None when poe2db has none or cannot be reached.
    pub async fn get(&self, name: &str) -> Option<Vec<u8>> {
        let slug = slug(name)?;
        let (file, missing) = (self.dir.join(format!("{slug}.webp")), self.dir.join(format!("{slug}.missing")));
        if let Some(kept) = kept(&file, &missing) {
            return kept;
        }
        let _place = self.line.acquire().await.ok()?;
        // Another request for the same item may have finished while this one waited
        if let Some(kept) = kept(&file, &missing) {
            return kept;
        }
        let http = self.http.clone();
        let found = tokio::task::spawn_blocking(move || fetch(&http, &slug)).await.ok()?;
        let _ = fs::create_dir_all(&self.dir);
        match found {
            Ok(Some(picture)) => {
                let _ = fs::write(&file, &picture);
                Some(picture)
            }
            Ok(None) => {
                let _ = fs::write(&missing, "");
                None
            }
            Err(e) => {
                eprintln!("picture of {name}: {e}");
                None
            }
        }
    }
}

fn kept(file: &Path, missing: &Path) -> Option<Option<Vec<u8>>> {
    if let Ok(picture) = fs::read(file) {
        return Some(Some(picture));
    }
    let age = SystemTime::now().duration_since(fs::metadata(missing).ok()?.modified().ok()?).unwrap_or_default();
    (age < RETRY).then_some(None)
}

/// poe2db's page name: "Death's Harp" is Deaths_Harp. Also safe as a file name.
fn slug(name: &str) -> Option<String> {
    let s: String = name.trim().chars().filter(|c| !matches!(c, '\'' | '’')).map(|c| if c == ' ' { '_' } else { c }).collect();
    (!s.is_empty() && s.len() <= 80 && s.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | ','))).then_some(s)
}

fn fetch(http: &ureq::Agent, slug: &str) -> Result<Option<Vec<u8>>, String> {
    let path: String = slug.bytes().map(|b| if b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-') { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    let mut page = http.get(format!("{PAGES}{path}")).call().map_err(|e| e.to_string())?;
    match page.status().as_u16() {
        200 => {}
        301..=308 | 404 => return Ok(None),
        code => return Err(format!("poe2db answered {code}")),
    }
    let html = page.body_mut().with_config().limit(4 << 20).read_to_string().map_err(|e| e.to_string())?;
    let Some(url) = picture_url(&html) else { return Ok(None) };
    download(http, url).map(Some)
}

fn download(http: &ureq::Agent, url: &str) -> Result<Vec<u8>, String> {
    let mut picture = http.get(url).call().map_err(|e| e.to_string())?;
    if picture.status() != 200 {
        return Err(format!("the picture answered {}", picture.status()));
    }
    let bytes = picture.body_mut().with_config().limit(2 << 20).read_to_vec().map_err(|e| e.to_string())?;
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") { Ok(bytes) } else { Err("not a WebP picture".into()) }
}

/// The lists kept in `file`, or read anew when they are old. An old one is better than none.
fn read_lists(http: &ureq::Agent, file: &Path) -> HashMap<String, String> {
    let kept: HashMap<String, String> = fs::read(file).ok().and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default();
    let age = fs::metadata(file).and_then(|m| m.modified()).ok().and_then(|at| SystemTime::now().duration_since(at).ok());
    if !kept.is_empty() && age.is_some_and(|age| age < RETRY) {
        return kept;
    }
    let mut list = HashMap::new();
    for page in LISTS {
        let html = http.get(format!("{PAGES}{page}")).call().map_err(|e| e.to_string()).and_then(|mut r| if r.status() == 200 { r.body_mut().with_config().limit(16 << 20).read_to_string().map_err(|e| e.to_string()) } else { Err(format!("poe2db answered {}", r.status())) });
        match html {
            Ok(html) => {
                for (name, url) in gem_list(&html) {
                    list.entry(name).or_insert(url);
                }
            }
            Err(e) => {
                eprintln!("the gem list {page}: {e}");
                return if kept.is_empty() { list } else { kept };
            }
        }
    }
    if let Ok(text) = serde_json::to_vec(&list) {
        let _ = fs::create_dir_all(file.parent().unwrap_or(file));
        let _ = fs::write(file, text);
    }
    list
}

/// Every link that is a picture, by the page it goes to: the gem itself first, then its sharp icon, then any icon.
fn gem_list(html: &str) -> HashMap<String, String> {
    let mut best: HashMap<String, (u8, String)> = HashMap::new();
    for link in html.split("<a ").skip(1) {
        let Some((tag, inside)) = link.split_once('>') else { continue };
        let Some(image) = inside.trim_start().strip_prefix("<img ") else { continue };
        let (Some(to), Some(url)) = (attribute(tag, "href"), attribute(image, "src")) else { continue };
        let page = plain(to.trim_start_matches("/us/"));
        if slug(&page).as_deref() != Some(page.as_str()) {
            continue;
        }
        let rank = if is_picture(url) { 0 } else if !is_icon(url) { continue } else if url.contains("/4k/") { 1 } else { 2 };
        if best.get(&page).is_none_or(|(had, _)| rank < *had) {
            best.insert(page, (rank, url.to_string()));
        }
    }
    best.into_iter().map(|(page, (_, url))| (page, url)).collect()
}

/// A link's page as PoB would spell it: %C3%B3 and ó are o.
fn plain(link: &str) -> String {
    let (mut bytes, mut rest) = (Vec::new(), link.as_bytes());
    while let Some((&b, after)) = rest.split_first() {
        let code = after.get(..2).filter(|_| b == b'%').and_then(|hex| u8::from_str_radix(std::str::from_utf8(hex).ok()?, 16).ok());
        bytes.push(code.unwrap_or(b));
        rest = if code.is_some() { &after[2..] } else { after };
    }
    let fold = |c| match c {
        'á' | 'à' | 'â' | 'ä' | 'ã' => 'a',
        'é' | 'è' | 'ê' | 'ë' => 'e',
        'í' | 'ì' | 'î' | 'ï' => 'i',
        'ó' | 'ò' | 'ô' | 'ö' | 'õ' => 'o',
        'ú' | 'ù' | 'û' | 'ü' => 'u',
        c => c,
    };
    String::from_utf8_lossy(&bytes).chars().filter(|c| !matches!(c, '\'' | '’')).map(fold).collect()
}

/// The gem a skill named after a monster comes from.
fn gem_name(name: &str) -> &str {
    match name.split_once(':').map(|(kind, _)| kind) {
        Some("Spectre") => "Bind Spectre",
        Some("Companion") => "Tame Beast",
        _ => name,
    }
}

fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let tag = tag.split_once('>').map_or(tag, |(own, _)| own);
    tag.split_once(&format!("{name}=\""))?.1.split_once('"').map(|(value, _)| value)
}

/// The page's own picture, and only from poe2db's item folder. A base type's page may name another one: then
/// it is the single picture of gear on the page, if there is just one.
fn picture_url(html: &str) -> Option<&str> {
    let own = html.split_once("property=\"og:image\"").and_then(|(_, tag)| tag.split_once("content=\"")?.1.split_once('"')).map(|(url, _)| url);
    // A skill given by gear or an ascendancy has no gem, only an icon
    let icon = || html.split_once("class=\"gemSkill\" src=\"").and_then(|(_, rest)| rest.split_once('"')).map(|(url, _)| url);
    own.filter(|url| is_picture(url)).or_else(|| icon().filter(|url| is_icon(url))).or_else(|| {
        let mut gear = html.split('"').filter(|url| is_picture(url) && GEAR.iter().any(|folder| url[PICTURES.len()..].starts_with(folder)));
        let first = gear.next()?;
        gear.all(|url| url == first).then_some(first)
    })
}

fn is_icon(url: &str) -> bool {
    let low = url.to_ascii_lowercase();
    ICONS.iter().any(|folder| low.starts_with(folder)) && low.ends_with(".webp") && !low.contains("..")
}

fn is_picture(url: &str) -> bool {
    url.starts_with(PICTURES) && url.ends_with(".webp") && !url.contains("..")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_item_names_and_item_pictures_pass() {
        assert_eq!(slug("Death's Harp").as_deref(), Some("Deaths_Harp"));
        assert!(slug("../x").is_none() && slug("a/b").is_none() && slug("a?b").is_none() && slug(" ").is_none());
        let page = |u: &str| format!("<meta property=\"og:image\" content=\"{u}\" />");
        assert!(picture_url(&page("https://cdn.poe2db.tw/image/Art/2DItems/Rings/A.webp")).is_some());
        assert!(picture_url(&page("https://evil.example/Art/2DItems/A.webp")).is_none());
        assert!(picture_url(&page("https://cdn.poe2db.tw/image/Art/logo.webp")).is_none());
        assert!(picture_url("<html>").is_none());
        // A base type's page may show another og:image, and the pictures of what can be put on it
        let base = "https://cdn.poe2db.tw/image/Art/2DItems/Weapons/TwoHandWeapons/TwoHandSwords/Basetypes/2HGreatSword12.webp";
        let greatsword = format!("<meta property=\"og:image\" content=\"Art/2DArt/x.png\" /><img src=\"https://cdn.poe2db.tw/image/Art/2DItems/Currency/Envy.webp\"><img src=\"{base}\">");
        assert_eq!(picture_url(&greatsword), Some(base));
        assert!(picture_url(&format!("{greatsword}<img src=\"{}\">", base.replace("12", "13"))).is_none(), "two pictures: it cannot tell which");
        // A skill that comes from gear or an ascendancy is no gem: its page has only the skill's icon
        let icon = "https://cdn.poe2db.tw/image/art/2dart/skillicons/4k/orossacrifice.webp";
        assert_eq!(picture_url(&format!("<img loading=\"lazy\" class=\"gemSkill\" src=\"{icon}\"/>")), Some(icon));
        for icon in ["https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/4K/FrostFury.webp", "https://cdn.poe2db.tw/image/art/2dart/bufficons/4k/consecrated.webp"] {
            assert_eq!(picture_url(&format!("<img class=\"gemSkill\" src=\"{icon}\"/>")), Some(icon));
        }
        assert!(picture_url("<img class=\"gemSkill\" src=\"https://evil.example/a.webp\"/>").is_none());
    }

    #[test]
    fn a_gem_list_names_the_picture_of_every_gem() {
        let cdn = "https://cdn.poe2db.tw/image";
        let html = format!(
            "<a href=\"Hit_and_Run\" data-hover2=\"?s=x\"><img height=\"44\" src=\"{cdn}/image.webp\"></a>\
             <a class=\"gem_red\" href=\"/us/Hit_and_Run\"><img src=\"{cdn}/Art/2DArt/SkillIcons/Support/Mobile.webp\"/></a>\
             <a href=\"Hit_and_Run\"><img loading=\"lazy\" src=\"{cdn}/art/2dart/skillicons/support/4k/mobile.webp\"></a>\
             <a href=\"/us/Uhtreds_Omen\"><img src=\"{cdn}/Art/2DItems/Gems/New/Uhtred.webp\"></a><a href=\"Uhtreds_Omen\"><img src=\"{cdn}/art/2dart/skillicons/support/4k/u.webp\"></a>\
             <a href=\"/us/Snap\">Snap</a> <img src=\"{cdn}/art/2dart/skillicons/4k/other.webp\">\
             <a href=\"Evil\"><img src=\"https://evil.example/art/2dart/skillicons/4k/a.webp\"></a><a href=\"../x\"><img src=\"{cdn}/art/2dart/skillicons/4k/a.webp\"></a>"
        );
        let list = gem_list(&html);
        assert_eq!(list.get("Hit_and_Run").map(String::as_str), Some(format!("{cdn}/art/2dart/skillicons/support/4k/mobile.webp").as_str()), "the sharp icon");
        assert_eq!(list.get("Uhtreds_Omen").map(String::as_str), Some(format!("{cdn}/Art/2DItems/Gems/New/Uhtred.webp").as_str()), "the gem itself before an icon");
        assert_eq!(list.len(), 2, "{list:?}");
        // PoB writes names without their accents
        let accents = format!("<a href=\"/us/M%C3%B3rrigans_Insight\"><img src=\"{cdn}/Art/2DItems/Gems/M.webp\"></a><a href=\"Oisíns_Oath\"><img src=\"{cdn}/Art/2DItems/Gems/O.webp\"></a>");
        let mut names: Vec<_> = gem_list(&accents).into_keys().collect();
        names.sort();
        assert_eq!(names, ["Morrigans_Insight", "Oisins_Oath"]);
        let rune = format!("<a class=\"item_currency\" href=\"/us/Astrids_Creativity\"><img src=\"{cdn}/Art/2DItems/Currency/Runes/A.webp\"></a>");
        assert!(gem_list(&rune).contains_key("Astrids_Creativity"));
        assert_eq!((gem_name("Spectre: Vile Hag"), gem_name("Companion: {0}"), gem_name("Spark")), ("Bind Spectre", "Tame Beast", "Spark"));
    }
}
