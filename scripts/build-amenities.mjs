// Food, coffee, convenience stores and pharmacies along the Strip and around the convention centre,
// from OpenStreetMap (Overpass API, free). Public data only: a fixed box over the whole area,
// nothing about who goes where. Output: public/map/amenities.json
// Run: node scripts/build-amenities.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const base = JSON.parse(readFileSync(join(here, "..", "public", "map", "base.json"), "utf8"));
const { lon0, lat0, kx, ky } = base.mapo;

// South of Tropicana Ave to north of Sahara Ave, I-15 to Paradise Rd.
const BOX = "36.095,-115.185,36.150,-115.140";
const KINDS = {
  restaurant: "food",
  fast_food: "food",
  food_court: "food",
  cafe: "cafe",
  convenience: "shop",
  supermarket: "shop",
  pharmacy: "pharmacy",
  chemist: "pharmacy",
};
const q = `[out:json][timeout:60];
(
  nwr["amenity"~"^(restaurant|fast_food|food_court|cafe|pharmacy)$"](${BOX});
  nwr["shop"~"^(convenience|supermarket|chemist)$"](${BOX});
);
out center tags;`;

// Public Overpass servers are busy at times: try the main one, then two community mirrors.
const SERVERS = ["https://overpass.private.coffee/api/interpreter", "https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"];
// The raw answer is kept next to the private seed, so rules can be re-run without asking again (--cached).
const CACHE = join(here, "..", "..", "private", "osm-amenities-raw.json");
let j;
if (process.argv.includes("--cached")) j = JSON.parse(readFileSync(CACHE, "utf8"));
for (const url of j ? [] : SERVERS) {
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "ces2027-amenities-builder" },
      body: "data=" + encodeURIComponent(q),
    });
    const text = await r.text();
    if (r.ok && text.startsWith("{")) {
      j = JSON.parse(text);
      writeFileSync(CACHE, text);
      break;
    }
    console.log(url, r.status, text.slice(0, 80));
  } catch (e) {
    console.log(url, e.message);
  }
}
if (!j) throw new Error("no Overpass server answered");

// Food type (Korean) and a signature dish, from the OSM cuisine tag, the brand, or words in the name.
// [category, dish]. Categories: 한식 중식 일식 아시안 양식 멕시칸 패스트푸드 카페·디저트 뷔페 푸드코트 기타.
const CUISINE = {
  korean: ["한식", "고기구이·비빔밥"], chinese: ["중식", "볶음면·딤섬"], dim_sum: ["중식", "딤섬"], cantonese: ["중식", "딤섬"],
  japanese: ["일식", "스시·라멘"], sushi: ["일식", "스시"], ramen: ["일식", "라멘"], teppanyaki: ["일식", "철판구이"],
  thai: ["아시안", "팟타이"], vietnamese: ["아시안", "쌀국수"], pho: ["아시안", "쌀국수"], indian: ["아시안", "커리"], asian: ["아시안", "볶음밥·면"],
  filipino: ["아시안", "아시아 가정식"], hawaiian: ["아시안", "포케"], poke: ["아시안", "포케"],
  italian: ["양식", "파스타·피자"], pizza: ["양식", "피자"], french: ["양식", "프렌치 코스"], steak_house: ["양식", "스테이크"], steak: ["양식", "스테이크"],
  american: ["양식", "버거·스테이크"], seafood: ["양식", "해산물"], mediterranean: ["양식", "지중해식"], greek: ["양식", "기로스"], bbq: ["양식", "바비큐"],
  barbecue: ["양식", "바비큐"], breakfast: ["양식", "브런치"], brunch: ["양식", "브런치"], diner: ["양식", "브런치·버거"], spanish: ["양식", "타파스"],
  mexican: ["멕시칸", "타코·부리토"], tex_mex: ["멕시칸", "타코·부리토"], latin_american: ["멕시칸", "남미 요리"], cuban: ["멕시칸", "쿠바 샌드위치"],
  burger: ["패스트푸드", "버거"], chicken: ["패스트푸드", "치킨"], wings: ["패스트푸드", "치킨윙"], sandwich: ["패스트푸드", "샌드위치"], hot_dog: ["패스트푸드", "핫도그"],
  fried_chicken: ["패스트푸드", "치킨"], bagel: ["카페·디저트", "베이글"], donut: ["카페·디저트", "도넛"], coffee_shop: ["카페·디저트", "커피"], ice_cream: ["카페·디저트", "아이스크림"],
  dessert: ["카페·디저트", "디저트"], cake: ["카페·디저트", "케이크"], crepe: ["카페·디저트", "크레페"], juice: ["카페·디저트", "주스"], bubble_tea: ["카페·디저트", "버블티"],
  buffet: ["뷔페", "뷔페"], salad: ["양식", "샐러드"],
};
const BRAND = [
  [/starbucks/i, "카페·디저트", "커피"], [/dunkin/i, "카페·디저트", "도넛·커피"], [/krispy/i, "카페·디저트", "도넛"], [/coffee bean/i, "카페·디저트", "커피"],
  [/mcdonald/i, "패스트푸드", "버거"], [/burger king/i, "패스트푸드", "와퍼"], [/wendy/i, "패스트푸드", "버거"], [/in-n-out/i, "패스트푸드", "버거"],
  [/shake shack/i, "패스트푸드", "버거"], [/jack in the box/i, "패스트푸드", "버거"], [/five guys/i, "패스트푸드", "버거"], [/smashburger/i, "패스트푸드", "버거"],
  [/subway/i, "패스트푸드", "샌드위치"], [/jersey mike/i, "패스트푸드", "샌드위치"], [/earl of sandwich/i, "패스트푸드", "샌드위치"], [/panera/i, "패스트푸드", "샌드위치·수프"],
  [/taco bell/i, "멕시칸", "타코"], [/chipotle/i, "멕시칸", "부리토"], [/del taco/i, "멕시칸", "타코"], [/panda express/i, "중식", "오렌지 치킨"],
  [/p\.?f\.? chang/i, "중식", "중식 요리"], [/din tai fung/i, "중식", "샤오룽바오"], [/popeyes|kfc|raising cane|chick-fil-a/i, "패스트푸드", "치킨"],
  [/wingstop/i, "패스트푸드", "치킨윙"], [/pizza hut|domino|papa john|little caesars|pizza/i, "양식", "피자"], [/nathan/i, "패스트푸드", "핫도그"],
  [/denny|ihop|hash house|egg ?slut|eggworks|egg works/i, "양식", "브런치"], [/cheesecake factory/i, "양식", "파스타·치즈케이크"],
  [/benihana/i, "일식", "철판구이"], [/nobu|sushi/i, "일식", "스시"], [/ichiran|ramen/i, "일식", "라멘"], [/pho\b/i, "아시안", "쌀국수"],
  [/steak/i, "양식", "스테이크"], [/burger/i, "패스트푸드", "버거"], [/taco|burrito|cantina|mexican/i, "멕시칸", "타코·부리토"],
  [/bbq|barbecue/i, "양식", "바비큐"], [/buffet/i, "뷔페", "뷔페"], [/bagel/i, "카페·디저트", "베이글"], [/donut|doughnut/i, "카페·디저트", "도넛"],
  [/cafe|café|coffee|espresso/i, "카페·디저트", "커피"], [/gelato|ice cream|creamery/i, "카페·디저트", "아이스크림"], [/noodle|wok/i, "아시안", "면 요리"],
  [/korean|seoul|k-bbq/i, "한식", "고기구이·비빔밥"], [/chinese|dragon|panda/i, "중식", "중식 요리"], [/italian|trattoria|pasta/i, "양식", "파스타"],
  [/sandwich|deli|sub\b/i, "패스트푸드", "샌드위치"], [/chicken|wing/i, "패스트푸드", "치킨"], [/oyster|fish|seafood|crab|lobster/i, "양식", "해산물"],
];
// Well-known places near the venues whose OSM entry has no cuisine tag.
const NAMED = [
  [/food hall|food court|eataly|avenue shops/i, "푸드코트", "여러 가게 중 고르기"], [/800 degrees/i, "양식", "화덕 피자"], [/bahama breeze/i, "양식", "카리브식 해산물"],
  [/bouchon|mon ami gabi|robuchon|pierre gagnaire|payard/i, "양식", "프렌치"], [/brera|buca d|buddy v|rao's|toscano/i, "양식", "파스타"],
  [/sports bar|pub\b|tilted kilt|pbr|tommy rocker|brooklyn bowl|dick's last|toby keith|guy fieri|pool grille|emmitt/i, "양식", "버거·펍 음식"],
  [/canonita|chica|cabaña|cabana|nacho daddy/i, "멕시칸", "타코·나초"], [/gilley|international smoke/i, "양식", "바비큐"],
  [/burgr/i, "양식", "버거"], [/hell.s kitchen/i, "양식", "비프 웰링턴"], [/hofbr/i, "양식", "독일식 소시지"], [/india/i, "아시안", "커리"],
  [/mott 32|mr chow/i, "중식", "베이징 덕"], [/wakuda/i, "일식", "스시·일식 코스"], [/wolfgang puck/i, "양식", "피자·스테이크"], [/yardbird/i, "양식", "프라이드치킨"],
  [/zoi|miznon/i, "양식", "지중해식"], [/milos/i, "양식", "그리스식 해산물"], [/macaron/i, "카페·디저트", "마카롱"], [/frozen yogurt|yogurt/i, "카페·디저트", "프로즌 요거트"],
  [/green crush/i, "카페·디저트", "주스"], [/papaya king/i, "패스트푸드", "핫도그"], [/diner/i, "양식", "브런치"], [/crossroads/i, "양식", "채식 요리"],
  [/heartland grill|the palm/i, "양식", "스테이크"], [/firefly/i, "양식", "타파스"], [/marakesh/i, "기타", "모로코 요리"], [/nigerian/i, "기타", "나이지리아 요리"],
];
const SHOP = [
  [/7-eleven|7 eleven/i, "편의점"], [/cvs/i, "약국·편의점"], [/walgreens/i, "약국·편의점"], [/abc stores?/i, "편의점·기념품"], [/target|walmart|smith/i, "마트"],
];
function foodOf(t, name) {
  for (const c of String(t.cuisine ?? "").toLowerCase().split(/[;,]/).map((x) => x.trim())) if (CUISINE[c]) return CUISINE[c];
  for (const [re, cat, dish] of NAMED) if (re.test(name)) return [cat, dish];
  for (const [re, cat, dish] of BRAND) if (re.test(name) || re.test(t.brand ?? "")) return [cat, dish];
  if (t.amenity === "cafe") return ["카페·디저트", "커피"];
  if (t.amenity === "fast_food") return ["패스트푸드", "간단한 식사"];
  return ["기타", ""];
}

const out = [];
for (const e of j.elements) {
  const t = e.tags ?? {};
  const name = t.name || t.brand || t["name:ko"];
  if (!name) continue;
  const kind = KINDS[t.amenity] ?? KINDS[t.shop];
  if (!kind) continue;
  const lat = e.lat ?? e.center?.lat;
  const lon = e.lon ?? e.center?.lon;
  if (lat == null || lon == null) continue;
  const x = Math.round((lon - lon0) * kx);
  const y = Math.round((lat0 - lat) * ky);
  let cat = "", dish = "";
  if (kind === "food" || kind === "cafe") [cat, dish] = foodOf(t, name);
  else if (kind === "shop") cat = SHOP.find(([re]) => re.test(name))?.[1] ?? (t.shop === "supermarket" ? "마트" : "편의점");
  else cat = "약국";
  // [kind, name, x, y, category, signature dish, opening_hours, lat, lon]
  out.push([kind, name, x, y, cat, dish, t.opening_hours ?? "", Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6]);
}
out.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
writeFileSync(join(here, "..", "public", "map", "amenities.json"), JSON.stringify({ source: "© OpenStreetMap contributors (ODbL)", at: new Date().toISOString().slice(0, 10), list: out }));
const count = out.reduce((m, a) => ((m[a[4]] = (m[a[4]] ?? 0) + 1), m), {});
console.log("amenities", out.length, count);
