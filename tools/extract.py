"""Extract production data and art from a local Against the Storm install.

    uv run --with UnityPy==1.25.4 --with TypeTreeGeneratorAPI==0.0.10 tools/extract.py "<game folder>"

Reads the game files only; writes data/game.json and assets/ in this repository.
"""
import colorsys
import glob
import json
import os
import re
import struct
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import UnityPy
from PIL import Image
from UnityPy.helpers.TypeTreeGenerator import TypeTreeGenerator

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICON_SIZE = 96

BUILDINGS = {
    "WorkshopModel": "workshop", "BlightPostModel": "workshop", "CampModel": "camp",
    "GathererHutModel": "camp", "FishingHutModel": "camp", "FarmModel": "farm", "MineModel": "mine",
    "RainCatcherModel": "water", "ExtractorModel": "water", "InstitutionModel": "service",
}
MODELS = set(BUILDINGS) | set(
    "WorkshopRecipeModel CampRecipeModel GathererHutRecipeModel FishingHutRecipeModel FarmRecipeModel "
    "MineRecipeModel RainCatcherRecipeModel InstitutionRecipeModel RecipeGradeModel BuildingCategoryModel "
    "BuildingTagModel BuildingRainpunkModel GoodModel GoodCategoryModel WaterModel NaturalResourceModel "
    "ResourceDepositModel DepositsContainer SpawnDepositOnDeathEffectModel LakeModel OreModel NeedModel NeedCategoryModel GoodPresentationModel HousePresentationModel "
    "ResolveEffectModel".split())
CATEGORY_KEYS = {
    "Food": "food", "Building Materials": "building", "Consumable Items": "consumable",
    "Crafting Resources": "crafting", "Trade Goods": "trade", "Fuel & Exploration": "fuel",
}
# Not a building trait: it applies wherever enough Foxes work together.
CONDITIONAL_TAGS = {"FoxesCooperation": "Comfortable in any building where 3 or more Foxes work together."}
# Lists of deposits for maps nobody can settle on: the capital, which uses the default list, and the tutorials.
NOT_PLAYED = re.compile(r"(Default|Tutorial \w+) Glades Deposits")
SEASONS = ["Drizzle", "Clearance", "Storm"]  # the order of the game's Season
DLC = {1: "Keepers of the Stone", 2: "Nightwatchers"}

# name on disk -> sprite path id is looked up by sprite name, so patches that shuffle ids do not matter
UI = {
    "panel-side": "Popup_RightPanel_BG", "tex-green": "BG_Green_03", "tex-black": "BG_Black_01",
    "tab": "Popup_TabPanel", "section": "Popup_SeperationBGPattern", "recipe": "Popup_ProductionPanelBG",
    "leather": "Skin BG Small 3", "slot": "FRAME_Tex_Square_Big_1", "slot-empty": "FRAME_Tex_Square_Small_BG_1",
    "swap": "FRAME_Swap", "circle": "FRAME_Circle_Thick BG", "highlight": "Popup_Highlight",
    "highlight-circle": "Popup_Highlight_Circle", "btn": "Button_Default", "btn-hover": "Button Default MouseOver",
    "btn-down": "Button Default Pressed", "btn-gray": "Button_Gray", "btn-green": "Button_Green",
    "arrow-left": "HUD_Button_Arrow_Left", "arrow-right": "HUD_Button_Arrow_Right",
    "arrow-up": "HUD_Button_Arrow_UP", "arrow-down": "HUD_Button_Arrow_Down", "close": "Popup_Icon_CloseButton",
    "input": "HUD_InputField", "tooltip": "Popup_Tooltips BG", "window": "Popup_BG_Big8",
    "frame-wood": "Popup_Frame_Wood3", "box": "Popup_Seperation0", "box-dark": "Popup_Seperation0_95Alpha",
    "name-plate": "HUD_BG for text", "marker-blue": "Popup_Marker_Blue", "marker-green": "Popup_Marker_Green",
    "marker-magenta": "Popup_Marker_Magneta", "marker-white": "Popup_Marker_White", "scroll-thumb": "Popup_Scrollbar_Vertical",
    "scroll-track": "Popup_ScrollbarBG_Vertical", "star-0": "Grade_0_TEXT", "star-1": "Grade_1_TEXT",
    "star-2": "Grade_2_TEXT", "star-3": "Grade_3", "info": "Hud_Info", "magnifier": "Popup_Magnifer Icon 2x",
    "tab-goods": "HUD_Tab_storage_icon", "tab-recipes": "Icons_Recipes", "tab-species": "HUD_Icon_Villigers",
    "circle-button": "HUD_Checkmark_BG 1",
}


TEXTURES = {"tex-green", "tex-black", "leather"}  # noisy and opaque: lossy is fine
ELSEWHERE = {"storm": ("sharedassets4.assets", "Sprite", "Intro_BG"), "cursor": ("globalgamemanagers.assets", "Texture2D", "Default Cursor")}


def plain(text):
    """Tag names carry an inline icon: 'Farming (<sprite name="farming">)'."""
    return re.sub(r"\s*\(?<[^>]*>\)?", "", text.replace("\xa0", " ")).strip()


def describe(text):
    """Drops sentences the game fills in at runtime, such as 'Liked by: {2}.'"""
    return re.sub(r"[^.]*\{\d\}[^.]*\.", "", plain(text)).strip()


def tint(image):
    """The icon's main color: the most common hue, counting vivid pixels more."""
    hues = [[0, 0, 0, 0] for _ in range(24)]
    small = image.convert("RGBA").resize((40, 40))
    for r, g, b, a in small.get_flattened_data() if hasattr(small, "get_flattened_data") else small.getdata():
        hue, saturation, value = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        weight = a / 255 * value * (0.03 + saturation ** 2)
        for total, part in ((hues[int(hue * 24) % 24], 1), (hues[int(hue * 24 + 1) % 24], 0.5), (hues[int(hue * 24 - 1) % 24], 0.5)):
            for i, x in enumerate((r, g, b, 1)):
                total[i] += x * weight * part
    r, g, b, weight = max(hues, key=lambda h: h[3])
    return "#%02x%02x%02x" % tuple(round(x / weight) for x in (r, g, b))


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower().replace("'", "")).strip("-")


def num(x):
    x = round(x, 3)
    return int(x) if x == int(x) else x


class Game:
    def __init__(self, folder):
        self.data = os.path.join(folder, "Against the Storm_Data")
        self.gen = TypeTreeGenerator("2021.3.45f2")
        for dll in glob.glob(os.path.join(self.data, "Managed", "*.dll")):
            with open(dll, "rb") as f:
                blob = f.read()
            if b"BSJB" not in blob:  # native library, no .NET metadata
                continue
            self.gen.load_dll(blob)
        scripts = {o.path_id: o.read().m_ClassName for o in self.load("globalgamemanagers.assets") if o.type.name == "MonoScript"}
        self.text = json.loads(next(o.read().m_Script for o in self.load("resources.assets")
                                    if o.type.name == "TextAsset" and o.peek_name() == "en"))
        env = UnityPy.load(os.path.join(self.data, "sharedassets0.assets"))
        env.typetree_generator = self.gen
        self.file = next(iter(env.files.values()))
        self.m, self.by, self.races, self.sprites = {}, defaultdict(list), [], {}
        for pid, o in self.file.objects.items():
            if o.type.name == "Sprite":
                self.sprites.setdefault(o.peek_name(), pid)
            if o.type.name != "MonoBehaviour":
                continue
            cls = scripts.get(self.file.script_types[o.serialized_type.script_type_index].local_identifier_in_file)
            if cls == "RaceModel":
                self.races.append(o)
            elif cls in MODELS:
                tree = o.read_typetree()
                tree["_id"], tree["_class"] = pid, cls
                self.m[pid] = tree
                self.by[cls].append(tree)

    def load(self, name):
        return next(iter(UnityPy.load(os.path.join(self.data, name)).files.values())).objects.values()

    def get(self, ptr):
        return self.m.get(ptr["m_PathID"])

    def t(self, loca):
        return self.text.get(loca["key"], "").strip() if loca and loca.get("key") else ""

    def sprite(self, pid):
        return self.file.objects[pid].read().image.convert("RGBA")


def is_trait(game, tag):
    return bool(tag["visible"] and game.t(tag["displayName"])) and tag["m_Name"] not in CONDITIONAL_TAGS


def read_race(game, obj):
    """RaceModel embeds an input binding the type generator cannot read, so read around it.

    Everything up to `order` parses with a truncated type tree. The needs array and the
    specialization tags are then found by the objects their pointers lead to.
    """
    raw = obj.get_raw_data()
    node = obj._get_typetree_node(None)
    keep = [n.m_Name for n in node.m_Children].index("order") + 1
    node.m_Children = node.m_Children[:keep]  # the generator caches the node, so this is a no-op the second time
    tree = obj.read_typetree(node, check_read=False)

    def pointers(offset, count):
        return [struct.unpack_from("<iq", raw, offset + 12 * i) for i in range(count)]

    needs, end = [], 0
    for at in range(0, len(raw) - 4, 4):
        count = struct.unpack_from("<i", raw, at)[0]
        if len(needs) < count <= 30 and at + 4 + 12 * count <= len(raw):
            found = [game.m.get(p) for f, p in pointers(at + 4, count) if f == 0]
            if len(found) == count and all(x and x["_class"] == "NeedModel" for x in found):
                needs, end = found, at + 4 + 12 * count
    tags = []
    for at in range(end, len(raw) - 12, 4):
        f, p = struct.unpack_from("<iq", raw, at)
        hit = game.m.get(p) if f == 0 else None
        if hit and hit["_class"] == "BuildingTagModel" and hit not in tags:
            tags.append(hit)
    return tree, needs, tags


def main(folder):
    g = Game(folder)
    icons = defaultdict(dict)  # folder -> slug -> sprite id
    out = {"goods": [], "buildings": [], "species": [], "deposits": [], "needs": []}
    good_id = {}
    for good in g.by["GoodModel"]:
        name = g.t(good["displayName"])
        if good["isActive"] and name and not re.match(r"_|TEMP", good["m_Name"]) and "tutorial" not in good["m_Name"]:
            good_id[good["_id"]] = slug(name)
    ref = lambda r: good_id.get(r["good"]["m_PathID"])
    stars = lambda r: g.get(r["grade"])["level"]

    def slots(recipe):
        return [[{"good": ref(x), "amount": x["amount"]} for x in s["goods"]] for s in recipe["requiredGoods"]]

    needs = {}
    for need in g.by["NeedModel"]:
        category = g.get(need["category"])
        good = good_id.get(need["referenceGood"]["m_PathID"])
        needs[need["_id"]] = {"name": need["m_Name"], "model": need, "category": category["m_Name"] if category else "", "good": good}

    # ---- buildings -------------------------------------------------------
    service_good, built = {}, defaultdict(list)
    for cls, kind in BUILDINGS.items():
        for b in g.by[cls]:
            name = g.t(b["displayName"])
            if not (b["isActive"] and b["isInShop"] and name) or b["hideInWiki"]:
                continue
            entry = {"id": slug(name), "name": name, "kind": kind, "group": g.get(b["category"])["m_Name"],
                     "workers": len(b["workplaces"]), "cost": [{"good": ref(x), "amount": x["amount"]} for x in b["requiredGoods"]]}
            if b["dlc"] in DLC:
                entry["dlc"] = DLC[b["dlc"]]
            rainpunk = g.get(b["rainpunk"]) if "rainpunk" in b else None
            if rainpunk:
                entry["engineWater"] = good_id[g.get(rainpunk["water"])["good"]["m_PathID"]]
            tags = [t for t in map(g.get, b["tags"]) if t and is_trait(g, t)]
            if tags:
                entry["tags"] = [plain(g.t(t["displayName"])) for t in tags]
            recipes = []
            for r in map(g.get, b.get("recipes", [])):
                c = r["_class"]
                if c == "WorkshopRecipeModel":
                    recipes.append({"good": ref(r["producedGood"]), "amount": r["producedGood"]["amount"],
                                    "time": num(r["productionTime"]), "stars": stars(r), "slots": slots(r)})
                elif c == "InstitutionRecipeModel":
                    good = ref(r["requiredGoods"]["goods"][0]) if r["requiredGoods"]["goods"] else None
                    service_good[r["servedNeed"]["m_PathID"]] = good
                    recipes.append({"need": r["servedNeed"]["m_PathID"], "good": good, "consumed": bool(r["isGoodConsumed"]), "stars": stars(r)})
                elif c == "RainCatcherRecipeModel":
                    recipes.append({"good": good_id[g.get(r["water"])["good"]["m_PathID"]], "amount": r["amount"], "time": num(r["productionTime"]),
                                    "stars": stars(r), "only": f"in {SEASONS[len(recipes)]}"})  # one recipe per season
                elif c == "FarmRecipeModel":
                    recipes.append({"good": ref(r["producedGood"]), "amount": r["producedGood"]["amount"], "stars": stars(r),
                                    "plant": num(r["plantingTime"]), "harvest": num(r["harvestTime"])})
                else:
                    made = r.get("refGood") or r["producedGood"]
                    entry_r = {"good": ref(made), "amount": made["amount"], "time": num(r["productionTime"]), "stars": stars(r)}
                    extra = [{"good": ref(x), "amount": x["amount"], "chance": num(x["chance"])} for x in r.get("extraProduction", [])]
                    recipes.append({**entry_r, **({"extra": extra} if extra else {})})
            if cls == "ExtractorModel":
                recipes = [{"good": good_id[w["good"]["m_PathID"]], "amount": b["producedAmount"],
                            "time": num(b["productionTime"]), "only": "from its geyser"} for w in g.by["WaterModel"]]
            entry["recipes"] = recipes
            out["buildings"].append(entry)
            built[cls].append(entry)
            icons["buildings"][entry["id"]] = b["icon"]["m_PathID"]

    # ---- needs and species -------------------------------------------------
    need_id = {}
    for pid, n in needs.items():
        model = n["model"]
        presentation = g.get(model["presentation"])
        effect = g.get(model["effect"])
        good = n["good"] or service_good.get(pid)
        if not good:
            continue  # housing
        name = g.t(effect["displayName"]) if effect and "displayName" in effect else n["name"]
        need_id[pid] = slug(name or n["name"])
        out["needs"].append({"id": need_id[pid], "name": name or n["name"], "good": good, "service": bool(model["requiresInstitution"])})
        icon = presentation["overrideIcon"]["m_PathID"] if presentation else 0
        icon = icon or (effect or {}).get("icon", {}).get("m_PathID", 0)
        if icon and model["requiresInstitution"]:
            icons["needs"][need_id[pid]] = icon
    for b in out["buildings"]:
        for r in b["recipes"]:
            if "need" in r:
                r["need"] = need_id[r["need"]]
    for obj in g.races:
        tree, wanted, tags = read_race(g, obj)
        if not tree["isActive"]:
            continue
        entry = {"id": slug(g.t(tree["displayName"])), "name": g.t(tree["pluralName"]) or g.t(tree["displayName"]), "order": tree["order"],
                 "needs": [need_id[n["_id"]] for n in wanted if n["_id"] in need_id],
                 "specializations": [plain(g.t(t["displayName"])) for t in tags if is_trait(g, t)]}
        for t in tags:
            if t["m_Name"] in CONDITIONAL_TAGS:
                entry["note"] = CONDITIONAL_TAGS[t["m_Name"]]
        if tree["dlc"] in DLC:
            entry["dlc"] = DLC[tree["dlc"]]
        out["species"].append(entry)
        icons["species"][entry["id"]] = (tree["roundIcon"]["m_PathID"] or tree["icon"]["m_PathID"])

    # ---- what can be harvested, what else it may drop, and which buildings harvest it ----
    played = {c["deposit"]["m_PathID"] for x in g.by["DepositsContainer"] if not NOT_PLAYED.match(x["m_Name"]) for level in x["levels"] for c in level["chances"]}
    modifiers = {e["deposit"]["m_PathID"]: re.sub(r"^\[Mod\] (.*?) - .*", r"\1", e["m_Name"]) for e in g.by["SpawnDepositOnDeathEffectModel"]}  # part of a map modifier
    seen = {}
    for cls, kind, harvesters in [("ResourceDepositModel", "deposit", "GathererHutModel"), ("NaturalResourceModel", "tree", "CampModel"),
                                  ("LakeModel", "lake", "FishingHutModel"), ("OreModel", "ore", "MineModel")]:
        for d in g.by[cls]:
            name, main_good = g.t(d["displayName"]), ref(d["refGood" if kind == "ore" else "production"])
            if not name or not main_good or not d.get("isActive", 1):
                continue
            if kind in ("deposit", "lake") and d["_id"] not in played and d["_id"] not in modifiers:
                continue
            amount = d["refGood" if kind == "ore" else "production"]["amount"]
            if kind == "tree":  # some trees are not made of wood
                for b in built[harvesters]:
                    if all(r["good"] != main_good for r in b["recipes"]):
                        b["recipes"].append({**b["recipes"][0], "good": main_good, "amount": amount, "only": f"from {name}s"})
            grade = g.get(d["minGradeToCollect"]) if "minGradeToCollect" in d else None
            level = grade["level"] if grade else 0
            by = [b["id"] for b in built[harvesters] if kind == "tree" or any(r["good"] == main_good and r["stars"] >= level for r in b["recipes"])]
            extra = d["displayExtraProducts" if kind == "ore" else "extraProduction"]
            entry = {"name": name, "kind": kind, "good": main_good, "amount": amount, "by": by,
                     **({"only": modifiers[d["_id"]]} if d["_id"] in modifiers else {}),
                     "extra": [{"good": ref(x), "amount": x["amount"], "chance": num(x["chance"])} for x in extra if ref(x)]}
            charges = seen.setdefault(json.dumps(entry, sort_keys=True), (entry, set()))[1]
            charges.update([d["charges"]] if "charges" in d else [])
    out["deposits"] = [{**e, "charges": sorted(c)} for e, c in seen.values()]
    for b in built["FishingHutModel"]:  # the pond decides how much a catch is
        for r in b["recipes"]:
            catches = [d["amount"] for d in out["deposits"] if d["good"] == r["good"] and b["id"] in d["by"]]
            r["amount"] = min(catches)
            if max(catches) > r["amount"]:
                r["most"] = max(catches)

    # ---- goods: only those that take part in production ---------------------------
    used = {x["good"] for b in out["buildings"] for r in b["recipes"] for x in [r, *r.get("extra", []), *(i for s in r.get("slots", []) for i in s)]}
    for d in out["deposits"]:  # deposits can also hold trinkets that no building makes or uses
        d["extra"] = [x for x in d["extra"] if x["good"] in used]
    skipped = []
    for good in g.by["GoodModel"]:
        gid = good_id.get(good["_id"])
        if gid not in used:
            skipped.append(good["m_Name"])
            continue
        entry = {"id": gid, "name": g.t(good["displayName"]), "category": CATEGORY_KEYS[g.t(g.get(good["category"])["displayName"])],
                 "order": good["order"], "text": describe(g.t(good["shortDescription"]) or g.t(good["description"]))}
        if good["canBeBurned"]:
            entry["burn"] = num(good["burningTime"])
        out["goods"].append(entry)
        icons["goods"][gid] = good["icon"]["m_PathID"]
    out["goods"].sort(key=lambda x: (x["category"], x["order"], x["name"]))
    out["buildings"].sort(key=lambda x: x["name"])
    out["species"].sort(key=lambda x: (x["order"], x["name"]))
    # Specializations that make workers happier. The others give them a chance of a double yield.
    special = {t for x in out["species"] for t in x["specializations"]}
    out["comfort"] = sorted(special & {plain(g.t(t["displayName"])) for t in g.by["BuildingTagModel"] if "(Comfortable)" in g.t(t["tooltip"])})
    out["deposits"].sort(key=lambda x: x["name"])

    # ---- write -----------------------------------------------------------------------
    with ThreadPoolExecutor() as pool:  # encoding releases the GIL; reading the game files stays on this thread
        jobs = []

        def save(image, kind, name, **options):
            os.makedirs(os.path.join(ROOT, "assets", kind), exist_ok=True)
            jobs.append(pool.submit(image.save, os.path.join(ROOT, "assets", kind, name + ".webp"), **options))

        for kind, entries in icons.items():
            for name, pid in entries.items():
                image = g.sprite(pid)
                image.thumbnail((ICON_SIZE, ICON_SIZE))
                if kind == "goods":
                    next(x for x in out["goods"] if x["id"] == name)["tint"] = tint(image)
                save(image, kind, name, quality=88)
        for name, sprite in UI.items():
            save(g.sprite(g.sprites[sprite]), "ui", name, **({"quality": 85} if name in TEXTURES else {"lossless": True}))
        for name, (file, kind, title) in ELSEWHERE.items():
            image = next(o.read().image for o in g.load(file) if o.type.name == kind and o.peek_name() == title)
            if kind == "Sprite":
                save(image.convert("RGB"), "ui", name, quality=80)
            else:  # the cursor: browsers want PNG, and at most 32 pixels
                image.save(os.path.join(ROOT, "assets", "ui", name + "-large.png"))
                image.resize((round(image.width / 1.5), round(image.height / 1.5)), Image.LANCZOS).save(os.path.join(ROOT, "assets", "ui", name + ".png"))
        for job in jobs:
            job.result()
    log = os.path.join(os.environ.get("USERPROFILE", ""), "AppData", "LocalLow", "Eremite Games", "Against the Storm", "Player.log")
    if os.path.exists(log):
        with open(log, encoding="utf8", errors="ignore") as f:
            found = re.search(r"^Version: (\S+)", f.read(200000), re.M)
            out["version"] = found.group(1) if found else None
    os.makedirs(os.path.join(ROOT, "data"), exist_ok=True)
    with open(os.path.join(ROOT, "data", "game.json"), "w", encoding="utf8", newline="\n") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print({k: len(v) for k, v in out.items() if isinstance(v, list)}, "version", out.get("version"))
    print("goods outside production, skipped:", ", ".join(skipped))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
