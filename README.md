# PoE2 Studio

**ภาษาไทย** | [English](README.en.md)

หน้าเว็บสำหรับจัดบิลด์ Path of Exile 2 บนเครื่องของคุณเอง ใช้ engine ของ Path of Building (PoB) คำนวณจริง คุณคลิกปรับเอง หรือสั่ง Claude / Codex ในแชทก็ได้ ผลขึ้นบนหน้าเดียวกันทันที

![ผัง passive พร้อมแผนที่ระบบหาให้](docs/studio.jpg)

- **Passive:** คลิกอัปหรือถอดโหนด หรือให้ระบบหาโหนดที่คุ้มที่สุด
- **เจม:** เปลี่ยนสกิล ลอง support แล้วดูผลก่อนใส่
- **ของ:** เซ็ตของ 1/2/3, อาวุธชุด I/II, ค้นหา Unique, สร้างหรือแต่งไอเทมเอง เลือก mod ของ Unique ที่สุ่มมาได้ (เช่น Morior Invictus) และบอกว่า Bonded บรรทัดไหนทำงานจริง
- **AI:** ต่อ Claude Code, Codex หรือโปรแกรมอื่นที่รองรับ MCP
- **หลายบิลด์พร้อมกัน:** เปิดได้ 4 แท็บ แต่ละแชททำงานในแท็บของตัวเอง (แท็บละราว 0.5 ถึง 1 GB ปิดแล้วคืนแรมทันที)
- **รางวัลเควสต์ถาวร:** เตือนเมื่อบิลด์ไม่ได้นับ Life, Spirit และ Resistance จากเควสต์ และติ๊กเพิ่มได้ตามที่ทำแล้วในเกม
- **เทียบหลายบิลด์:** ปุ่ม **เทียบบิลด์** วางได้ถึง 8 บิลด์ข้างบิลด์ที่เปิดอยู่ ทั้งบิลด์ที่เซฟไว้ แท็บอื่น และโค้ด PoB ของคนอื่น โดยคิดด้วย Config เดียวกัน

## ติดตั้ง (Windows 64 บิต)

1. ติดตั้ง [Path of Building Community (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/latest) ถ้ายังไม่มี
2. ดาวน์โหลด `PoE2-Studio-…-windows-x64.zip` จาก [Releases](https://github.com/junoprima/pob_mcp/releases/latest) แล้วแตก zip ทั้งไฟล์ไว้ในโฟลเดอร์ที่จะเก็บถาวร
3. ดับเบิลคลิก **`Install.cmd`** ตัวติดตั้งจะหา PoB, คัดลอกข้อมูลเกม (ประมาณ 460 MB), ตั้งค่า Claude Code / Codex, สร้างไอคอน แล้วเปิดหน้าเว็บให้

ครั้งต่อไปเปิดจากไอคอน **PoE2 Studio** หน้าต่างสีดำคือตัวโปรแกรม ปิดเมื่อเลิกใช้

- ถ้า Windows เตือน "Windows protected your PC" เพราะไฟล์ยังไม่ได้เซ็นดิจิทัล และคุณดาวน์โหลดจากหน้า Releases ข้างบน ให้กด **More info → Run anyway**
- ไม่ต้องลง Rust หรือ Git ส่วน [Node.js](https://nodejs.org) 20 ขึ้นไปจำเป็นเฉพาะตัววิเคราะห์ `pob`, `poe2db` และหน้ารายงาน ลงทีหลังได้ แล้วเปิด `Install.cmd` อีกครั้ง
- ย้ายโฟลเดอร์แล้วให้เปิด `Install.cmd` อีกครั้ง อัปเดตโดยแตก zip ใหม่ทับที่เดิม บิลด์ที่เซฟไว้ไม่หาย

## ติดตั้งจากซอร์ส (นักพัฒนา)

ต้องมีก่อน:

| โปรแกรม | ใช้ทำอะไร |
|---|---|
| [Git](https://git-scm.com/downloads) | ดาวน์โหลดโปรเจกต์ |
| [Path of Building Community (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases) | engine และข้อมูลเกม |
| [Node.js](https://nodejs.org) 20 ขึ้นไป | คำสั่ง `npm` และ MCP |
| [Rust](https://rustup.rs) | คอมไพล์ studio |
| [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) เลือก "Desktop development with C++" | Rust บน Windows ต้องใช้ |

เปิด PowerShell แล้วทำตามลำดับ:

**1. ดาวน์โหลดโปรเจกต์**

```powershell
git clone https://github.com/junoprima/pob_mcp.git
cd pob_mcp
npm ci --ignore-scripts
```

**2. บอกว่า PoB อยู่ที่ไหน** ข้ามได้ ปกติโปรแกรมหาเจอเอง ถ้าไม่เจอหรือมีหลายที่ ให้ใส่โฟลเดอร์ที่มีไฟล์ `Launch.lua`

```powershell
$env:POB_SOURCE = 'C:\ที่อยู่\Path of Building Community (PoE2)'
setx POB_SOURCE $env:POB_SOURCE
```

**3. เปิด studio**

```powershell
npm run studio
```

ครั้งแรกจะคัดลอกไฟล์ PoB ประมาณ 460 MB มาไว้ใน `pob2/` และคอมไพล์ จึงนานกว่าปกติ เมื่อขึ้นบรรทัด `Studio: http://127.0.0.1:7788` ให้เปิด **http://127.0.0.1:7788** ในเบราว์เซอร์

ครั้งต่อไปทำแค่ข้อ 3 ปิดโปรแกรมด้วย `Ctrl+C`

## วิธีใช้

### 1. เปิดบิลด์

กด **เปิดบิลด์** แล้ววางโค้ดจาก PoB (Import/Export Build → Generate → Copy) หรือเลือกอาชีพเพื่อเริ่มจากบิลด์เปล่า

มีแค่ลิงก์ poe.ninja: เปิดลิงก์ในเบราว์เซอร์ กด Copy ที่โค้ด Path of Building แล้วนำโค้ดมาวาง (เว็บนั้นไม่อนุญาตให้โปรแกรมอื่นดึงบิลด์จากลิงก์) ถ้าบิลด์ไหนช่องขวดและ Charm ว่าง กด **ดึงมาใส่** ในแท็บ **ของ** เพื่อใช้ของจากบิลด์ที่เซฟไว้

<img src="docs/open.jpg" width="560" alt="หน้าต่างเปิดบิลด์">

### 2. ปรับ passive

- คลิกโหนดเพื่ออัปหรือถอด ลากเพื่อเลื่อนผัง หมุนล้อเมาส์เพื่อซูม
- กด `/` ค้นหาโหนด, `F` ดูทั้งบิลด์, `Ctrl+Z` ย้อนกลับ
- บนจอสัมผัส แตะโหนดเพื่ออ่านก่อน แล้วกดปุ่ม **อัป** หรือ **ถอด** ในกล่องข้อมูล
- ใช้คีย์บอร์ดล้วนได้: ค้นหาแล้วกด `Enter` ไปทีละโหนด กด `Tab` ไปที่ปุ่มอัปหรือถอด หรือโฟกัสที่ผังแล้วใช้ปุ่มลูกศรเลือกโหนด กด `Enter` เพื่ออัปหรือถอด
- ให้ระบบช่วย: แท็บ **ผัง** เลือกเป้าหมายกับจำนวนแต้ม กด **หาแผน** ทางสีฟ้าคือโหนดที่แนะนำ ดูตัวเลขก่อนแล้วค่อยกด **ใช้แผนนี้**
- แต้มของเซ็ตอาวุธมีสีตามในเกม: เซ็ต 1 แดง, เซ็ต 2 เขียว, เซ็ต 3 ม่วงฟ้า กดชื่อเซ็ตใต้ช่องค้นหาเพื่อเน้นเซ็ตนั้น แต้มที่อัปหลังจากนั้นจะลงเซ็ตนั้น
- โหนด Attribute มีตัวอักษร S / D / I บอกว่าเลือกอะไรไว้ ถ้าเป็น `?` คือโค้ดไม่ได้บอก และ PoB จะไม่นับ คลิกขวาที่โหนดเพื่อเลือก
- บรรทัด **คิดที่ …** บอกเงื่อนไขที่ใช้คำนวณ เช่น ชนิดบอสและ Rage กดเพื่อเปลี่ยน

แท็บ **เจม**: **หาซัพพอร์ต** เรียงแบบบอสหรือฟาร์ม แสดงผลทั้งตอนครบเงื่อนไขและไม่มีเงื่อนไข พร้อมคำเตือน กดชื่อเพื่อเทียบของเดิมกับของใหม่ ส่วน **คุ้มไหม** บอกว่าซัพพอร์ตแต่ละตัวให้เท่าไร และอัปเลเวลหรือ Quality ตัวไหนคุ้ม

### 3. ใส่และแต่งของ

แท็บ **ของ** คลิกช่องเพื่อดู ค้นหา Unique หรือแต่งไอเทม ถ้ามีของจากเกม (ภาษาอังกฤษ) ให้กด `Ctrl+C` ที่ไอเทมแล้วนำมาวางในช่องด้านล่าง

<img src="docs/items.jpg" width="340" alt="แท็บของ">

กด **ปรับแต่งชิ้นนี้** หรือ **+ สร้างไอเทมเอง** เพื่อเลือก Prefix/Suffix, tier, ค่า roll, รู, rune, quality และ corruption

![โต๊ะแต่งไอเทม](docs/craft.jpg)

ทุกตัวเลือกบอกว่า DPS และ EHP เปลี่ยนเท่าไร บิลด์จะเปลี่ยนเมื่อกด **ใส่ช่อง…** เท่านั้น

![เลือก rune พร้อมผลต่อ DPS และ EHP](docs/options.jpg)

### 4. ให้ AI ช่วย

เปิด studio ค้างไว้ก่อน แล้วกด **เชื่อมต่อ AI** ในหน้านั้นมีคำสั่งให้คัดลอก สวิตช์ห้าม AI แก้บิลด์ และรายการสิ่งที่ AI ทำไป

```powershell
claude mcp add --scope user --transport http studio http://127.0.0.1:7788/mcp
```

แล้วเปิดแชทใหม่ ลองพิมพ์ว่า "ดูบิลด์ใน studio แล้วบอกจุดอ่อนที่ควรแก้ก่อน"

<img src="docs/ai.jpg" width="560" alt="หน้าต่างเชื่อมต่อ AI">

### 5. เซฟหรือส่งกลับไป PoB

**เซฟ** เก็บไว้ใน `builds/` โดยไม่ทับของเดิม ส่วน **คัดลอกโค้ด PoB** เอาไปวางในโปรแกรม PoB ได้เลย

## เมื่อเกมมีแพตช์ใหม่

tree, ไอเทม, mod, rune และเจมมาจาก PoB ทั้งหมด:

1. รอ PoB ออกเวอร์ชันที่รองรับ แล้วอัปเดตโปรแกรม PoB
2. ปิด studio และแชท AI ที่ต่ออยู่ แล้วเปิด studio ใหม่ ข้อมูลจะถูกคัดลอกให้เองเมื่อเวอร์ชันเปลี่ยน

เวอร์ชันที่ใช้อยู่แสดงใต้ชื่อบิลด์ ถ้าบิลด์ยังอยู่บน tree เก่าจะมีปุ่มสีแดง **แปลงเป็น …** กดเพื่อดูก่อนว่าโหนดไหนหายหรือเปลี่ยน และตัวเลขหลังแปลงเป็นเท่าไร แล้วค่อยยืนยัน (ย้อนกลับได้)

<img src="docs/convert.jpg" width="560" alt="หน้าต่างแปลง tree เก่า">

## ใช้ agent วิเคราะห์ทั้งบิลด์ (ไม่บังคับ)

นอกจาก `studio` แล้ว โปรเจกต์มี MCP อีกสองตัว: `pob` (วิเคราะห์ละเอียด) และ `poe2db` (คำอธิบายไทย/อังกฤษ)

1. ถ้าใช้ `Install.cmd` ข้ามข้อนี้ได้ ถ้าติดตั้งจากซอร์ส ใน `.mcp.json` (Claude) และ `.codex/config.toml` (Codex) ให้เปลี่ยน `D:/Coding/pob_mcp` ทุกจุดเป็นโฟลเดอร์ของคุณ
2. เปิด `claude` หรือ `codex` ในโฟลเดอร์นี้ Claude ให้พิมพ์ `/mcp` แล้วอนุมัติ ส่วน Codex ให้ trust โฟลเดอร์
3. ส่งโค้ด PoB หรือลิงก์ pobb.in พร้อมบอกเป้าหมาย คำสั่งลัดใน Claude: `/audit` ตรวจทั้งบิลด์, `/tune` จูน passive, `/compare` เทียบสองบิลด์

### หน้ารายงาน

`/audit` และ `/tune` สร้างหน้ารายงานไว้ใน `reports/` เปิดดูทั้งหมดได้จากปุ่ม **รายงาน** บนหน้า studio

![ตัวอย่างหน้ารายงาน](docs/report.jpg)

## แก้ปัญหา

| อาการ | วิธีแก้ |
|---|---|
| `pob2 is missing` | เปิด `Install.cmd` (หรือ `npm run studio` ถ้าใช้ซอร์ส) |
| `No Path of Building (PoE2) in …` | ตั้ง `POB_SOURCE` ให้ชี้ไปที่ PoB ของ PoE2 ไม่ใช่ PoE1 แล้วเปิด PowerShell ใหม่ |
| `npm.ps1 cannot be loaded because running scripts is disabled` | พิมพ์ `npm.cmd` แทน `npm` เช่น `npm.cmd run studio` |
| `linker link.exe not found` | ติดตั้ง Visual Studio Build Tools พร้อม C++ |
| พอร์ต 7788 ถูกใช้อยู่ | `$env:STUDIO_PORT = '7799'; npm run studio` แล้วแก้พอร์ตใน MCP ด้วย |
| AI มองไม่เห็น studio | เปิด studio ก่อน แล้วเริ่มแชทใหม่ |
| `The PoB copy was not refreshed` | ปิด studio และแชท AI ทุกตัว แล้วรันใหม่ |

## ข้อจำกัด

- ตัวเลขขึ้นกับสิ่งที่ PoB รองรับ mod ที่ PoB ยังไม่คำนวณจะไม่มีผล
- ไอเทมที่แต่งเองเป็นเป้าหมาย PoB ไม่รู้ว่าหาได้จริงไหมหรือราคาเท่าไร
- ยังไม่รองรับ anoint และ mod จาก Essence/Desecrated

## ข้อมูลและความเป็นส่วนตัว

Studio เปิดให้ใช้จากเครื่องของคุณเท่านั้น (`127.0.0.1`) และไม่เขียนทับโปรแกรม PoB เดิม ภาพไอเทมโหลดจาก poe2db.tw ครั้งแรกแล้วเก็บใน `.data/` โดยส่งไปแค่ชื่อ Unique ชื่อ base หรือชื่อเจม ถ้าต่อ AI ข้อมูลบิลด์ที่ AI อ่านจะถูกส่งให้ผู้ให้บริการ AI นั้น

## สำหรับนักพัฒนา

| ที่ | คืออะไร |
|---|---|
| `studio/` | โปรแกรม Rust: รัน engine ของ PoB, หน้าเว็บ และ MCP |
| `poe2db/` | MCP ค้น poe2db เก็บผลไว้ 7 วันใน `.data/` |
| `vendor/pob-verdict/` | [Swih/pob-verdict](https://github.com/Swih/pob-verdict) 0.42.0 ไม่ได้แก้โค้ด |
| `report/` | ตัวสร้างหน้ารายงาน ผลอยู่ใน `reports/` |
| `scripts/setup.ps1` | ตัวติดตั้งที่ `Install.cmd` ใน zip เรียก |
| `scripts/sync-pob.ps1` | คัดลอก PoB มาที่ `pob2/` รันเองได้ด้วย `powershell -ExecutionPolicy Bypass -File scripts/sync-pob.ps1` |
| `AGENTS.md` | คู่มือการทำงานของ agent |

สร้าง zip สำหรับแจก: `npm run release` ผลอยู่ใน `dist/`

ทดสอบ: `npm test`, `npm run test:studio` (ต้องมี `pob2/`) และ `cargo test --manifest-path studio/Cargo.toml`

## เครดิต

คำนวณด้วย [Path of Building Community](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) (MIT) `studio/pob-shim/` และ `studio/lua/zlib_ffi.lua` มาจาก PoB กับ pob-verdict (MIT) ข้อมูลและภาพไอเทมจาก [poe2db](https://poe2db.tw) ภาพและชื่อในเกมเป็นของ Grinding Gear Games โปรเจกต์นี้ไม่เกี่ยวข้องกับ Grinding Gear Games
