//! Item pictures from poe2db.tw: PoB has none. Only a unique's or a base type's public name is sent; each
//! picture is fetched once, then kept in .data.
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use tokio::sync::Semaphore;

const PAGES: &str = "https://poe2db.tw/us/";
const PICTURES: &str = "https://cdn.poe2db.tw/image/Art/2DItems/";
const ICONS: &str = "https://cdn.poe2db.tw/image/art/2dart/skillicons/";
const GEAR: [&str; 9] = ["Weapons/", "Armours/", "Offhand/", "Quivers/", "Rings/", "Amulets/", "Belts/", "Flasks/", "Charms/"];
/// A name without a picture is asked about again after this long.
const RETRY: Duration = Duration::from_secs(7 * 86400);

pub struct Pictures {
    dir: PathBuf,
    /// Few at a time, to be a polite visitor.
    line: Semaphore,
    http: ureq::Agent,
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
        Pictures { dir, line: Semaphore::new(2), http }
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
    let mut picture = http.get(url).call().map_err(|e| e.to_string())?;
    if picture.status() != 200 {
        return Err(format!("the picture answered {}", picture.status()));
    }
    let bytes = picture.body_mut().with_config().limit(2 << 20).read_to_vec().map_err(|e| e.to_string())?;
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") { Ok(Some(bytes)) } else { Err("not a WebP picture".into()) }
}

/// The page's own picture, and only from poe2db's item folder. A base type's page may name another one: then
/// it is the single picture of gear on the page, if there is just one.
fn picture_url(html: &str) -> Option<&str> {
    let own = html.split_once("property=\"og:image\"").and_then(|(_, tag)| tag.split_once("content=\"")?.1.split_once('"')).map(|(url, _)| url);
    // A skill given by gear or an ascendancy has no gem, only an icon
    let icon = || html.split_once("class=\"gemSkill\" src=\"").and_then(|(_, rest)| rest.split_once('"')).map(|(url, _)| url);
    own.filter(|url| is_picture(url)).or_else(|| icon().filter(|url| url.starts_with(ICONS) && url.ends_with(".webp") && !url.contains(".."))).or_else(|| {
        let mut gear = html.split('"').filter(|url| is_picture(url) && GEAR.iter().any(|folder| url[PICTURES.len()..].starts_with(folder)));
        let first = gear.next()?;
        gear.all(|url| url == first).then_some(first)
    })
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
        assert!(picture_url("<img class=\"gemSkill\" src=\"https://evil.example/a.webp\"/>").is_none());
    }
}
