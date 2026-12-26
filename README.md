# PoE2 build agent

ให้ Claude Code หรือ Codex วิเคราะห์และจูนบิลด์ PoE2 โดยใช้ Path of Building คำนวณจริง

**เริ่มใช้:** เปิด `claude` หรือ `codex` ในโฟลเดอร์นี้ อนุมัติ MCP `pob` และ `poe2db` (Codex: กด trust โฟลเดอร์) แล้วส่งโค้ด PoB หรือลิงก์ pobb.in พร้อมบอกเป้าหมาย

**คำสั่งลัดใน Claude:** `/audit` ตรวจทั้งบิลด์, `/tune` จูน passive, `/compare` เทียบสองบิลด์ (ใส่โค้ดต่อท้าย)

| ที่ | คืออะไร |
|---|---|
| `AGENTS.md` | คู่มือการทำงานของ agent (Claude และ Codex ใช้ร่วมกัน) |
| `poe2db/` | MCP ค้น poe2db ไทย/อังกฤษ เก็บผลไว้ 7 วันใน `.data/` |
| `vendor/pob-verdict/` | ตัวคำนวณ [Swih/pob-verdict](https://github.com/Swih/pob-verdict) 0.42.0 (MIT) ไม่ได้แก้โค้ด |
| `pob2/` | สำเนา PoB PoE2 โฟลเดอร์โปรแกรมเดิมไม่ถูกแตะ |
| `report/` | ตัวสร้างหน้ารายงาน ผลอยู่ใน `reports/` |
| `builds/` | บิลด์ที่ agent เซฟ |

- หลังอัปเดต PoB: `powershell -ExecutionPolicy Bypass -File scripts/sync-pob.ps1`
- ติดตั้งใหม่: `npm ci --ignore-scripts` แล้วรันคำสั่ง sync ข้างบน
- ทดสอบ: `npm test`
- ย้ายโฟลเดอร์: แก้ path ใน `.mcp.json` และ `.codex/config.toml`
