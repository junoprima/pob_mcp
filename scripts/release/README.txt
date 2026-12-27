PoE2 Studio
===========

ภาษาไทยอยู่ด้านบน / English below

ติดตั้ง
1. ต้องมี Path of Building Community (PoE2) ในเครื่องก่อน
   https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/latest
2. แตก zip ทั้งไฟล์ไว้ในโฟลเดอร์ที่จะเก็บถาวร
3. ดับเบิลคลิก Install.cmd แล้วรอจนหน้าเว็บเปิดขึ้น

ถ้า Windows ขึ้นหน้าต่างสีฟ้า "Windows protected your PC" เพราะไฟล์นี้ยังไม่ได้เซ็นดิจิทัล
ให้เปิดต่อเฉพาะเมื่อดาวน์โหลดจาก github.com/junoprima/pob_mcp: กด More info แล้ว Run anyway

ใช้งาน
- เปิดจากไอคอน PoE2 Studio หรือ studio.exe แล้วหน้าเว็บ http://127.0.0.1:7788 จะเปิดเอง
- หน้าต่างสีดำคือตัวโปรแกรม ปิดหน้าต่างนั้นเมื่อเลิกใช้
- ต่อ Claude Code หรือ Codex: กดปุ่ม "เชื่อมต่อ AI" บนหน้าเว็บ หรือเปิดแชทในโฟลเดอร์นี้
- วิธีใช้พร้อมภาพ: https://github.com/junoprima/pob_mcp

ตัวเสริม: ตัววิเคราะห์ละเอียด (pob, poe2db) และหน้ารายงาน ต้องมี Node.js 20 ขึ้นไป
https://nodejs.org ลงแล้วเปิด Install.cmd อีกครั้ง

เกมมีแพตช์ใหม่: อัปเดต Path of Building แล้วเปิด PoE2 Studio ใหม่ ข้อมูลจะตามมาเอง
ย้ายโฟลเดอร์: ย้ายแล้วเปิด Install.cmd อีกครั้ง
อัปเดต PoE2 Studio: ปิดโปรแกรม แตก zip ใหม่ทับโฟลเดอร์เดิม แล้วเปิด Install.cmd
ถอนการติดตั้ง: ลบโฟลเดอร์นี้และไอคอน (บิลด์ที่เซฟไว้อยู่ใน builds)


----------------------------------------------------------------------

PoE2 Studio (English)
=====================

Install
1. You need Path of Building Community (PoE2) on this computer first
   https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/latest
2. Extract the whole zip into a folder you will keep
3. Double-click Install.cmd and wait until the page opens

Windows may show a blue window, "Windows protected your PC", because these files are not digitally signed.
Continue only if you downloaded them from github.com/junoprima/pob_mcp: More info, then Run anyway.

Use
- Open the PoE2 Studio icon or studio.exe. The page http://127.0.0.1:7788 opens by itself
- The black window is the program. Close it when you are done
- The page is in Thai. The English guide explains every button:
  https://github.com/junoprima/pob_mcp/blob/main/README.en.md
- Claude Code or Codex: press "เชื่อมต่อ AI" (Connect AI) on the page, or open a chat in this folder

Optional: the deeper analysis tools (pob, poe2db) and the report pages need Node.js 20 or newer
https://nodejs.org   Install it, then open Install.cmd again

New game patch: update Path of Building, then open PoE2 Studio again. The data follows by itself
Moved the folder: open Install.cmd again
Update PoE2 Studio: close it, extract the new zip over this folder, then open Install.cmd
Remove: delete this folder and the icons (your saved builds are in builds)
