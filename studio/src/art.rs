//! The passive tree's artwork, decoded from the player's own Path of Building copy (DDS texture arrays, zstd) to PNG.
use std::io::Read;
use std::path::Path;

/// `png`, kept in `cache` once made: unpacking a large texture takes a second. A newer PoB file is decoded again.
pub fn cached(file: &Path, layer: Option<usize>, mip: usize, cache: &Path) -> Result<Vec<u8>, String> {
    let stamp = std::fs::metadata(file).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
    let stem = file.file_name().unwrap_or_default().to_string_lossy();
    let kept = cache.join(format!("{stem}-{}-{mip}-{stamp}.png", layer.map_or("all".into(), |l| l.to_string())));
    if let Ok(png) = std::fs::read(&kept) {
        return Ok(png);
    }
    let made = png(file, layer, mip)?;
    let tmp = kept.with_extension(format!("{:?}.tmp", std::thread::current().id()).replace(['(', ')'], ""));
    if std::fs::create_dir_all(cache).and_then(|()| std::fs::write(&tmp, &made)).and_then(|()| std::fs::rename(&tmp, &kept)).is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    Ok(made)
}

/// Decodes one 4x4 block to RGBA.
type Decoder = fn(&[u8], &mut [u8], usize);

/// One PNG with every layer of the texture side by side in a near-square grid, or a single layer (0-based).
fn png(file: &Path, layer: Option<usize>, mip: usize) -> Result<Vec<u8>, String> {
    let raw = std::fs::File::open(file).map_err(|_| "no such artwork: run scripts/sync-pob.ps1")?;
    let mut dds = Vec::new();
    ruzstd::decoding::StreamingDecoder::new(raw).map_err(|e| e.to_string())?.read_to_end(&mut dds).map_err(|e| e.to_string())?;
    let u = |at: usize| dds.get(at..at + 4).map_or(0, |b| u32::from_le_bytes(b.try_into().unwrap()) as usize);
    let (h, w, mips, layers) = (u(12), u(16), u(28).max(1), u(140).max(1));
    let (block, decode): (usize, Decoder) = match (dds.get(84..88), u(128)) {
        (Some(b"DX10"), 71 | 72) => (8, bcdec_rs::bc1),
        (Some(b"DX10"), 98 | 99) => (16, bcdec_rs::bc7),
        _ => return Err("this texture format is not supported".into()),
    };
    if mip >= mips || layer.is_some_and(|l| l >= layers) {
        return Err("no such layer".into());
    }
    let dims = |m: usize| ((w >> m).max(1), (h >> m).max(1));
    let bytes = |m: usize| dims(m).0.div_ceil(4) * dims(m).1.div_ceil(4) * block;
    let stride: usize = (0..mips).map(bytes).sum();
    let skip: usize = (0..mip).map(bytes).sum();
    let (w, h) = dims(mip);
    let list: Vec<usize> = layer.map_or_else(|| (0..layers).collect(), |l| vec![l]);
    let cols = (1..).find(|c| c * c >= list.len()).unwrap_or(1);
    let (width, height) = (cols * w, list.len().div_ceil(cols) * h);
    let mut out = vec![0u8; width * height * 4];
    for (i, l) in list.into_iter().enumerate() {
        let data = dds.get(148 + l * stride + skip..).and_then(|d| d.get(..bytes(mip))).ok_or("the texture is cut short")?;
        let (ox, oy) = (i % cols * w, i / cols * h);
        for (b, src) in data.chunks_exact(block).enumerate() {
            let (x, y) = (b % w.div_ceil(4) * 4, b / w.div_ceil(4) * 4);
            let mut texels = [0u8; 64];
            decode(src, &mut texels, 16);
            for row in 0..4.min(h - y) {
                let n = 4.min(w - x) * 4;
                let at = ((oy + y + row) * width + ox + x) * 4;
                out[at..at + n].copy_from_slice(&texels[row * 16..row * 16 + n]);
            }
        }
    }
    let mut png = Vec::new();
    let mut enc = png::Encoder::new(&mut png, width as u32, height as u32);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.set_compression(png::Compression::Fast);
    enc.write_header().and_then(|mut w| w.write_image_data(&out)).map_err(|e| e.to_string())?;
    Ok(png)
}
