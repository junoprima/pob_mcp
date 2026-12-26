# PoE2 build agent

ให้ Claude Code หรือ Codex วิเคราะห์และจูนบิลด์ PoE2 โดยใช้ Path of Building คำนวณจริง

**เริ่มใช้:** เปิด `claude` หรือ `codex` ในโฟลเดอร์นี้ อนุมัติ MCP `pob` และ `poe2db` (Codex: กด trust โฟลเดอร์) แล้วส่งโค้ด PoB หรือลิงก์ pobb.in พร้อมบอกเป้าหมาย

**คำสั่งลัดใน Claude:** `/audit` ตรวจทั้งบิลด์, `/tune` จูน passive, `/compare` เทียบสองบิลด์ (ใส่โค้ดต่อท้าย)

**Studio (หน้าเว็บของเราเอง):** รัน `npm run studio` แล้วเปิด http://127.0.0.1:7788 คลิกโหนดเองหรือสั่ง Claude/Codex ก็เห็นผลบนหน้าเดียวกันทันที หน้าเว็บปรับ passive เจม และของได้ (เซ็ตของ 1/2/3, อาวุธชุด I/II, ค้นหา Unique, แต่งหรือสร้างไอเทมเอง: mod, ค่า roll, รู, rune, corruption; ภาพไอเทมโหลดจาก poe2db.tw ครั้งแรกแล้วเก็บใน `.data/` ส่งไปแค่ชื่อ Unique หรือชื่อ base) ปุ่ม "เชื่อมต่อ AI" บอกวิธีต่อ Claude/Codex ดูว่า AI ทำอะไรไป และปิดไม่ให้ AI แก้บิลด์ได้ บิลด์ล่าสุดจำไว้ให้เมื่อเปิดใหม่ ส่วนที่กดเซฟอยู่ใน `builds/` เปิด studio ก่อนเริ่มเซสชัน agent (ครั้งแรกต้องมี [Rust](https://rustup.rs) และ C++ Build Tools) เปลี่ยนพอร์ตด้วย `STUDIO_PORT`

**ต่อกับแชทครั้งแรก:** Claude Code ต้องอนุมัติ MCP ของโปรเจกต์ (พิมพ์ `/mcp` หรือรัน `claude` ในโฟลเดอร์นี้) ส่วน Codex ต้อง trust โฟลเดอร์นี้ก่อน จึงจะอ่าน `.codex/config.toml`

| ที่ | คืออะไร |
|---|---|
| `AGENTS.md` | คู่มือการทำงานของ agent (Claude และ Codex ใช้ร่วมกัน) |
| `poe2db/` | MCP ค้น poe2db ไทย/อังกฤษ เก็บผลไว้ 7 วันใน `.data/` |
| `vendor/pob-verdict/` | ตัวคำนวณ [Swih/pob-verdict](https://github.com/Swih/pob-verdict) 0.42.0 (MIT) ไม่ได้แก้โค้ด |
| `pob2/` | สำเนา PoB PoE2 โฟลเดอร์โปรแกรมเดิมไม่ถูกแตะ |
| `studio/` | โปรแกรม Rust: รัน engine ของ PoB, หน้าเว็บ และ MCP (`pob-shim/` และ `lua/zlib_ffi.lua` มาจาก PoB กับ pob-verdict, MIT) |
| `report/` | ตัวสร้างหน้ารายงาน ผลอยู่ใน `reports/` |
| `builds/` | บิลด์ที่ agent เซฟ |

- ข้อมูลแพตช์ (tree, ไอเทม, mod, rune, เจม) มาจาก PoB: อัปเดตโปรแกรม PoB แล้วเปิด studio ใหม่ `npm run studio` จะคัดลอกให้เองเมื่อเวอร์ชันเปลี่ยน ถ้าไม่ใช้ studio: `powershell -ExecutionPolicy Bypass -File scripts/sync-pob.ps1`
- ติดตั้งใหม่: `npm ci --ignore-scripts` แล้วรันคำสั่ง sync ข้างบน
- ทดสอบ: `npm test`
- ย้ายโฟลเดอร์: แก้ path ใน `.mcp.json` และ `.codex/config.toml`
