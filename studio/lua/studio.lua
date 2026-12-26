-- Our bridge into Path of Building. Studio_call(name, json) is the only entry; it returns JSON and never throws.
-- Every number comes from PoB's own calculation.
local json = require("dkjson")
local M, undo = {}, {}
local name

local STATS = { "CombinedDPS", "TotalEHP", "Life", "EnergyShield", "Mana", "Spirit", "SpiritUnreserved", "FireResist", "ColdResist",
	"LightningResist", "ChaosResist", "Armour", "Evasion", "BlockChance", "CritChance", "Speed", "Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt" }
local ATTR = { str = 1, dex = 2, int = 3 }

local function fail(msg) error(msg, 0) end
local function num(v) if type(v) == "number" and v == v and math.abs(v) < math.huge then return math.floor(v * 100 + 0.5) / 100 end end
local function clean(s) return (tostring(s or ""):gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "")) end
local function array(t) return setmetatable(t, { __jsontype = "array" }) end
local function recalc() build.buildFlag = true; runCallback("OnFrame") end
local function need() if not name then fail("No build is open. Load or create one first.") end end
local function pick(out)
	local t = {}
	for _, k in ipairs(STATS) do t[k] = num(out[k]) or (type(out.MainHand) == "table" and num(out.MainHand[k])) or nil end
	return t
end
local function snapshot() return { xml = build:SaveDB("studio"), name = name } end
local function open(s)
	loadBuildFromXML(s.xml, s.name)
	if not build.spec or launch.promptMsg then launch.promptMsg = nil; fail("PoB could not load this build") end
	name = s.name
end
-- Runs a change; a failure puts the build back as it was
local function change(f)
	need()
	local before = snapshot()
	local ok, err = pcall(f)
	if ok then ok, err = pcall(recalc) end
	if not ok then open(before); error(err, 0) end
	undo[#undo + 1] = before
	if #undo > 50 then table.remove(undo, 1) end
	return M.state()
end

local function node(id)
	local n = build.spec.nodes[tonumber(id) or -1]
	if not n then fail("There is no passive " .. tostring(id) .. " on this tree") end
	return n
end
local function setAttribute(a)
	if a and not ATTR[a] then fail("attribute is str, dex or int") end
	build.spec.attributeIndex = ATTR[a or "str"]
end
local function take(n)
	if n.alloc then return end
	if n.ascendancyName and n.ascendancyName ~= build.spec.curAscendClassBaseName and n.ascendancyName ~= build.spec.curAscendClassName then fail(n.dn .. " belongs to " .. n.ascendancyName) end
	build.spec:AllocNode(n)
	if not n.alloc then fail("PoB cannot take " .. n.dn .. " (" .. n.id .. "): no path, or it needs a weapon set") end
end
local function drop(n)
	if n.type == "ClassStart" or n.type == "AscendClassStart" then fail("The start of the tree cannot be removed") end
	if n.alloc then build.spec:DeallocNode(n) end
end
local function allocated()
	local t = {}
	for id, n in pairs(build.spec.allocNodes) do if n.type ~= "ClassStart" and n.type ~= "AscendClassStart" then t[id] = true end end
	return t
end
local function diff(a, b)
	local out = array({})
	for id in pairs(a) do if not b[id] then out[#out + 1] = id end end
	table.sort(out)
	return out
end

function M.new(a)
	local before = name and snapshot()
	newBuild()
	local cls
	for id, c in pairs(build.spec.tree.classes) do if c.name:lower() == tostring(a.class):lower() then cls = id end end
	if not cls then if before then open(before) end fail("Unknown class " .. tostring(a.class)) end
	build.spec:SelectClass(cls)
	if a.ascendancy then
		local asc
		for id, c in pairs(build.spec.tree.classes[cls].classes) do if c.name:lower() == a.ascendancy:lower() then asc = id end end
		if not asc then if before then open(before) end fail("Unknown ascendancy " .. a.ascendancy) end
		build.spec:SelectAscendClass(asc)
	end
	if a.level then build.characterLevel = math.max(1, math.min(100, a.level)); build.characterLevelAutoMode = false end
	name = a.class
	recalc()
	if before then undo[#undo + 1] = before end
	return M.state()
end

function M.load(a)
	local xml = a.xml
	if not xml and a.code then
		local raw = common.base64.decode((a.code:gsub("%s", ""):gsub("-", "+"):gsub("_", "/")))
		xml = raw and Inflate(raw)
	end
	if not xml or not xml:find("<PathOfBuilding2", 1, true) then fail("This is not a Path of Building code for PoE2") end
	local before = name and snapshot()
	local ok, err = pcall(open, { xml = xml, name = a.name or "Imported build" })
	if not ok then
		if before then open(before) else name = nil; newBuild() end
		error(err, 0)
	end
	if before then undo[#undo + 1] = before end
	return M.state()
end

function M.state()
	if not name then return { open = false } end
	local spec = build.spec
	local used, asc = spec:CountAllocNodes()
	local nodes, sets, texts, skills = array({}), {}, {}, array({})
	for id, n in pairs(spec.allocNodes) do
		nodes[#nodes + 1] = id
		if (n.allocMode or 0) > 0 then sets[tostring(id)] = n.allocMode end
		if n.isAttribute then texts[tostring(id)] = n.dn end
	end
	table.sort(nodes)
	for i, g in ipairs(build.skillsTab.socketGroupList) do skills[i] = clean(g.displayLabel or g.label) end
	return {
		open = true, name = name, class = spec.curClassName, ascendancy = spec.curAscendClassName, level = build.characterLevel,
		tree = spec.treeVersion, stats = pick(build.calcsTab.mainOutput), nodes = nodes, weapon_sets = sets, attributes = texts,
		points = { used = used, ascendancy = asc, at_level = build.characterLevel - 1 + build.maxWeaponSets }, skills = skills, main_skill = build.mainSocketGroup, undo = #undo,
	}
end

-- The curve PoB draws between two passives: centre, radius, both angles. Nil for a straight line
local function arc(a, b, orbit)
	local radii = build.spec.tree.orbitRadii
	if orbit ~= 0 and radii[math.abs(orbit) + 1] then
		local r, dx, dy = radii[math.abs(orbit) + 1], b.x - a.x, b.y - a.y
		local dist = math.sqrt(dx * dx + dy * dy)
		if dist == 0 or dist >= r * 2 then return end
		local perp = math.sqrt(r * r - dist * dist / 4) * (orbit > 0 and 1 or -1)
		local cx, cy = a.x + dx / 2 + perp * dy / dist, a.y + dy / 2 - perp * dx / dist
		return cx, cy, r, math.atan2(a.y - cy, a.x - cx), math.atan2(b.y - cy, b.x - cx)
	elseif orbit == 0 and a.g == b.g and a.o == b.o and a.o ~= 0 then
		local cx, cy = a.group.x, a.group.y
		return cx, cy, radii[a.o + 1], math.atan2(a.y - cy, a.x - cx), math.atan2(b.y - cy, b.x - cx)
	end
end

-- The whole tree for drawing: positions, curves and artwork names are PoB's own
function M.tree()
	need()
	local nodes, links = array({}), array({})
	for id, n in pairs(build.spec.nodes) do
		if n.x and n.y and n.dn and n.group and not n.isQuestReward and n.type ~= "OnlyImage" and n.type ~= "Mastery" then
			local text = array({})
			for _, s in ipairs(n.sd or {}) do text[#text + 1] = clean(s) end
			local o = n.overlay or {}
			nodes[#nodes + 1] = { id = id, x = math.floor(n.x), y = math.floor(n.y), name = n.dn, type = n.type, asc = n.ascendancyName, stats = text,
				icon = n.icon, frame = o.alloc and array({ o.unalloc, o.path, o.alloc }) or nil }
			for _, c in ipairs(n.connections or {}) do
				local m = build.spec.nodes[c.id]
				if m and m.x then
					local cx, cy, r, a1, a2 = arc(n, m, c.orbit or 0)
					links[#links + 1] = cx and array({ id, c.id, num(cx), num(cy), num(r), math.floor(a1 * 1e4) / 1e4, math.floor(a2 * 1e4) / 1e4 }) or array({ id, c.id })
				end
			end
		end
	end
	return { version = build.spec.treeVersion, nodes = nodes, links = links }
end

function M.find(a)
	need()
	local q, out = tostring(a.query):lower(), array({})
	for id, n in pairs(build.spec.nodes) do
		local text = clean(table.concat(n.sd or {}, "; "))
		if n.dn and not n.isQuestReward and (n.dn:lower():find(q, 1, true) or text:lower():find(q, 1, true)) then
			out[#out + 1] = { id = id, name = n.dn, type = n.type, stats = text, taken = n.alloc or false, points = not n.alloc and n.pathDist and n.pathDist < 1000 and n.pathDist or nil, ascendancy = n.ascendancyName }
		end
	end
	table.sort(out, function(x, y)
		if (x.points or 9999) ~= (y.points or 9999) then return (x.points or 9999) < (y.points or 9999) end
		return x.id < y.id
	end)
	local total = #out
	for i = total, 31, -1 do out[i] = nil end
	return { total = total, nodes = out }
end

-- Tree changes that are put back afterwards
local function dry(f)
	need()
	local spec, state = build.spec, build.spec:CreateUndoState()
	local ok, res = pcall(f)
	spec:RestoreUndoState(state)
	spec:BuildAllDependsAndPaths()
	recalc()
	if not ok then error(res, 0) end
	return res
end
local function edit(a)
	setAttribute(a.attribute)
	for _, id in ipairs(a.remove or {}) do drop(node(id)) end
	for _, id in ipairs(a.add or {}) do take(node(id)) end
end

function M.try(a)
	local before, had = pick(build.calcsTab.mainOutput), allocated()
	return dry(function()
		edit(a); recalc()
		local now = allocated()
		return { before = before, after = pick(build.calcsTab.mainOutput), added = diff(now, had), removed = diff(had, now) }
	end)
end
function M.change(a)
	need()
	local had, before = allocated(), pick(build.calcsTab.mainOutput)
	local s = change(function() edit(a) end)
	local now = allocated()
	s.before, s.added, s.removed = before, diff(now, had), diff(had, now)
	return s
end
function M.main_skill(a)
	return change(function()
		if not build.skillsTab.socketGroupList[a.group] then fail("There is no skill group " .. tostring(a.group)) end
		build.mainSocketGroup = a.group
	end)
end
function M.undo()
	if #undo == 0 then fail("Nothing to undo") end
	open(table.remove(undo))
	return M.state()
end
function M.export()
	need()
	local xml = build:SaveDB("studio")
	return { xml = xml, code = (common.base64.encode(Deflate(xml)):gsub("+", "-"):gsub("/", "_")) }
end

local GOALS = { dps = { 1, 0 }, ehp = { 0, 1 }, balanced = { 1, 1 } }
local function pool(o) return (o.Life or 0) + (o.EnergyShield or 0) end
-- What the plan may not make worse. slack: a respec passes through weaker trees on its way
local function broken(o, base)
	local bad = array({})
	if (o.TotalEHP or 0) < (base.TotalEHP or 0) * 0.999 then bad[#bad + 1] = "EHP" end
	if pool(o) < pool(base) - 1 then bad[#bad + 1] = "Life + ES" end
	for _, k in ipairs({ "FireResist", "ColdResist", "LightningResist", "ChaosResist" }) do
		if (o[k] or 0) < math.min(base[k] or 0, 75) then bad[#bad + 1] = k end
	end
	if (o.SpiritUnreserved or 0) < math.min(base.SpiritUnreserved or 0, 0) then bad[#bad + 1] = "Spirit" end
	for _, k in ipairs({ "Str", "Dex", "Int" }) do
		if (o[k] or 0) < (o["Req" .. k] or 0) and (base[k] or 0) >= (base["Req" .. k] or 0) then bad[#bad + 1] = k end
	end
	return bad
end

-- Greedy plan: takes back the points worth least, then spends points on the path worth most per point.
-- Changes nothing: the caller applies add and remove.
function M.plan(a)
	need()
	local goal = GOALS[a.goal or "dps"] or fail("goal is dps, ehp or balanced")
	local respec, reach = math.min(a.respec or 0, 40), a.reach or 6
	local spec, base, had = build.spec, pick(build.calcsTab.mainOutput), allocated()
	if goal[1] > 0 and (base.CombinedDPS or 0) <= 0 then fail("The main skill does no damage in PoB, so there is no DPS to raise. Choose the main skill first.") end
	local function score(o) return goal[1] * math.log(math.max(o.CombinedDPS or 0, 1e-6)) + goal[2] * math.log(math.max(o.TotalEHP or 0, 1e-6)) end
	local start = score(base)
	local steps, calcs = array({}), 0
	return dry(function()
		setAttribute(a.attribute)
		local removed = 0
		while removed < respec do
			local best
			local calc = build.calcsTab:GetMiscCalculator()
			for _, n in pairs(spec.allocNodes) do
				if (n.type == "Normal" or n.type == "Notable" or n.type == "Keystone") and not n.ascendancyName and not n.isFreeAllocate and (n.allocMode or 0) == 0 and #n.depends == 1 then
					local s = score(calc({ removeNodes = { [n] = true } }))
					calcs = calcs + 1
					if not best or s > best.s or (s == best.s and n.id < best.n.id) then best = { n = n, s = s } end
				end
			end
			if not best then break end
			spec:DeallocNode(best.n); recalc()
			removed = removed + 1
		end
		local left = (a.points or 0) + removed
		while left > 0 do
			local calc = build.calcsTab:GetMiscCalculator()
			local nowOut = pick(build.calcsTab.mainOutput)
			local now, best = score(nowOut), nil
			local floor = {}
			for k, v in pairs(base) do floor[k] = math.min(v, nowOut[k] or v) end
			floor.ReqStr, floor.ReqDex, floor.ReqInt = nowOut.ReqStr, nowOut.ReqDex, nowOut.ReqInt
			for _, n in pairs(spec.nodes) do
				if not n.alloc and n.path and n.pathDist and n.pathDist >= 1 and n.pathDist <= math.min(left, reach) and not n.ascendancyName and not n.isQuestReward and not n.isOnlyWeaponSet
					and (n.type == "Notable" or n.type == "Keystone" or n.type == "Normal") and not (n.isAttribute) then
					local add = {}
					for _, p in ipairs(n.path) do add[p] = true end
					local out = calc({ addNodes = add })
					calcs = calcs + 1
					local gain = (score(out) - now) / n.pathDist
					if gain > 1e-7 and (not best or gain > best.gain or (gain == best.gain and n.id < best.n.id)) and #broken(pick(out), floor) == 0 then best = { n = n, gain = gain, cost = n.pathDist } end
				end
			end
			if not best then break end
			spec:AllocNode(best.n); recalc()
			left = left - best.cost
			local out = pick(build.calcsTab.mainOutput)
			steps[#steps + 1] = { id = best.n.id, name = best.n.dn, points = best.cost, stats = clean(table.concat(best.n.sd or {}, "; ")), dps = out.CombinedDPS, ehp = out.TotalEHP }
		end
		local after, now = pick(build.calcsTab.mainOutput), allocated()
		local res = { before = base, after = after, add = diff(now, had), remove = diff(had, now), steps = steps, points_left = left, worse = broken(after, base), calculations = calcs, attribute = a.attribute or "str" }
		if score(after) <= start + 1e-6 then res.add, res.remove, res.after, res.steps, res.worse = array({}), array({}), base, array({}), array({}); res.note = "Nothing better was found for this goal" end
		return res
	end)
end

function M.version() return { pob = launch.versionNumber } end

function Studio_call(fn, args)
	local ok, res = xpcall(function() return (M[fn] or fail("Unknown function " .. tostring(fn)))(json.decode(args) or {}) end, function(e)
		return type(e) == "string" and e:match("^[%w_/\\. ]+%.lua:%d+") and debug.traceback(e) or tostring(e)
	end)
	return json.encode(ok and { ok = true, result = res } or { ok = false, error = tostring(res) })
end
