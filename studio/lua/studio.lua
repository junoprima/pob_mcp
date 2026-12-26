-- Our bridge into Path of Building. Studio_call(name, json) is the only entry; it returns JSON and never throws.
-- Every number comes from PoB's own calculation.
local json = require("dkjson")
local M, undo, mainOf = {}, {}, {}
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

-- Opens another build; a failure puts the last one back
local function replace(f)
	local before = name and snapshot()
	mainOf = {}
	local ok, err = pcall(f)
	if not ok then
		if before then open(before) else name = nil; newBuild() end
		error(err, 0)
	end
	if before then undo[#undo + 1] = before end
	if #undo > 50 then table.remove(undo, 1) end
	return M.state()
end

function M.new(a) return replace(function()
	newBuild()
	local cls
	for id, c in pairs(build.spec.tree.classes) do if c.name:lower() == tostring(a.class):lower() then cls = id end end
	if not cls then fail("Unknown class " .. tostring(a.class)) end
	build.spec:SelectClass(cls)
	if a.ascendancy then
		local asc
		for id, c in pairs(build.spec.tree.classes[cls].classes) do if c.name:lower() == a.ascendancy:lower() then asc = id end end
		if not asc then fail("Unknown ascendancy " .. a.ascendancy) end
		build.spec:SelectAscendClass(asc)
	end
	if a.level then build.characterLevel = math.max(1, math.min(100, a.level)); build.characterLevelAutoMode = false end
	name = build.spec.tree.classes[cls].name
	recalc()
end) end

function M.load(a)
	local xml = a.xml
	if not xml and a.code then
		local raw = common.base64.decode((a.code:gsub("%s", ""):gsub("-", "+"):gsub("_", "/")))
		xml = raw and Inflate(raw)
	end
	if not xml or not xml:find("<PathOfBuilding2", 1, true) or not xml:find("<Build[%s>/]") then fail("This is not a Path of Building code for PoE2") end
	return replace(function() open({ xml = xml, name = a.name or "Imported build" }) end)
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
		tree = spec.treeVersion, latest_tree = latestTreeVersion, pob = launch.versionNumber, stats = pick(build.calcsTab.mainOutput), nodes = nodes, weapon_sets = sets, attributes = texts,
		points = { used = used, ascendancy = asc, at_level = build.characterLevel - 1 + build.maxWeaponSets }, skills = skills, main_skill = build.mainSocketGroup, undo = #undo,
		groups = M.describe.groups(), items = M.describe.items(), item_sets = M.describe.sets(),
		weapon_set = build.itemsTab.activeItemSet.weaponSet, skill_weapon_set = build.calcsTab.mainEnv and build.calcsTab.mainEnv.weaponSet, weapon_set_count = build.itemsTab:GetWeaponSetCount(build.calcsTab.mainEnv and build.calcsTab.mainEnv.modDB),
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
	-- Nearest first: a set of connected passives is then taken along its own links, not along another way of PoB's
	local left = {}
	for _, id in ipairs(a.add or {}) do left[#left + 1] = node(id) end
	while #left > 0 do
		local at = 1
		for i, n in ipairs(left) do if (n.pathDist or 1000) < (left[at].pathDist or 1000) then at = i end end
		take(table.remove(left, at))
	end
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
	if #(a.add or {}) + #(a.remove or {}) == 0 then fail("Give the passives to add or remove") end
	local had, before = allocated(), pick(build.calcsTab.mainOutput)
	local s = change(function() edit(a) end)
	local now = allocated()
	s.before, s.added, s.removed = before, diff(now, had), diff(had, now)
	if #s.added + #s.removed == 0 then table.remove(undo); s.undo = #undo end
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
	local now, ok, err = snapshot(), pcall(open, undo[#undo])
	if not ok then open(now); error(err, 0) end
	table.remove(undo)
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
-- An old passive tree taken to the newest one, as PoB's "Copy + Convert" does: the old tree stays in the build's list
local function convert()
	local old, was = build.spec, {}
	if old.treeVersion == latestTreeVersion then fail("The passive tree is already the newest one this PoB knows") end
	local function text(n) return clean(table.concat(n.sd or {}, " / ")) end
	for id, n in pairs(old.allocNodes) do
		if n.type ~= "ClassStart" and n.type ~= "AscendClassStart" then was[id] = { name = n.dn, big = n.isNotable or n.isKeystone or n.type == "Socket", ascendancy = n.ascendancyName, text = text(n) } end
	end
	local used, asc = old:CountAllocNodes()
	local r = { from = old.treeVersion, to = latestTreeVersion, before = pick(build.calcsTab.mainOutput), kept = 0, lost = array({}), lost_small = 0, changed = array({}) }
	build.treeTab:ConvertToVersion(latestTreeVersion, false, false)
	recalc()
	for id, o in pairs(was) do
		local n = build.spec.allocNodes[id]
		if n then
			r.kept = r.kept + 1
			if o.big and text(n) ~= o.text then r.changed[#r.changed + 1] = { name = n.dn, was = o.text, now = text(n) } end
		elseif o.big then r.lost[#r.lost + 1] = { name = o.name, ascendancy = o.ascendancy, text = o.text }
		else r.lost_small = r.lost_small + 1 end
	end
	local function byName(x, y) return x.name < y.name end
	table.sort(r.lost, byName); table.sort(r.changed, byName)
	local left, ascLeft = build.spec:CountAllocNodes()
	r.points_freed, r.ascendancy_points_freed = math.max(0, used - left), math.max(0, asc - ascLeft)
	r.after = pick(build.calcsTab.mainOutput)
	r.worse = broken(r.after, r.before)
	return r
end
function M.convert_tree()
	local r
	local s = change(function() r = convert() end)
	s.converted = r
	return s
end
-- What converting would do, with the build put back
function M.try_convert_tree()
	need()
	if build.spec.treeVersion == latestTreeVersion then return convert() end
	local now = snapshot()
	local ok, r = pcall(convert)
	open(now)
	if not ok then error(r, 0) end
	return r
end


-- A plan for the points: first the best path per point, then many rounds of taking a few points back and spending them
-- again, keeping what is better, until the time is up. Changes nothing: the caller applies add and remove.
function M.plan(a)
	need()
	local goal = GOALS[a.goal or "dps"] or fail("goal is dps, ehp or balanced")
	local points, respec, reach = math.max(a.points or 0, 0), math.min(math.max(a.respec or 0, 0), 40), a.reach or 7
	if points + respec == 0 then fail("Give points to spend or points to move") end
	local spec, base, had = build.spec, pick(build.calcsTab.mainOutput), allocated()
	if goal[1] > 0 and (base.CombinedDPS or 0) <= 0 then fail("The main skill does no damage in PoB, so there is no DPS to raise. Choose the main skill first.") end
	local function score(o) return goal[1] * math.log(math.max(o.CombinedDPS or 0, 1e-6)) + goal[2] * math.log(math.max(o.TotalEHP or 0, 1e-6)) end
	local start, budget = score(base), spec:CountAllocNodes() + points
	local calcs, rounds, seed, worth = 0, 0, 20251206, {}
	local clock = os.clock()
	local stop = clock + math.min(math.max(a.seconds or 10, 1), 60)
	-- PoB keeps one calculator per drawn frame: the trees tried here need their own
	local function fresh() return build.calcsTab.calcs.getMiscCalculator(build) end
	local function random() seed = (seed * 16807) % 2147483647; return seed / 2147483647 end
	local function leaves(pred)
		local out = {}
		for _, n in pairs(spec.allocNodes) do
			if (n.type == "Normal" or n.type == "Notable" or n.type == "Keystone") and not n.ascendancyName and not n.isFreeAllocate and (n.allocMode or 0) == 0 and #n.depends == 1 and (not pred or pred(n)) then out[#out + 1] = n end
		end
		table.sort(out, function(x, y) return x.id < y.id end)
		return out
	end
	local function moved() local c = 0; for id in pairs(had) do if not spec.allocNodes[id] then c = c + 1 end end return c end
	-- Spends what is left. worth remembers what a passive gave last time, so only the promising ones are computed again
	local function fill(noise, till)
		while true do
			local left = budget - spec:CountAllocNodes()
			if left <= 0 or os.clock() > till then return end
			local calc, o = fresh()
			local nowOut = pick(o)
			local now, floor, cands, best, tried = score(nowOut), {}, {}, nil, 0
			for k, v in pairs(base) do floor[k] = math.min(v, nowOut[k] or v) end
			floor.ReqStr, floor.ReqDex, floor.ReqInt = nowOut.ReqStr, nowOut.ReqDex, nowOut.ReqInt
			for _, n in pairs(spec.nodes) do
				if not n.alloc and n.path and n.pathDist and n.pathDist >= 1 and n.pathDist <= math.min(left, reach) and not n.ascendancyName and not n.isQuestReward and not n.isOnlyWeaponSet
					and (n.type == "Notable" or n.type == "Keystone" or n.type == "Normal") and not n.isAttribute then
					local w = 1 + noise * random()
					cands[#cands + 1] = { n = n, w = w, up = (worth[n.id] and random() > noise * 0.04) and worth[n.id] / n.pathDist * w or math.huge }
				end
			end
			table.sort(cands, function(x, y) if x.up ~= y.up then return x.up > y.up end return x.n.id < y.n.id end)
			for _, c in ipairs(cands) do
				if best and tried >= 10 and c.up <= best.v then break end
				if os.clock() > till and best then break end
				local add = {}
				for _, p in ipairs(c.n.path) do add[p] = true end
				local out = calc({ addNodes = add })
				calcs, tried = calcs + 1, tried + 1
				local gain = score(out) - now
				worth[c.n.id] = gain
				local v = gain / c.n.pathDist * c.w
				if gain > 1e-7 and (not best or v > best.v) and #broken(pick(out), floor) == 0 then best = { n = c.n, v = v } end
			end
			if not best then return end
			spec:AllocNode(best.n)
			if not best.n.alloc then return end
		end
	end
	local function judge()
		local _, o = fresh()
		o = pick(o)
		return score(o) - 5 * #broken(o, base)
	end
	local found = dry(function()
		setAttribute(a.attribute)
		local asIs = spec:CreateUndoState()
		for _ = 1, respec do
			local calc, best = (fresh()), nil
			for _, n in ipairs(leaves()) do
				local s = score(calc({ removeNodes = { [n] = true } }))
				calcs = calcs + 1
				if not best or s > best.s then best = { n = n, s = s } end
			end
			if not best then break end
			spec:DeallocNode(best.n)
		end
		fill(0, math.max(stop, clock + 20))
		local top, state = judge(), spec:CreateUndoState()
		-- Leaving the build alone always counts: a plan that lowers a defence is worse than none
		if top <= start then top, state = start, asIs; spec:RestoreUndoState(state); spec:BuildAllDependsAndPaths() end
		while os.clock() < stop do
			rounds = rounds + 1
			local want, last = 1 + math.floor(random() * math.min(9, points + respec)), nil
			for _ = 1, want do
				local free = moved() < respec
				local list = leaves(function(n) return free or not had[n.id] end)
				if #list == 0 then break end
				local n
				-- Mostly along the same branch: a whole detour has to go before another one fits
				if last and random() < 0.75 then for _, l in ipairs(list) do for _, o in ipairs(last.linked) do if o == l then n = l end end end end
				n = n or list[1 + math.floor(random() * #list)]
				spec:DeallocNode(n)
				last = n
			end
			fill(rounds % 3 == 0 and 0.15 or 0.9, stop)
			local s = judge()
			if s > top + 1e-9 and moved() <= respec then top, state = s, spec:CreateUndoState()
			else spec:RestoreUndoState(state); spec:BuildAllDependsAndPaths() end
		end
		local now = allocated()
		return { diff(now, had), diff(had, now) }
	end)
	local add, remove = found[1], found[2]
	local res = { before = base, points_left = 0, calculations = calcs, rounds = rounds, seconds = num(os.clock() - clock), attribute = a.attribute or "str" }
	-- The numbers shown are those of the finished tree, computed the way the build will be
	local final = (#add + #remove > 0) and M.try({ add = add, remove = remove, attribute = a.attribute }) or nil
	if not final or score(final.after) <= start + 1e-6 or #broken(final.after, base) > 0 then
		res.add, res.remove, res.after, res.steps, res.worse, res.note = array({}), array({}), base, array({}), array({}), "Nothing better was found that keeps EHP, Life + ES, resistances, Spirit and attributes"
		return res
	end
	res.add, res.remove, res.after, res.worse = final.added, final.removed, final.after, broken(final.after, base)
	res.points_left = points + #final.removed - #final.added
	-- Steps: each notable with the way to it, the most per point first
	local gone, open, todo, took = {}, {}, {}, {}
	for _, id in ipairs(final.removed) do gone[spec.nodes[id]] = true end
	for _, id in ipairs(final.added) do open[id] = true; todo[#todo + 1] = spec.nodes[id] end
	local calc = build.calcsTab:GetMiscCalculator()
	local function way(target)
		local prev, edge = { [target] = false }, { target }
		while #edge > 0 do
			local nxt = {}
			for _, n in ipairs(edge) do
				for _, o in ipairs(n.linked) do
					if (o.alloc and not gone[o]) or took[o] then local out = {}; while n do out[#out + 1] = n; n = prev[n] end return out end
					if open[o.id] and prev[o] == nil then prev[o] = n; nxt[#nxt + 1] = o end
				end
			end
			edge = nxt
		end
	end
	res.steps = array({})
	local now = score(#final.removed > 0 and calc({ removeNodes = gone }) or base)
	for pass = 1, 2 do
		while true do
			local best
			for _, n in ipairs(todo) do
				if not took[n] and (pass == 2 or n.type ~= "Normal") then
					local path = way(n)
					if path then
						local all = {}
						for k in pairs(took) do all[k] = true end
						for _, p in ipairs(path) do all[p] = true end
						local out = calc({ addNodes = all, removeNodes = gone })
						local v = (score(out) - now) / #path
						if not best or v > best.v then best = { n = n, v = v, path = path, out = out } end
					end
				end
			end
			if not best then break end
			for _, p in ipairs(best.path) do took[p] = true end
			now = score(best.out)
			res.steps[#res.steps + 1] = { id = best.n.id, name = best.n.dn, points = #best.path, stats = clean(table.concat(best.n.sd or {}, "; ")) }
		end
	end
	return res
end

-- ---------- gems
local MAX_SUPPORTS = 5
local function group(i) return build.skillsTab.socketGroupList[tonumber(i) or -1] or fail("There is no skill group " .. tostring(i)) end
local function gemName(g) return g.gemData and g.gemData.name or g.nameSpec or "" end
local function effect(g) return g.gemData and g.gemData.grantedEffect or g.grantedEffect end
local function newGem(gd, level, quality)
	return { nameSpec = gd.name, gemId = gd.id, skillId = gd.grantedEffectId, gemData = gd, level = level or build.skillsTab:ProcessGemLevel(gd), quality = quality or 0, count = 1,
		enabled = true, enableGlobal1 = true, enableGlobal2 = true, corrupted = false, corruptLevel = 0 }
end
local function findGem(gem, support)
	for _, gd in pairs(build.data.gems) do
		local ge = gd.grantedEffect
		if ge and gd.name:lower() == tostring(gem):lower() and (ge.support or false) == support and not ge.fromItem and not ge.fromTree then return gd end
	end
	fail("There is no " .. (support and "support" or "skill") .. " gem named " .. tostring(gem))
end
local function supports(g)
	local c = 0
	for _, gem in ipairs(g.gemList) do local ge = effect(gem); if ge and ge.support then c = c + 1 end end
	return c
end
local function describeGroups()
	local out = array({})
	for i, g in ipairs(build.skillsTab.socketGroupList) do
		local gems = array({})
		for k, gem in ipairs(g.gemList) do
			local ge = effect(gem) or {}
			gems[k] = { name = gemName(gem), level = gem.level, quality = gem.quality, enabled = gem.enabled ~= false, support = ge.support or false, color = ge.color, text = type(ge.description) == "string" and clean(ge.description) or nil }
		end
		out[i] = { label = clean(g.displayLabel or g.label), enabled = g.enabled ~= false, source = g.source and true or nil, gems = gems, sets = array({}) }
		for set = 1, build.itemsTab:GetWeaponSetCount(build.calcsTab.mainEnv and build.calcsTab.mainEnv.modDB) do if g["set" .. set] ~= false then table.insert(out[i].sets, set) end end
	end
	return out
end

function M.gem_names()
	need()
	local out, seen = array({}), {}
	for _, gd in pairs(build.data.gems) do
		local ge = gd.grantedEffect
		if ge and not ge.support and not ge.fromItem and not ge.fromTree and not ge.hideFromSideBar and not seen[gd.name] then seen[gd.name] = true; out[#out + 1] = gd.name end
	end
	table.sort(out)
	return out
end

-- One change to a skill group; without a group: a new skill
function M.gem(a)
	return change(function()
		local list = build.skillsTab.socketGroupList
		if not a.group then
			local g = { label = "", enabled = true, gemList = { newGem(findGem(a.add, false), a.level, a.quality) } }
			list[#list + 1] = g
			build.skillsTab:ProcessSocketGroup(g)
			if #list == 1 or a.main then build.mainSocketGroup = #list end
			return
		end
		local g = group(a.group)
		if g.source and (a.add or a.remove) then fail("An item grants this skill: its group cannot be changed") end
		if a.weapon_set then
			if a.weapon_set < 0 or a.weapon_set > 3 then fail("weapon_set is 1, 2 or 3, or 0 for every set") end
			for set = 1, 3 do g["set" .. set] = a.weapon_set == 0 or a.weapon_set == set end
			build.skillsTab:ProcessSocketGroup(g)
			recalc()
			-- PoB takes a set away again when its weapons cannot use the skill
			if a.weapon_set > 0 and g["set" .. a.weapon_set] == false or build.skillsTab:GetSocketGroupWeaponSet(g) ~= a.weapon_set and a.weapon_set > 0 then fail("This skill cannot be used with the weapons of set " .. a.weapon_set) end
			return
		end
		local gem = a.index and (g.gemList[a.index] or fail("There is no gem " .. a.index .. " in this group"))
		if a.add then
			if not gem and supports(g) >= MAX_SUPPORTS then fail("This skill already has " .. MAX_SUPPORTS .. " supports: replace one") end
			local new = newGem(findGem(a.add, true), a.level, a.quality)
			if gem then g.gemList[a.index] = new else g.gemList[#g.gemList + 1] = new end
		elseif a.remove then
			if not gem then fail("Give the index of the gem to remove") end
			if (effect(gem) or {}).support or #g.gemList - supports(g) > 1 then table.remove(g.gemList, a.index)
			else
				table.remove(list, a.group)
				if build.mainSocketGroup > a.group then build.mainSocketGroup = build.mainSocketGroup - 1 end
				build.mainSocketGroup = math.max(1, math.min(build.mainSocketGroup, #list))
				return
			end
		elseif gem then
			if a.level then gem.level = math.max(1, math.min(40, math.floor(a.level))) end
			if a.quality then gem.quality = math.max(0, math.min(100, math.floor(a.quality))) end
			if a.enabled ~= nil then gem.enabled = a.enabled end
		else fail("Say what to change: add, remove, level, quality or enabled") end
		build.skillsTab:ProcessSocketGroup(g)
	end)
end

-- Every support that fits the group, by what it does to that skill's damage in PoB
function M.suggest_gems(a)
	need()
	local g, main = group(a.group or build.mainSocketGroup), build.mainSocketGroup
	local active = g.displaySkillList or {}
	if #active == 0 then fail("This group has no skill to support") end
	local replace = a.replace and (g.gemList[a.replace] or fail("There is no gem " .. a.replace .. " in this group"))
	if replace and not (effect(replace) or {}).support then fail("Only a support can be replaced") end
	local list = {}
	for i, gem in ipairs(g.gemList) do list[i] = gem end
	build.mainSocketGroup = a.group or main
	local ok, res = pcall(function()
		local calc, o = build.calcsTab:GetMiscCalculator()
		local note
		if (o.CombinedDPS or 0) <= 0 then
			build.mainSocketGroup = main
			calc, o = build.calcsTab:GetMiscCalculator()
			note = "This skill does no damage itself: measured by the main skill's DPS"
			if (o.CombinedDPS or 0) <= 0 then fail("PoB computes no damage for this skill or the main skill") end
		end
		local base, inside, cands = pick(o), {}, {}
		for _, gem in ipairs(g.gemList) do inside[gemName(gem)] = true end
		for _, gd in pairs(build.data.gems) do
			local ge = gd.grantedEffect
			if ge and ge.support and not ge.fromItem and not ge.fromTree and not ge.legacy and not inside[gd.name] then
				for _, s in ipairs(active) do if calcLib.canGrantedEffectSupportActiveSkill(ge, s) then inside[gd.name] = true; cands[#cands + 1] = gd; break end end
			end
		end
		table.sort(cands, function(x, y) return x.name < y.name end)
		local at = a.replace or #g.gemList + 1
		local function with(gd, ...)
			local old = g.gemList[at]
			g.gemList[at] = newGem(gd)
			local fine, out = pcall(calc, {}, false, ...)
			g.gemList[at] = old
			return fine and out or nil
		end
		local fast, ranked = { nodeAlloc = true, requirementsItems = true, requirementsGems = true, skipEHP = true }, {}
		for _, gd in ipairs(cands) do
			local out = with(gd, fast)
			if out then ranked[#ranked + 1] = { gd = gd, dps = out.CombinedDPS or 0 } end
		end
		table.sort(ranked, function(x, y) if x.dps ~= y.dps then return x.dps > y.dps end return x.gd.name < y.gd.name end)
		local rows = array({})
		for i = 1, math.min(16, #ranked) do
			local gd = ranked[i].gd
			local out = with(gd)
			if out and (out.CombinedDPS or 0) > base.CombinedDPS * 1.0005 then
				local p, ge = pick(out), gd.grantedEffect
				rows[#rows + 1] = { name = gd.name, dps = p.CombinedDPS, ehp = p.TotalEHP, mana = num((out.ManaCost or 0) - (o.ManaCost or 0)), color = ge.color, lineage = ge.isLineage or nil, worse = broken(p, base), text = type(ge.description) == "string" and clean(ge.description) or nil }
			end
		end
		table.sort(rows, function(x, y) if x.dps ~= y.dps then return x.dps > y.dps end return x.name < y.name end)
		local current = array({})
		for i = #g.gemList, 1, -1 do
			local gem = g.gemList[i]
			if (effect(gem) or {}).support and gem.enabled ~= false then
				table.remove(g.gemList, i)
				local fine, out = pcall(calc, {}, false)
				table.insert(g.gemList, i, gem)
				if fine then table.insert(current, 1, { index = i, name = gemName(gem), loses = num((out.CombinedDPS or 0) - base.CombinedDPS) }) end
			end
		end
		return { group = a.group or main, replace = a.replace, dps = base.CombinedDPS, full = not a.replace and supports(g) >= MAX_SUPPORTS, tested = #cands, results = rows, current = current, note = note }
	end)
	build.mainSocketGroup = main
	for i = #g.gemList, 1, -1 do g.gemList[i] = nil end
	for i, gem in ipairs(list) do g.gemList[i] = gem end
	recalc()
	if not ok then error(res, 0) end
	return res
end

-- ---------- items
local function slots()
	local out = {}
	for _, s in ipairs(build.itemsTab.orderedSlots) do
		if (s.nodeId and build.spec.allocNodes[s.nodeId]) or (not s.nodeId and s:IsShown()) then out[#out + 1] = s end
	end
	return out
end
local function itemLines(item)
	local out = array({})
	for _, k in ipairs({ "enchantModLines", "runeModLines", "implicitModLines", "explicitModLines" }) do
		for _, l in ipairs(item[k] or {}) do if l.line then out[#out + 1] = clean(l.line) end end
	end
	return out
end
local function describeItems()
	local out = array({})
	for _, s in ipairs(slots()) do
		local item = s.selItemId and build.itemsTab.items[s.selItemId]
		out[#out + 1] = { slot = s.slotName, label = s.nodeId and "Jewel" or s.slotName, name = item and clean(item.title or item.name) or nil, base = item and item.baseName or nil, type = item and item.type or nil, rarity = item and item.rarity or nil, lines = item and itemLines(item) or nil }
	end
	return out
end
local function describeSets()
	local out, tab = array({}), build.itemsTab
	for i, id in ipairs(tab.itemSetOrderList) do out[i] = { id = id, name = clean(tab.itemSets[id].title or "Default"), active = id == tab.activeItemSetId } end
	return out
end
-- PoB reads its unique items a few at a time, one part per drawn frame
local function uniqueList()
	for _ = 1, 2000 do if not main.uniqueDB.loading then break end runCallback("OnFrame") end
	return main.uniqueDB.list
end
local function readItem(a)
	local text = tostring(a.text or ""):gsub("\r", "")
	if a.unique then
		local found
		for key, u in pairs(uniqueList()) do if key:lower() == a.unique:lower() or (u.title or ""):lower() == a.unique:lower() then found = u end end
		if not found then fail("There is no unique item named " .. a.unique) end
		text = found:BuildRaw()
	end
	local ok, item = pcall(function() return new("Item"):Item(text) end)
	if not ok or not item or not item.base then fail("PoB cannot read this item. Copy it in game with Ctrl+C, in English") end
	item:BuildModList()
	return item
end
local function fits(item, only)
	local out = {}
	for _, s in ipairs(slots()) do
		if (not only or s.slotName == only) and build.itemsTab:IsItemValidForSlot(item, s.slotName) then out[#out + 1] = s end
	end
	if #out == 0 then fail(only and "This item does not fit " .. only or "No slot of this build takes this item") end
	return out
end

function M.try_item(a)
	need()
	local item, base = readItem(a), pick(build.calcsTab.mainOutput)
	local calc, rows = build.calcsTab:GetMiscCalculator(), array({})
	for _, s in ipairs(fits(item, a.slot)) do
		local old, after = build.itemsTab.items[s.selItemId or 0], pick(calc({ repSlotName = s.slotName, repItem = item }))
		rows[#rows + 1] = { slot = s.slotName, label = s.nodeId and "Jewel" or s.slotName, replaces = old and clean(old.title or old.name) or nil, after = after, worse = broken(after, base) }
	end
	table.sort(rows, function(x, y) if x.after.CombinedDPS ~= y.after.CombinedDPS then return (x.after.CombinedDPS or 0) > (y.after.CombinedDPS or 0) end return (x.after.TotalEHP or 0) > (y.after.TotalEHP or 0) end)
	return { name = clean(item.title or item.name), base = item.baseName, rarity = item.rarity, lines = itemLines(item), before = base, slots = rows }
end
function M.equip_item(a)
	local at
	local state = change(function()
		local item = readItem(a)
		local open = fits(item, a.slot)
		local s = open[1]
		-- An empty one first, but never a lone weapon in the other hand
		for _, o in ipairs(open) do if (o.selItemId or 0) == 0 and not o.slotName:find("^Weapon") then s = o; break end end
		at = s.slotName
		build.itemsTab:AddItem(item, true)
		s:SetSelItemId(item.id)
		build.itemsTab:PopulateSlots()
	end)
	state.equipped = at
	return state
end
function M.remove_item(a)
	return change(function()
		for _, s in ipairs(slots()) do if s.slotName == a.slot then s:SetSelItemId(0); build.itemsTab:PopulateSlots(); return end end
		fail("There is no slot " .. tostring(a.slot))
	end)
end
-- Another set of gear in the same build: a set to open, a copy of the one now open, a new name, or a set to delete
-- Skills granted by gear come and go with it, so each set remembers which skill was the main one
function M.item_set(a)
	return change(function()
		local tab = build.itemsTab
		local function label(i) local g = build.skillsTab.socketGroupList[i] return g and clean(g.displayLabel or g.label) end
		local function open(id)
			mainOf[tab.activeItemSetId] = label(build.mainSocketGroup)
			tab:SetActiveItemSet(id)
			recalc()
			local want = mainOf[id]
			if want and label(build.mainSocketGroup) ~= want then
				for i in ipairs(build.skillsTab.socketGroupList) do if label(i) == want then build.mainSocketGroup = i; break end end
			end
		end
		local function at(id) for i, other in ipairs(tab.itemSetOrderList) do if other == id then return i end end fail("There is no item set " .. tostring(id)) end
		if a.copy then
			local from = tab.activeItemSet
			local set = tab:NewItemSet(nil, a.name or "Set " .. (#tab.itemSetOrderList + 1))
			for k, v in pairs(from) do if k ~= "id" and k ~= "title" then set[k] = type(v) == "table" and copyTable(v) or v end end
			open(set.id)
		elseif a.remove then
			if #tab.itemSetOrderList < 2 then fail("The last item set cannot be deleted") end
			local i = at(a.remove)
			if a.remove == tab.activeItemSetId then open(tab.itemSetOrderList[i == 1 and 2 or i - 1]) end
			mainOf[a.remove] = nil
			tab:DeleteItemSet(a.remove, i)
		elseif a.name then
			local id = a.id or tab.activeItemSetId
			at(id)
			tab:RenameItemSet(id, a.name)
		elseif a.id then at(a.id); open(a.id)
		else fail("Give id to open a set, or copy, name or remove") end
	end)
end
-- The weapon set held (I, II, or III with a passive that grants it), as with the swap key in game
function M.weapon_set(a)
	return change(function()
		local count = build.itemsTab:GetWeaponSetCount(build.calcsTab.mainEnv and build.calcsTab.mainEnv.modDB)
		if a.set < 1 or a.set > count then fail("This character has " .. count .. " weapon sets") end
		build.itemsTab.activeItemSet.weaponSet = a.set
	end)
end
local function tooltipLines(item, slot)
	local tab, tip = build.itemsTab, new("Tooltip"):Tooltip()
	local diff, flavour = tab.showStatDifferences, main.showFlavourText
	tab.showStatDifferences, main.showFlavourText = false, true
	local ok, err = pcall(tab.AddItemTooltip, tab, tip, item, slot, false, 600)
	tab.showStatDifferences, main.showFlavourText = diff, flavour
	if not ok then error(err, 0) end
	local lines = array({})
	for _, l in ipairs(tip.lines) do
		if not l.text then if #lines > 0 and lines[#lines] ~= "" then lines[#lines + 1] = "" end
		elseif not l.text:find("Tip: ", 1, true) then lines[#lines + 1] = l.text end
	end
	while lines[#lines] == "" do lines[#lines] = nil end
	return lines
end
-- PoB's own tooltip, colour codes included, and what the build is without the item
function M.item_tip(a)
	need()
	local item, slot
	if a.unique then item = readItem(a)
	else
		for _, s in ipairs(slots()) do if s.slotName == a.slot then slot = s end end
		item = slot and build.itemsTab.items[slot.selItemId or 0] or fail("There is no item in " .. tostring(a.slot))
	end
	local res = { lines = tooltipLines(item, slot), rarity = item.rarity }
	if slot then
		local calc = build.calcsTab:GetMiscCalculator()
		res.now, res.without = pick(build.calcsTab.mainOutput), pick(calc({ repSlotName = slot.slotName }))
	end
	return res
end
-- Every unique that fits a slot, by what it does to this build; rolls are the middle of their range
function M.uniques(a)
	need()
	local slot
	for _, s in ipairs(slots()) do if s.slotName == a.slot then slot = s end end
	if not slot then fail("There is no slot " .. tostring(a.slot)) end
	local calc, base, rows, q = build.calcsTab:GetMiscCalculator(), pick(build.calcsTab.mainOutput), array({}), (a.query or ""):lower()
	for key, u in pairs(uniqueList()) do
		if not u.unreleased and build.itemsTab:IsItemValidForSlot(u, slot.slotName) and (key:lower():find(q, 1, true) or clean(table.concat(itemLines(u), "\n")):lower():find(q, 1, true)) then
			local fine, out = pcall(calc, { repSlotName = slot.slotName, repItem = u })
			if fine then
				local p = pick(out)
				rows[#rows + 1] = { unique = key, name = clean(u.title or u.name), base = u.baseName, type = u.type, level = u.requirements and u.requirements.level or 0, dps = p.CombinedDPS or 0, ehp = p.TotalEHP or 0, worse = broken(p, base) }
			end
		end
	end
	local by = a.goal == "ehp" and "ehp" or "dps"
	local second = by == "ehp" and "dps" or "ehp"
	table.sort(rows, function(x, y)
		if x[by] ~= y[by] then return x[by] > y[by] end
		if x[second] ~= y[second] then return x[second] > y[second] end
		return x.unique < y.unique
	end)
	local total = #rows
	for i = total, 61, -1 do rows[i] = nil end
	return { slot = a.slot, dps = base.CombinedDPS or 0, ehp = base.TotalEHP or 0, total = total, results = rows }
end

-- ---------- making and changing an item: a draft is PoB's own item text, the build changes only when it is equipped
local NONE = "None"
local function slotNamed(name)
	for _, s in ipairs(slots()) do if s.slotName == name then return s end end
	fail("There is no slot " .. tostring(name))
end
local function newItem(a)
	local entry
	for _, list in pairs(build.data.itemBaseLists) do for _, b in ipairs(list) do if b.name:lower() == a.base:lower() then entry = entry or b end end end
	if not entry then fail("There is no base item named " .. a.base) end
	local base, item = entry.base, new("Item"):Item()
	local small = base.flask or base.charm or base.type == "Charm" or base.type == "Prospero's Coin" or base.type == "Transcendent Limb"
	item.name, item.base, item.baseName, item.charmLimit, item.spiritValue = entry.name, base, entry.name, entry.charmLimit, entry.spiritValue
	for _, k in ipairs({ "buffModLines", "enchantModLines", "runeModLines", "classRequirementModLines", "implicitModLines", "explicitModLines", "sockets", "runes" }) do item[k] = {} end
	item.quality = base.quality and 0 or nil
	if base.socketLimit and (base.weapon or base.armour or base.tags.wand or base.tags.staff or base.tags.sceptre) then
		for i = 1, base.socketLimit do item.sockets[i] = { group = 0 } end
		item.itemSocketCount = #item.sockets
	end
	item.jewelSocketCount = base.jewelSocketLimit
	item.rarity = small and a.rarity ~= "NORMAL" and "MAGIC" or a.rarity or "RARE"
	item.crafted = item.rarity ~= "NORMAL" or nil
	if item.rarity == "RARE" then item.title = a.title or "New Item" end
	if base.implicit then
		local i = 1
		for line in base.implicit:gmatch("[^\n]+") do
			local modList, extra = modLib.parseMod(line)
			item.implicitModLines[i] = { line = line, extra = extra, modList = modList or {}, modTags = base.implicitModTypes and base.implicitModTypes[i] or {} }
			i = i + 1
		end
	end
	if base.variantList then item.variantList, item.variant, item.baseLines = copyTable(base.variantList, true), 1, {} end
	if base.type == "Jewel" and base.subType == "Radius" then item.jewelRadiusLabel = "Small" end
	item:NormaliseQuality()
	item:BuildAndParseRaw()
	return item
end
local function draftItem(a)
	if a.base then return newItem(a) end
	if a.text or a.unique then return readItem(a) end
	local s = slotNamed(a.slot)
	local on = build.itemsTab.items[s.selItemId or 0] or fail("The slot " .. a.slot .. " is empty: give base, text or unique")
	return new("Item"):Item(on:BuildRaw())
end
local function copyOf(item) return new("Item"):Item(item:BuildRaw()) end
local function limitOf(item, list) return item.crafted and (item[list].limit or item.affixLimit / 2) or 0 end
local function corruptions(item)
	local out = {}
	for id, mod in pairs(build.data.itemMods.Corruption) do if mod.type == "Corrupted" and item:GetModSpawnWeight(mod) > 0 then out[id] = mod end end
	return out
end
-- Corruption enchants on the item: PoB keeps their text only, so the mod is found again by it
local function corruptedWith(item)
	local out, mods = {}, build.data.itemMods.Corruption
	for _, l in ipairs(item.enchantModLines) do
		if not l.line:find("^Allocates ") then
			local id
			for k, mod in pairs(mods) do if mod.type == "Corrupted" and mod[1] == l.line and item:GetModSpawnWeight(mod) > 0 then id = k end end
			out[#out + 1] = { id = id, line = l.line, mod = l }
		end
	end
	return out
end
local function setCorruptions(item, ids)
	local lines, groups = {}, {}
	if #ids > 2 then fail("An item takes at most 2 corruption enchants") end
	for _, id in ipairs(ids) do
		local mod = corruptions(item)[id] or fail("This item cannot get the corruption " .. id)
		if groups[mod.group] then fail("Two corruptions of the same kind do not go together") end
		groups[mod.group] = true
		for i, line in ipairs(mod) do lines[#lines + 1] = { line = (mod.modTags[1] and "{tags:" .. table.concat(mod.modTags, ",") .. "}" or "") .. line, enchant = true, order = mod.statOrder[i] } end
	end
	table.sort(lines, function(x, y) return x.order < y.order end)
	for _, l in ipairs(item.enchantModLines) do if l.line:find("^Allocates ") then lines[#lines + 1] = l end end
	for _, l in ipairs(lines) do l.order = nil end
	item.enchantModLines = lines
	if #ids > 0 then item.corrupted = true end
	item:BuildAndParseRaw()
end
local function maxSockets(item)
	local base = item.base.socketLimit or 0
	return base > 0 and math.max(base + (item.corrupted and 1 or 0), item.itemSocketCount or 0) or item.itemSocketCount or 0
end
local function setMods(item, ids, rolls)
	local at, groups = { prefixes = 0, suffixes = 0 }, {}
	for _, list in ipairs({ "prefixes", "suffixes" }) do for i = 1, limitOf(item, list) do item[list][i] = { modId = NONE } end end
	for i, id in ipairs(ids) do
		local mod = item.affixes[id] or fail("There is no mod " .. id .. " for this kind of item")
		local list = mod.type == "Prefix" and "prefixes" or "suffixes"
		at[list] = at[list] + 1
		if at[list] > limitOf(item, list) then fail("Too many " .. list .. ": this item takes " .. limitOf(item, list)) end
		if groups[mod.group] then fail("An item cannot have two mods of the same kind: " .. mod[1]) end
		groups[mod.group] = true
		item[list][at[list]] = { modId = id, range = math.max(0, math.min(100, rolls and rolls[i] or 50)) / 100 }
	end
	-- Judged with the other mods on, as some open the way for others
	local tags = {}
	for id in pairs(item.affixes) do for _, have in ipairs(ids) do if id == have then for _, t in ipairs(item.affixes[id].tags or {}) do tags[t] = true end end end end
	for _, id in ipairs(ids) do if item:GetModSpawnWeight(item.affixes[id], tags) <= 0 then fail("This base cannot have " .. item.affixes[id][1]) end end
	item:Craft()
end
local function modText(mod, range)
	local out, ranges = {}, itemLib.getModLineRanges(mod, range or 0.5)
	for i, line in ipairs(mod) do out[i] = clean(itemLib.applyRange(line, ranges[i])) end
	return table.concat(out, " / ")
end
local function percent(range) return math.floor(100 * math.max(0, math.min(1, type(range) == "table" and range[1] or range or 0.5)) + 0.5) end
-- Mods that differ only in strength are one choice with tiers, the strongest first
local function series(item, id)
	local own, out = item.affixes[id], {}
	for k, mod in pairs(item.affixes) do
		if mod.type == own.type and mod.group == own.group and tableDeepEquals(mod.statOrder, own.statOrder) and item:GetModSpawnWeight(mod) > 0 then out[#out + 1] = { id = k, level = mod.level, text = clean(table.concat(mod, " / ")) } end
	end
	table.sort(out, function(x, y) if x.level ~= y.level then return x.level > y.level end return x.id > y.id end)
	return array(out)
end
local function describeDraft(item, slot)
	local res = { text = item:BuildRaw(), name = clean(item.title or item.name), base = item.baseName, type = item.type, rarity = item.rarity, lines = tooltipLines(item, slot), crafted = item.crafted or false,
		quality = item.base.quality and item.quality or nil, level = item.requirements and item.requirements.level or 0, sockets = item.itemSocketCount or 0, max_sockets = maxSockets(item), runes = array({}), corrupted = item.corrupted or false,
		corruptions = array({}), can_corrupt = next(corruptions(item)) ~= nil, prefixes = array({}), suffixes = array({}), rolls = array({}), mods = array({}) }
	for i = 1, res.sockets do
		local n, text = item.runes[i] or NONE, nil
		for _, r in ipairs(n ~= NONE and build.itemsTab:GetValidRunesForItem(item) or {}) do if r.name == n then text = clean(table.concat(r.lines, " / ")) end end
		res.runes[i] = { name = n, text = text }
	end
	for i, c in ipairs(corruptedWith(item)) do res.corruptions[i] = { id = c.id, text = clean(itemLib.applyRange(c.line, c.mod.range or 0.5, c.mod.valueScalar)) } end
	if item.crafted then
		for _, list in ipairs({ "prefixes", "suffixes" }) do
			for i = 1, limitOf(item, list) do
				local x = item[list][i]
				local mod = x and item.affixes[x.modId]
				res[list][i] = mod and { id = x.modId, roll = percent(x.range), text = modText(mod, x.range), ranged = table.concat(mod, " "):find("%(%-?[%d%.]+%-%-?[%d%.]+%)") ~= nil, tiers = series(item, x.modId) } or { }
			end
		end
	else
		for i, l in ipairs(item.rangeLineList or {}) do res.rolls[i] = { roll = percent(l.range), text = clean(itemLib.applyRange(l.line, l.range or 0.5, l.valueScalar)), range = clean(l.line) } end
		if item.rarity ~= "UNIQUE" and item.rarity ~= "RELIC" then for i, l in ipairs(item.explicitModLines) do res.mods[i] = clean(itemLib.applyRange(l.line, l.range or 0.5, l.valueScalar)) end end
	end
	if slot then
		local base, calc = pick(build.calcsTab.mainOutput), build.calcsTab:GetMiscCalculator()
		res.slot, res.before, res.after = slot.slotName, base, pick(calc({ repSlotName = slot.slotName, repItem = item }))
		res.worse = broken(res.after, base)
	end
	return res
end

function M.edit_item(a)
	need()
	local item, slot = draftItem(a), a.slot and slotNamed(a.slot) or nil
	if slot and not build.itemsTab:IsItemValidForSlot(item, slot.slotName) then fail("This item does not fit " .. slot.slotName) end
	if a.quality then
		if not item.base.quality then fail("This item has no quality") end
		item.quality = math.max(0, math.min(100, a.quality)); item:BuildAndParseRaw()
	end
	if a.corrupted ~= nil then
		if a.corrupted == false then
			if #corruptedWith(item) > 0 then setCorruptions(item, {}) end
			item.itemSocketCount = math.min(item.itemSocketCount or 0, math.max(item.base.socketLimit or 0, 0))
		end
		item.corrupted = a.corrupted or nil
		item:UpdateRunes(); item:BuildAndParseRaw()
	end
	if a.corruptions then setCorruptions(item, a.corruptions) end
	if a.sockets then
		if a.sockets < 0 or a.sockets > maxSockets(item) then fail("This item takes at most " .. maxSockets(item) .. " sockets" .. (item.corrupted and "" or ", one more when corrupted")) end
		item.itemSocketCount = a.sockets
		for i = #item.runes, a.sockets + 1, -1 do item.runes[i] = nil end
		item:UpdateRunes(); item:BuildAndParseRaw()
	end
	if a.runes then
		if #a.runes > (item.itemSocketCount or 0) then fail("This item has " .. (item.itemSocketCount or 0) .. " sockets") end
		local known = {}
		for _, r in ipairs(build.itemsTab:GetValidRunesForItem(item)) do known[r.name:lower()] = r end
		local used = {}
		for i = 1, item.itemSocketCount or 0 do
			local n = a.runes[i] or NONE
			local r = known[n:lower()] or fail(n .. " does not go into this item")
			used[r.name] = (used[r.name] or 0) + 1
			if r.limit and used[r.name] > r.limit then fail(r.name .. " is limited to " .. r.limit) end
			item.runes[i] = r.name
		end
		item:UpdateRunes(); item:BuildAndParseRaw()
	end
	if a.mods then
		if not item.crafted then fail("Only an item made here from a base has mods to choose. Use keep_lines and add_mods on this one") end
		setMods(item, a.mods, a.rolls)
	elseif a.rolls then
		if item.crafted then fail("Give mods together with rolls") end
		for i, l in ipairs(item.rangeLineList or {}) do if a.rolls[i] then l.range = math.max(0, math.min(100, a.rolls[i])) / 100 end end
		item:BuildAndParseRaw()
	end
	if a.keep_lines or a.add_mods then
		if item.crafted or item.rarity == "UNIQUE" or item.rarity == "RELIC" then fail("Only the mods of a copied magic or rare item can be changed line by line") end
		if a.keep_lines then
			local kept = {}
			for _, i in ipairs(a.keep_lines) do kept[#kept + 1] = item.explicitModLines[i] or fail("There is no mod line " .. i) end
			item.explicitModLines = kept
		end
		for _, id in ipairs(a.add_mods or {}) do
			local mod = item.affixes and item.affixes[id] or fail("There is no mod " .. id .. " for this kind of item")
			for _, line in ipairs(mod) do item.explicitModLines[#item.explicitModLines + 1] = { line = itemLib.applyRange(line, 0.5), modTags = mod.modTags or {} } end
		end
		item:BuildAndParseRaw()
	end
	return describeDraft(item, slot)
end

-- What could go in one place of a draft (a prefix, suffix, socket or corruption), by what it does to the build
function M.item_options(a)
	need()
	local slot, kind, item = slotNamed(a.slot), a.kind, draftItem(a)
	local at, calc = a.index or 1, build.calcsTab:GetMiscCalculator()
	local function measure(it) return pick(calc({ repSlotName = slot.slotName, repItem = it })) end
	local now, rows = measure(item), array({})
	local function row(name, text, it, more)
		local ok, p = pcall(measure, it)
		if not ok then return end
		local r = more or {}
		r.name, r.text, r.dps, r.ehp, r.worse = name, text, p.CombinedDPS or 0, p.TotalEHP or 0, broken(p, pick(build.calcsTab.mainOutput))
		rows[#rows + 1] = r
	end
	if kind == "rune" then
		if at > (item.itemSocketCount or 0) then fail("This item has no socket " .. at) end
		for _, r in ipairs(build.itemsTab:GetValidRunesForItem(item)) do
			local used = 0
			for i = 1, item.itemSocketCount do if i ~= at and item.runes[i] == r.name then used = used + 1 end end
			if r.name ~= NONE and not (r.limit and used >= r.limit) then
				local it = copyOf(item)
				for i = 1, it.itemSocketCount do it.runes[i] = it.runes[i] or NONE end
				it.runes[at] = r.name
				it:UpdateRunes(); it:BuildAndParseRaw()
				row(r.name, clean(table.concat(r.lines, " / ")), it, { id = r.name, level = r.req, limit = r.limit })
			end
		end
	elseif kind == "corruption" then
		local have = {}
		for i, c in ipairs(corruptedWith(item)) do if i ~= at and c.id then have[#have + 1] = c.id end end
		local taken = {}
		for _, id in ipairs(have) do taken[build.data.itemMods.Corruption[id].group] = true end
		for id, mod in pairs(corruptions(item)) do
			if not taken[mod.group] then
				local it, ids = copyOf(item), { id }
				for _, h in ipairs(have) do ids[#ids + 1] = h end
				setCorruptions(it, ids)
				row(modText(mod), nil, it, { id = id, level = mod.level })
			end
		end
	elseif kind == "prefix" or kind == "suffix" or kind == "mod" then
		if kind == "mod" and item.crafted or kind ~= "mod" and not item.crafted then fail(item.crafted and "Choose prefix or suffix" or "Choose mod: this item was not made here") end
		if not item.affixes then fail("PoB has no mods for this kind of item") end
		local list, groups, tags = kind == "prefix" and "prefixes" or "suffixes", {}, {}
		if kind ~= "mod" then
			if at < 1 or at > limitOf(item, list) then fail("This item takes " .. limitOf(item, list) .. " " .. list) end
			for _, l in ipairs({ "prefixes", "suffixes" }) do
				for i = 1, limitOf(item, l) do
					local mod = (l ~= list or i ~= at) and item.affixes[item[l][i] and item[l][i].modId]
					if mod then groups[mod.group] = true; for _, t in ipairs(mod.tags or {}) do tags[t] = true end end
				end
			end
		end
		-- One row for each kind of mod, tried with the best tier this character's level can wear, at a middle roll
		local found, there = {}, {}
		local function shape(line) return (clean(line):gsub("%(%-?[%d%.]+%-%-?[%d%.]+%)", "#"):gsub("%d[%d%.]*", "#")) end
		if kind == "mod" then for _, l in ipairs(item.explicitModLines) do there[shape(l.line)] = true end end
		for id, mod in pairs(item.affixes) do
			if (kind == "mod" and (mod.type == "Prefix" or mod.type == "Suffix") or mod.type:lower() == kind) and not groups[mod.group] and not (#mod == 1 and there[shape(mod[1])]) and item:GetModSpawnWeight(mod, tags) > 0 then
				local key = mod.type .. ":" .. tostring(mod.group) .. ":" .. table.concat(mod.statOrder or {}, ",")
				local wear, old = math.floor(mod.level * 0.8) <= build.characterLevel, found[key]
				if not old or (wear and not old.wear) or (wear == old.wear and (wear and mod.level > old.mod.level or not wear and mod.level < old.mod.level)) or (wear == old.wear and mod.level == old.mod.level and id > old.id) then found[key] = { id = id, mod = mod, wear = wear } end
			end
		end
		for _, f in pairs(found) do
			local it = copyOf(item)
			if kind == "mod" then
				for _, line in ipairs(f.mod) do it.explicitModLines[#it.explicitModLines + 1] = { line = itemLib.applyRange(line, 0.5), modTags = f.mod.modTags or {} } end
				it:BuildAndParseRaw()
			else
				it[list][at] = { modId = f.id, range = 0.5 }
				it:Craft()
			end
			row(modText(f.mod), nil, it, { id = f.id, level = math.floor(f.mod.level * 0.8), affix = f.mod.type })
		end
	else fail("kind is prefix, suffix, mod, rune or corruption") end
	local by, second = a.goal == "ehp" and "ehp" or "dps", a.goal == "ehp" and "dps" or "ehp"
	table.sort(rows, function(x, y)
		if x[by] ~= y[by] then return x[by] > y[by] end
		if x[second] ~= y[second] then return x[second] > y[second] end
		return x.name < y.name
	end)
	return { slot = a.slot, kind = kind, index = at, dps = now.CombinedDPS or 0, ehp = now.TotalEHP or 0, total = #rows, results = rows }
end

function M.item_bases(a)
	need()
	local slot, out, seen = slotNamed(a.slot), array({}), {}
	for kind, list in pairs(build.data.itemBaseLists) do
		for _, b in ipairs(list) do
			local try = { base = b.base, type = b.base.type, baseName = b.name, name = b.name, rarity = "RARE" }
			local ok, fine = pcall(build.itemsTab.IsItemValidForSlot, build.itemsTab, try, slot.slotName)
			if ok and fine and not seen[b.name] then seen[b.name] = true; out[#out + 1] = { name = b.name, kind = kind, type = b.base.type, level = b.base.req and b.base.req.level or 0 } end
		end
	end
	table.sort(out, function(x, y) if x.kind ~= y.kind then return x.kind < y.kind end if x.level ~= y.level then return x.level > y.level end return x.name < y.name end)
	return out
end
function M.level(a)
	return change(function() build.characterLevel = math.max(1, math.min(100, math.floor(tonumber(a.level) or 1))); build.characterLevelAutoMode = false end)
end
M.describe = { groups = describeGroups, items = describeItems, sets = describeSets }

function M.version() return { pob = launch.versionNumber } end

function Studio_call(fn, args)
	local ok, res = xpcall(function() return (M[fn] or fail("Unknown function " .. tostring(fn)))(json.decode(args) or {}) end, function(e)
		return type(e) == "string" and e:match("^[%w_/\\. ]+%.lua:%d+") and debug.traceback(e) or tostring(e)
	end)
	return json.encode(ok and { ok = true, result = res } or { ok = false, error = tostring(res) })
end
