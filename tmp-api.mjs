// src/lib/menuPdfServer.ts
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";
import QRCode from "qrcode";

// src/lib/menuPrint.ts
var PX_PER_MM = 3.7795275591;
var MEASURE_SLACK = 1.03;
var COLUMN_CAP = 240;
var CARD_MIN = 72;
var MIN_PIECE = 30;
var COLUMNS_PER_PAGE = 4;
var SECTION_GAP = 2.2;
function mm(px) {
  return px / PX_PER_MM * MEASURE_SLACK;
}
function money(value) {
  const rounded = Math.round(Number(value) * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}
function esc(text2) {
  return text2.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function buildMenuSections(bundle) {
  const categories = bundle.categories.filter((row) => row.is_active !== false).map((row) => ({
    id: String(row.id ?? ""),
    name: String(row.name ?? ""),
    nameEn: row.name_en ? String(row.name_en) : null,
    imageUrl: row.image_url ? String(row.image_url) : null,
    sort: Number(row.sort_order ?? 0)
  })).filter((row) => row.id && row.name).sort((a, b) => a.sort - b.sort);
  const rows = bundle.catalog.filter(
    (row) => row.is_active !== false && row.product_is_active !== false
  );
  const sections = [];
  for (const category of categories) {
    const own = rows.filter((row) => String(row.category_id) === category.id).sort(
      (a, b) => Number(a.product_sort_order ?? 0) - Number(b.product_sort_order ?? 0) || Number(a.size_sort_order ?? 0) - Number(b.size_sort_order ?? 0)
    );
    if (!own.length) continue;
    const items = [];
    const seenSub = /* @__PURE__ */ new Set();
    const byProduct = /* @__PURE__ */ new Map();
    let lastSub = null;
    for (const row of own) {
      const sub = row.subcategory_name ? String(row.subcategory_name) : "";
      if (sub !== lastSub) {
        if (sub && !seenSub.has(sub)) {
          seenSub.add(sub);
          items.push({ kind: "sub", text: sub });
        }
        lastSub = sub;
      }
      const id = String(row.product_id);
      let product = byProduct.get(id);
      if (!product) {
        product = {
          name: String(row.product_name ?? ""),
          nameEn: row.product_name_en ? String(row.product_name_en) : null,
          seasonal: Boolean(row.seasonal_price),
          sizes: []
        };
        byProduct.set(id, product);
        items.push({ kind: "product", product });
      }
      const size = String(row.size ?? "");
      product.sizes.push({ label: size === "\u0627\u0644\u0633\u0639\u0631" ? "" : size, price: Number(row.unit_price ?? 0) });
    }
    sections.push({
      id: category.id,
      name: category.name,
      nameEn: category.nameEn,
      imageUrl: category.imageUrl,
      items
    });
  }
  const addons = bundle.addons.filter((row) => row.is_active !== false).map((row) => ({
    name: String(row.name ?? ""),
    nameEn: row.name_en ? String(row.name_en) : null,
    price: Number(row.price ?? 0),
    sort: Number(row.sort_order ?? 0)
  })).filter((row) => row.name).sort((a, b) => a.sort - b.sort);
  if (addons.length) {
    sections.push({
      id: "addons",
      name: "\u0627\u0644\u0625\u0636\u0627\u0641\u0627\u062A",
      nameEn: "Add-ons",
      imageUrl: null,
      isAddons: true,
      items: addons.map((addon) => ({
        kind: "product",
        product: { name: addon.name, nameEn: addon.nameEn, seasonal: false, sizes: [{ label: "", price: addon.price }] }
      }))
    });
  }
  return sections;
}
function countProducts(sections) {
  return sections.reduce(
    (total, section) => section.isAddons ? total : total + section.items.filter((item) => item.kind === "product").length,
    0
  );
}
function chips(product) {
  return product.sizes.map((size, index) => {
    const label = size.label ? `<u>${esc(size.label)}</u>` : "";
    return `<i class="c${Math.min(index, 3)}">${label}<b>${esc(money(size.price))}</b></i>`;
  }).join("");
}
function itemHtml(item, uid) {
  if (item.kind === "sub") return `<div class="subhead" data-h="${esc(uid)}">${esc(item.text)}</div>`;
  const product = item.product;
  const season = product.seasonal ? '<em class="season">\u062D\u0633\u0628 \u0627\u0644\u0645\u0648\u0633\u0645</em>' : "";
  return `<div class="prow" data-h="${esc(uid)}"><div class="pname"><b>${esc(product.name)}${season}</b><span>${esc(product.nameEn ?? "")}</span></div><div class="chips">${chips(product)}</div></div>`;
}
function abs(url, base) {
  if (!url || !base || /^(https?:|data:|blob:)/i.test(url)) return url;
  return url.startsWith("/") ? `${base.replace(/\/$/, "")}${url}` : url;
}
function bandHtml(section, continued, base) {
  const photo = continued ? '<span class="ph"></span>' : section.imageUrl ? `<img src="${esc(abs(section.imageUrl, base))}" alt="">` : "";
  const tail = continued ? '<em class="cont">\u062A\u0643\u0645\u0644\u0629</em>' : "";
  return `<div class="cathead${continued ? " cont" : ""}">${photo}<div class="t"><b>${esc(section.name)}${tail}</b><span>${esc(section.nameEn ?? "")}</span></div></div>`;
}
function sectionBodyHtml(section, items, continued, base) {
  if (section.isAddons) {
    const rows = items.map((item, index) => itemHtml(item, `addons-${index}`)).join("");
    return `<div class="addons"><div class="ah">${esc(section.name)}<span>${esc(
      (section.nameEn ?? "").toUpperCase()
    )}</span></div>${rows}</div>`;
  }
  const body = items.map((item, index) => itemHtml(item, `${section.id}-${index}`)).join("");
  return `<div class="cat">${bandHtml(section, continued, base)}${body}</div>`;
}
function measureHtml(input) {
  const blocks = input.sections.map((section) => {
    if (section.isAddons) {
      const rows = section.items.map((item, index) => itemHtml(item, `addons-${index}`)).join("");
      return `<div class="cat"><div data-h="H-${esc(section.id)}"><div class="addons"><div class="ah">${esc(
        section.name
      )}<span>${esc((section.nameEn ?? "").toUpperCase())}</span></div></div></div>${rows}</div>`;
    }
    const head = `<div data-h="H-${esc(section.id)}">${bandHtml(section, false, input.baseUrl)}</div>`;
    const body = section.items.map((item, index) => itemHtml(item, `${section.id}-${index}`)).join("");
    return `<div class="cat">${head}${body}</div>`;
  }).join("");
  return document_(`<section class="page measure-page"><div class="cols measure-cols">${blocks}</div></section>`, "measure", input.baseUrl);
}
function prepare(sections, heights) {
  return sections.map((section) => {
    const headHeight = mm(heights[`H-${section.id}`] ?? 60);
    const items = section.items.map((item, index) => ({
      item,
      height: mm(heights[section.isAddons ? `addons-${index}` : `${section.id}-${index}`] ?? 40)
    }));
    const body = items.reduce((total, entry) => total + entry.height, 0);
    return { section, headHeight, items, total: headHeight + body + SECTION_GAP };
  });
}
function packPage(queue) {
  const columns = [];
  let column = [];
  let used = 0;
  const remaining = queue.slice();
  const closeColumn = () => {
    if (column.length) columns.push({ blocks: column, used });
    column = [];
    used = 0;
  };
  while (remaining.length && columns.length < COLUMNS_PER_PAGE) {
    const next = remaining[0];
    const space = COLUMN_CAP - used;
    if (!next.items.length) {
      if (next.total <= space || !column.length) {
        column.push({ section: next.section, continued: false, items: [] });
        used += next.total;
        remaining.shift();
        continue;
      }
      closeColumn();
      continue;
    }
    if (next.total <= space) {
      column.push({ section: next.section, continued: false, items: next.items.map((entry) => entry.item) });
      used += next.total;
      remaining.shift();
      continue;
    }
    if (space >= MIN_PIECE && next.total > COLUMN_CAP) {
      const limit = Math.min(space, COLUMN_CAP);
      let best = null;
      let running = next.headHeight;
      for (let index = 0; index < next.items.length; index += 1) {
        running += next.items[index].height;
        const tail = next.headHeight + next.items.slice(index + 1).reduce((total, entry) => total + entry.height, 0) + SECTION_GAP;
        if (running <= limit && running >= MIN_PIECE && tail >= MIN_PIECE) {
          if (!best || running >= best.score) best = { score: running, take: index + 1 };
        }
      }
      if (best) {
        const taken = next.items.slice(0, best.take);
        column.push({
          section: next.section,
          continued: false,
          items: taken.map((entry) => entry.item)
        });
        used += next.headHeight + taken.reduce((total, entry) => total + entry.height, 0) + SECTION_GAP;
        closeColumn();
        const left2 = next.items.slice(best.take);
        remaining[0] = {
          section: next.section,
          headHeight: next.headHeight,
          items: left2,
          total: next.headHeight + left2.reduce((total, entry) => total + entry.height, 0) + SECTION_GAP
        };
        continue;
      }
    }
    if (column.length) {
      closeColumn();
      continue;
    }
    let take = 0;
    let height = next.headHeight;
    while (take < next.items.length && height + next.items[take].height <= COLUMN_CAP) {
      height += next.items[take].height;
      take += 1;
    }
    if (take === 0) take = 1;
    column.push({ section: next.section, continued: false, items: next.items.slice(0, take).map((entry) => entry.item) });
    closeColumn();
    const left = next.items.slice(take);
    if (left.length) {
      remaining[0] = {
        section: next.section,
        headHeight: next.headHeight,
        items: left,
        total: next.headHeight + left.reduce((total, entry) => total + entry.height, 0) + SECTION_GAP
      };
    } else {
      remaining.shift();
    }
  }
  if (column.length) columns.push({ blocks: column, used });
  return { columns, rest: remaining };
}
function layout(sections, heights) {
  const pages = [];
  let queue = prepare(sections, heights);
  let guard = 0;
  while (queue.length && guard < 40) {
    guard += 1;
    const { columns, rest } = packPage(queue);
    if (!columns.length) break;
    const used = columns[columns.length - 1]?.used ?? 0;
    pages.push({ columns, used, card: false });
    queue = rest;
  }
  if (!pages.length) pages.push({ columns: [], used: 0, card: false });
  const first = pages[0];
  if (COLUMN_CAP - first.used >= CARD_MIN) first.card = true;
  else {
    const lastPage = pages[pages.length - 1];
    if (COLUMN_CAP - lastPage.used >= CARD_MIN) lastPage.card = true;
    else if (pages.length === 1) first.card = true;
  }
  return pages;
}
var PIN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#1F7A45" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg>';
var PHONE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="#1F7A45" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 3.5h3.2l1.7 4.3-2.2 1.4a12.4 12.4 0 0 0 5.9 5.9l1.4-2.2 4.3 1.7v3.2a1.6 1.6 0 0 1-1.8 1.6A16.6 16.6 0 0 1 2.9 5.3a1.6 1.6 0 0 1 1.6-1.8z"/></svg>';
function aboutCard(input) {
  const { shop } = input;
  const total = countProducts(input.sections);
  const names = input.sections.filter((section) => !section.isAddons).slice(0, 4).map((section) => section.name);
  const blurb = `${names.join("\u060C ")} \u2014 \u0623\u0643\u062B\u0631 \u0645\u0646 ${total} \u0635\u0646\u0641 \u0639\u0644\u0649 \u0627\u0644\u0645\u0646\u064A\u0648.`;
  const qr = input.qrSvg.replace(/width="[^"]*"/, 'width="100%"').replace(/height="[^"]*"/, 'height="100%"');
  return `<div class="about"><div class="glow"></div><div class="bar"></div><div class="qbox">${qr}</div><div class="cap">\u0627\u0645\u0633\u062D \u0627\u0644\u0643\u0648\u062F \u062A\u0637\u0644\u0628 \u0645\u0646 \u0627\u0644\u0645\u0646\u064A\u0648 \u0623\u0648\u0646\u0644\u0627\u064A\u0646</div><div class="mid"><div class="rule"></div><div class="bt">${esc(shop.nameAr)}</div><div class="desc">${esc(blurb)}</div></div>` + (shop.address || shop.phone ? '<div class="contact">' + (shop.address ? `<div class="line">${PIN_ICON}<span>${esc(shop.address)}</span></div>` : "") + (shop.phone ? `<div class="line">${PHONE_ICON}<span><em>${esc(shop.phone)}</em></span></div>` : "") + "</div>" : "") + "</div>";
}
function headerHtml(input) {
  const { shop } = input;
  const logo = abs(shop.logoUrl || "/platform-logo.png", input.baseUrl);
  return `<div class="head"><img class="logo" src="${esc(logo)}" alt=""><div class="titles"><h1>${esc(shop.nameAr)}</h1>` + (shop.nameEn ? `<div class="en">${esc(shop.nameEn)}</div>` : "") + '</div><div class="meta">' + (shop.phone ? `<div class="tel">${esc(shop.phone)}</div>` : "") + (shop.address ? `<div>${esc(shop.address)}</div>` : "") + "</div></div>";
}
function pageHtml(input, page, index, total) {
  const columns = page.columns.map((column) => {
    const inner = column.blocks.map((block) => sectionBodyHtml(block.section, block.items, block.continued, input.baseUrl)).join("");
    return `<div class="col">${inner}</div>`;
  });
  if (page.card) {
    const last = columns.length - 1;
    if (last >= 0) columns[last] = columns[last].replace(/<\/div>$/, `${aboutCard(input)}</div>`);
    else columns.push(`<div class="col">${aboutCard(input)}</div>`);
  }
  while (columns.length < COLUMNS_PER_PAGE) columns.push('<div class="col"></div>');
  return '<section class="page">' + headerHtml(input) + `<div class="cols">${columns.join("")}</div><div class="foot"><div>${esc(input.shop.address ?? "")}</div><div class="mid"></div><div class="pn">${index + 1} / ${total}</div></div></section>`;
}
function renderHtml(input, heights) {
  const pages = layout(input.sections, heights);
  const body = pages.map((page, index) => pageHtml(input, page, index, pages.length)).join("");
  return document_(body, "", input.baseUrl);
}
function pageCount(input, heights) {
  return layout(input.sections, heights).length;
}
var STYLE = `
@page { size: 420mm 297mm; margin: 0 }
*{box-sizing:border-box;margin:0;padding:0}
html,body{font-family:'Noto Kufi Arabic',sans-serif;-webkit-font-smoothing:antialiased}
body{background:#FBF7EA;color:#17331F}
@font-face{font-family:'Noto Kufi Arabic';font-weight:400;font-style:normal;font-display:block;
  src:url('/fonts/noto-kufi-arabic-400.woff2') format('woff2')}
@font-face{font-family:'Noto Kufi Arabic';font-weight:700 900;font-style:normal;font-display:block;
  src:url('/fonts/noto-kufi-arabic-700.woff2') format('woff2')}
.page{width:420mm;height:297mm;position:relative;overflow:hidden;
  background:repeating-linear-gradient(135deg, rgba(46,158,91,.055) 0 7mm, rgba(46,158,91,0) 7mm 14mm), #FBF7EA;
  padding:8mm 9mm 6mm;display:flex;flex-direction:column;break-after:page}
.page:last-child{break-after:auto}
.head{display:flex;align-items:center;gap:6mm;border-bottom:1.2mm solid #1F7A45;padding-bottom:3.5mm}
.logo{width:26mm;height:26mm;border-radius:50%;background:#fff;border:1mm solid #1F7A45;object-fit:contain;padding:1mm}
.titles{flex:1}
.titles h1{font-size:27pt;font-weight:800;color:#14502C;line-height:1.1}
.titles .en{font-size:10.5pt;letter-spacing:.22em;color:#2E7D4F;text-transform:uppercase;margin-top:1.2mm}
.meta{text-align:left;font-size:8.4pt;color:#2C4A36;line-height:1.5;max-width:110mm}
.meta .tel{display:inline-block;background:#1F7A45;color:#fff;font-size:13pt;font-weight:800;
  padding:1.6mm 5mm;border-radius:9mm;direction:ltr;letter-spacing:.04em;margin-bottom:1.6mm}
.cols{height:240mm;display:flex;flex-direction:row;gap:5mm}
.col{flex:1;min-width:0;display:flex;flex-direction:column;border-left:.25mm dotted rgba(31,122,69,.28)}
.col:last-child{border-left:0}
.cat{margin-bottom:2.2mm}
.cathead{break-after:avoid;display:flex;align-items:center;gap:2.4mm;background:linear-gradient(90deg,#1F7A45,#2E9E5B);
  color:#fff;border-radius:2mm;padding:1.2mm 2.2mm;margin-bottom:1.2mm}
.cathead img{width:8mm;height:8mm;border-radius:50%;background:#fff;object-fit:cover;border:.4mm solid rgba(255,255,255,.8)}
.cathead .t{flex:1}
.cathead .t b{font-size:11pt;font-weight:800;display:block;line-height:1.15}
.cathead .t span{font-size:6.2pt;letter-spacing:.06em;opacity:.85;display:block;line-height:1.2}
.cathead .ph{width:8mm;height:8mm;border-radius:50%;background:rgba(31,122,69,.15);flex:none;display:block}
.cathead.cont{background:rgba(31,122,69,.13);color:#14502C;padding:.7mm 2mm;margin-bottom:1.2mm}
.cathead.cont .t b{font-size:8.6pt;color:#14502C}
.cathead.cont .t span{color:#2E7D4F;opacity:.9}
.cont{font-style:normal;font-size:6pt;font-weight:700;color:#2E7D4F;margin-inline-start:2mm;vertical-align:middle}
.subhead{break-after:avoid;font-size:7.6pt;font-weight:800;color:#1F7A45;border-bottom:.3mm solid rgba(31,122,69,.35);
  margin:.9mm 0 .6mm;padding-bottom:.4mm}
.prow{break-inside:avoid;display:flex;align-items:center;gap:1.4mm;padding:.7mm 0 .55mm;border-bottom:.2mm dotted rgba(31,122,69,.22)}
.pname{flex:1;min-width:0}
.pname b{font-size:8.0pt;font-weight:700;color:#17331F;display:block;line-height:1.2}
.pname span{font-size:5.0pt;color:#5C7A66;display:block;line-height:1.2;direction:ltr;text-align:right}
.chips{display:flex;gap:.9mm;flex:none;width:43.2mm;justify-content:flex-start}
.chips i{width:9.9mm;border-radius:1.2mm;padding:.5mm .4mm .6mm;text-align:center;font-style:normal;
  display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1}
.chips i u{text-decoration:none;font-size:4.9pt;color:rgba(255,255,255,.92);font-weight:700;letter-spacing:.03em}
.chips i b{font-size:7.7pt;font-weight:800;color:#fff}
.c0{background:#E0421C}.c1{background:#F06A22}.c2{background:#F79133}.c3{background:#FBAF3E}
.cg{background:#1F7A45}
.season{font-style:normal;font-size:4.9pt;font-weight:800;color:#8A6A2F;background:#FFF0D2;
  border:.18mm solid #E6C48A;border-radius:1mm;padding:.2mm 1mm;margin-inline-start:1.2mm;white-space:nowrap;vertical-align:middle}
.addons{border:.45mm solid rgba(31,122,69,.5);border-radius:2.5mm;padding:2.4mm;background:rgba(255,255,255,.6);break-inside:avoid}
.addons .prow{justify-content:space-between}
.addons .chips{width:auto}
.addons .ah{font-size:10pt;font-weight:800;color:#14502C;margin-bottom:1.2mm}
.addons .ah span{font-size:6.2pt;color:#2E7D4F;font-weight:700;letter-spacing:.06em;display:inline-block;margin-inline-start:2.5mm;vertical-align:middle}
.foot{display:flex;align-items:center;justify-content:space-between;gap:4mm;border-top:.5mm solid rgba(31,122,69,.5);
  padding-top:2mm;margin-top:auto;font-size:7.6pt;color:#2C4A36}
.foot .pn{font-weight:800;color:#1F7A45;direction:ltr}
.foot .mid{flex:1;text-align:center;color:#5C7A66;font-size:7pt}
.about{flex:1;position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:2.4mm;border-radius:4mm;padding:3mm 3mm 3mm;
  background:linear-gradient(160deg,#ffffff 0%,#F4FAF4 55%,#EAF4EC 100%);
  border:.25mm solid rgba(31,122,69,.22);
  box-shadow:0 1.6mm 4mm rgba(20,80,44,.13), inset 0 0 0 .6mm rgba(255,255,255,.7)}
.about .glow{position:absolute;width:46mm;height:46mm;border-radius:50%;
  background:radial-gradient(circle at 50% 50%, rgba(46,158,91,.20), rgba(46,158,91,0) 70%);
  top:-14mm;left:-14mm;pointer-events:none}
.about .bar{position:absolute;top:0;right:0;left:0;height:1.6mm;
  background:linear-gradient(90deg,#1F7A45,#2E9E5B 55%,#F7A23B);border-radius:4mm 4mm 0 0}
.qbox{width:34mm;height:34mm;background:#fff;padding:1.3mm;border-radius:2.4mm;margin:0 auto;
  border:.25mm solid rgba(31,122,69,.28);box-shadow:0 .8mm 2.2mm rgba(20,80,44,.12);position:relative;z-index:1}
.qbox svg{width:100%;height:100%;display:block}
.cap{font-size:5.8pt;color:#2E7D4F;font-weight:700;text-align:center;line-height:1.4;letter-spacing:.02em}
.rule{height:.35mm;width:16mm;border-radius:1mm;background:linear-gradient(90deg,rgba(31,122,69,0),#2E9E5B,rgba(31,122,69,0));margin:1mm 0 .6mm}
.bt{font-size:8.6pt;font-weight:800;color:#14502C;text-align:center;line-height:1.3}
.mid{display:flex;flex-direction:column;align-items:center;gap:.6mm;width:100%}
.desc{font-size:6.3pt;color:#3B5C46;text-align:center;line-height:1.6;margin:0 .5mm}
.contact{width:100%;display:flex;flex-direction:column;gap:1.1mm;border-top:.2mm dotted rgba(31,122,69,.35);padding-top:1.8mm}
.line{display:flex;align-items:flex-start;gap:1.4mm;font-size:5.9pt;color:#2C4A36;line-height:1.4}
.line svg{width:3.1mm;height:3.1mm;flex:none;margin-top:.2mm}
.line em{font-style:normal;font-weight:800;color:#1F7A45;direction:ltr;unicode-bidi:embed;font-size:6.4pt}
.measure-page{height:auto}
.measure-cols{display:block;height:auto;width:96.75mm}
.measure-cols .col{width:96.75mm}
.measure-cols .cat{margin-bottom:0}
`;
function document_(body, extraClass, base) {
  const style = base ? STYLE.replace(/url\('(\/[^']+)'\)/g, (_match, path) => `url('${abs(path, base)}')`) : STYLE;
  return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>\u0627\u0644\u0645\u0646\u064A\u0648</title><style>${style}</style></head><body class="${extraClass}">${body}</body></html>`;
}

// src/lib/menuPdfServer.ts
var A3_WIDTH = "420mm";
var A3_HEIGHT = "297mm";
function text(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
async function menuInputFrom(source, shopId, baseUrl) {
  const shop = {
    id: shopId,
    nameAr: text(source.shop.name_ar) ?? shopId,
    nameEn: text(source.shop.name_en),
    phone: text(source.shop.phone),
    address: text(source.shop.address),
    logoUrl: text(source.shop.logo_url),
    currencyLabel: text(source.shop.currency_label) ?? "\u062C.\u0645"
  };
  const sections = buildMenuSections({
    shop: source.shop,
    catalog: source.catalog,
    categories: source.categories,
    addons: source.addons,
    size_labels: []
  });
  const menuUrl = `${baseUrl.replace(/\/$/, "")}/s/${shopId}`;
  const qrSvg = await QRCode.toString(menuUrl, {
    type: "svg",
    margin: 0,
    errorCorrectionLevel: "H",
    width: 512
  });
  return { shop, sections, qrSvg, menuUrl, baseUrl };
}
function launchOptions() {
  const serverless = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.VERCEL);
  return {
    args: serverless ? chromium.args : ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none"],
    defaultViewport: { width: 1588, height: 1123 },
    executablePath: serverless ? void 0 : process.env.CHROME_PATH || "/usr/bin/google-chrome",
    headless: true
  };
}
async function settle(page) {
  await page.evaluate(async () => {
    try {
      await document.fonts?.ready;
    } catch {
    }
    await Promise.all(
      Array.from(document.images).map(
        (image) => new Promise((resolve) => {
          if (image.complete) return resolve();
          image.addEventListener("load", () => resolve(), { once: true });
          image.addEventListener("error", () => resolve(), { once: true });
        })
      )
    );
  });
}
async function buildMenuPdf(input, withPreviews = false) {
  const serverless = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.VERCEL);
  const options = launchOptions();
  const browser = await puppeteer.launch({
    ...options,
    executablePath: serverless ? await chromium.executablePath() : options.executablePath
  });
  try {
    const page = await browser.newPage();
    await page.setContent(measureHtml(input), { waitUntil: "load", timeout: 25e3 });
    await settle(page);
    const heights = await page.evaluate(() => {
      const map = {};
      document.querySelectorAll("[data-h]").forEach((element) => {
        const id = element.dataset.h;
        if (id) map[id] = element.getBoundingClientRect().height;
      });
      return map;
    });
    const pages = pageCount(input, heights);
    await page.setContent(renderHtml(input, heights), { waitUntil: "load", timeout: 25e3 });
    await settle(page);
    const previews = withPreviews ? await (async () => {
      await page.setViewport({ width: 1588, height: 1123, deviceScaleFactor: 0.72 });
      const shots = [];
      const elements = await page.$$(".page");
      for (const element of elements) {
        const shot = await element.screenshot({ type: "jpeg", quality: 78, encoding: "base64" });
        shots.push(`data:image/jpeg;base64,${shot}`);
      }
      return shots;
    })() : void 0;
    const pdf = await page.pdf({
      width: A3_WIDTH,
      height: A3_HEIGHT,
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: "0", right: "0", bottom: "0", left: "0" }
    });
    return { pdf: new Uint8Array(pdf), pages, previews };
  } finally {
    await browser.close().catch(() => void 0);
  }
}

// api/menu-pdf.ts
var config = { maxDuration: 60 };
function supabaseEnv() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || "";
  return { url: url.replace(/\/$/, ""), anon };
}
var printed = /* @__PURE__ */ new Map();
var PRINTED_TTL = 15 * 60 * 1e3;
var PRINTED_MAX = 12;
function remember(pdf) {
  const key = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const now = Date.now();
  for (const [oldKey, entry] of printed) {
    if (now - entry.at > PRINTED_TTL || printed.size >= PRINTED_MAX) printed.delete(oldKey);
  }
  printed.set(key, { pdf, at: now });
  return key;
}
function fail(status, message) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}
async function rpc(url, key, fn, body, token) {
  const response = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: key,
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`${fn}: ${response.status}`);
  return response.json();
}
function pdfResponse(pdf, shopId) {
  return new Response(pdf, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${shopId}-menu-A3.pdf"`,
      "content-length": String(pdf.byteLength),
      "cache-control": "no-store"
    }
  });
}
async function handler(request) {
  if (request.method !== "GET") return fail(405, "method-not-allowed");
  const url = new URL(request.url);
  const shopId = (url.searchParams.get("shop") || "").trim();
  if (!shopId) return fail(400, "shop-required");
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return fail(401, "sign-in-required");
  const { url: supabaseUrl, anon } = supabaseEnv();
  if (!supabaseUrl || !anon) return fail(500, "supabase-not-configured");
  try {
    const allowed = await rpc(supabaseUrl, anon, "am_i_platform_admin", {}, token);
    if (allowed !== true) return fail(403, "not-allowed");
  } catch {
    return fail(403, "not-allowed");
  }
  let source;
  try {
    source = await rpc(supabaseUrl, anon, "get_menu_bundle", { p_slug: shopId }, token);
    if (!source || typeof source !== "object") throw new Error("empty");
  } catch {
    return fail(404, "shop-not-found");
  }
  const mode = url.searchParams.get("mode") || "";
  const key = url.searchParams.get("key") || "";
  try {
    if (key) {
      const kept = printed.get(key);
      if (kept) return pdfResponse(kept.pdf, shopId);
    }
    const input = await menuInputFrom(source, shopId, url.origin);
    if (!input.sections.length) return fail(422, "no-menu");
    const { pdf, pages, previews } = await buildMenuPdf(input, mode === "preview");
    if (mode === "preview") {
      const fresh = remember(pdf);
      return new Response(
        JSON.stringify({ pages: previews ?? [], key: fresh, filename: `${shopId}-menu-A3.pdf`, count: pages }),
        {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
        }
      );
    }
    return pdfResponse(pdf, shopId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    return fail(500, `render-failed: ${message}`);
  }
}
export {
  config,
  handler as default
};
