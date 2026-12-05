/* Emlak Sözleşmem — uygulama mantığı */
"use strict";

const APP_VERSION = "20261205";
const LOGO_SRC = "tasdemir-sozlesme-logo.jpg";
const OFFICE_DEFAULTS = {
  yer: "Düzce / Cumayeri",
  ofisAdi: "Taşdemir Gayrimenkul",
  ofisYetkili: "Ufuk Çiçek",
  ofisTel: "0532 766 44 04",
  mahkeme: "Düzce Mahkemeleri ve İcra Daireleri",
};

const labels = {
  kira: ["Kiraya Veren", "Kiracı", "Kira Sözleşmesi"],
  tahliye: ["Kiraya Veren", "Kiracı", "Tahliye Taahhütnamesi"],
  alimSatim: ["Satıcı", "Alıcı", "Taşınmaz Alım Satım / Kapora Sözleşmesi"],
  satisVaadi: ["Satış Vaadinde Bulunan", "Satış Vaadini Kabul Eden", "Taşınmaz Satış Vaadi Sözleşmesi"],
  yetkiSatis: ["Mülk Sahibi", "Emlak İşletmesi", "Satış Yetkilendirme Sözleşmesi"],
  yetkiKiralama: ["Mülk Sahibi", "Emlak İşletmesi", "Kiralama Yetkilendirme Sözleşmesi"],
  yerGosterme: ["Emlak İşletmesi", "Müşteri", "Taşınmaz Yer Gösterme Belgesi"],
  ortaklik: ["1. Emlak Ofisi", "2. Emlak Ofisi", "Hizmet Ortaklığı / Komisyon Paylaşım Sözleşmesi"],
};
const TYPE_SHORT = {
  kira: "KİRA", tahliye: "TAH", alimSatim: "SAT", satisVaadi: "VAAT",
  yetkiSatis: "YETKİ", yetkiKiralama: "YETKİ", yerGosterme: "YER", ortaklik: "ORT",
};
const TYPE_NAME_SHORT = {
  kira: "Kira", tahliye: "Tahliye", alimSatim: "Alım Satım", satisVaadi: "Satış Vaadi",
  yetkiSatis: "Satış Yetki", yetkiKiralama: "Kiralama Yetki", yerGosterme: "Yer Gösterme", ortaklik: "Ortaklık",
};
const ALL_TYPES = Object.keys(labels);
const legacyMap = { aracilikSatis: "alimSatim", aracilikKiralama: "kira" };
// Eski sürümlerde giriş/yönetici formu alanları yanlışlıkla sözleşme kayıtlarına yazılıyordu.
const LEAKED_KEYS = ["authEmail", "authPass", "newUserAd", "newUserEmail", "newUserPass", "newUserRol", "tahliyeSource", "cariAgentFilter", "importFile", "fbApiKey", "fbAuthDomain", "fbProjectId", "fbAppId", "fbCollection", "fbAutoSync"];
const DRAFTS_KEY = "emlakSozlesmeTaslaklari";
const QUICK_KEY = "emlakHizliBilgiKayitlari";
const CARI_KEY = "emlakCariKayitlari";

const $ = (id) => document.getElementById(id);
// Android uygulaması (APK) içinde çalışırken yerel köprü: paylaşma, kaydetme, yazdırma.
const NATIVE = window.AndroidBridge || null;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m]);
const val = (id) => ($(id) ? $(id).value : "");
const setVal = (id, v) => { if ($(id)) $(id).value = v ?? ""; };
function trDate() { return new Date().toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" }); }
function nowTr() { return new Date().toLocaleString("tr-TR"); }
function normalizeType(t) { return legacyMap[t] || t || "kira"; }
function readJson(key) { try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
function writeJson(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { toast("Cihaz hafızasına yazılamadı: " + e.message, "error"); } }
function trLower(s) { return String(s || "").toLocaleLowerCase("tr-TR"); }

/* ---------- Bildirimler ---------- */
function toast(msg, type = "info", ms = 3600) {
  const box = $("toasts");
  if (!box) return;
  const el = document.createElement("div");
  el.className = "toast " + type;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, ms);
}
async function withBusy(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } finally { if (btn) btn.disabled = false; }
}

/* ---------- Sözleşme numarası ---------- */
function codePrefix(type) {
  return { kira: "KIRA", tahliye: "TAH", alimSatim: "SAT", satisVaadi: "VAD", yetkiSatis: "SYT", yetkiKiralama: "KYT", yerGosterme: "YGB", ortaklik: "ORT" }[normalizeType(type)] || "SOZ";
}
function seqKey(type) { return "emlakSozlesmeSeq_" + normalizeType(type); }
function contractNoNumber(no, type) {
  const r = String(no || "").match(new RegExp("^" + codePrefix(type) + "(\\d+)$"));
  return r ? parseInt(r[1], 10) || 0 : 0;
}
function isValidContractNoForType(no, type) {
  return new RegExp("^" + codePrefix(type) + "\\d{4,}$").test(String(no || ""));
}
function maxExistingNo(type) {
  type = normalizeType(type);
  let m = 0;
  const scan = (d) => {
    if (!d) return;
    const no = String(d.sozlesmeNo || d.id || "");
    const n = contractNoNumber(no, type);
    if (n) { m = Math.max(m, n); return; }
    if (normalizeType(d.contractType) === type) {
      const r2 = no.match(/(\d+)$/);
      if (r2) m = Math.max(m, parseInt(r2[1], 10) || 0);
    }
  };
  getDrafts().forEach(scan);
  firebaseCache.forEach(scan);
  return m;
}
function nextContractNo(type) {
  type = normalizeType(type || "kira");
  const seq = parseInt(localStorage.getItem(seqKey(type)) || "1", 10) || 1;
  const n = Math.max(seq, maxExistingNo(type) + 1);
  return codePrefix(type) + String(n).padStart(4, "0");
}
function recalibrateSequence(type) {
  type = normalizeType(type || "kira");
  localStorage.setItem(seqKey(type), String(maxExistingNo(type) + 1));
}
function recalibrateAllSequences() { ALL_TYPES.forEach(recalibrateSequence); }

/* ---------- Veri modeli ---------- */
function defaultData(type = "kira") {
  type = normalizeType(type || "kira");
  return {
    contractType: type, sozlesmeNo: nextContractNo(type), tarih: trDate(), duzenlemeYeri: OFFICE_DEFAULTS.yer,
    ofisAdi: OFFICE_DEFAULTS.ofisAdi, ofisYetkili: OFFICE_DEFAULTS.ofisYetkili, ofisTel: OFFICE_DEFAULTS.ofisTel,
    yetkiBelgeNo: "", ofisVergiNo: "", ofisAdres: OFFICE_DEFAULTS.yer,
    party1Name: "", party2Name: "", party1Tc: "", party2Tc: "", party1Tel: "", party2Tel: "", party1Adres: "", party2Adres: "",
    tasinmazAdres: "", ilIlce: OFFICE_DEFAULTS.yer, mahalle: "", nitelik: "Konut / Daire", ada: "", parselBb: "", m2OdaKat: "", tapuTakyidat: "",
    aylikKira: "", depozito: "", kiraBaslangic: "", kiraBitis: "1 yıl", odemeGunu: "Her ayın 1-5 arası", odemeSekli: "Banka / IBAN",
    aidat: "Kiracıya ait", artisOrani: "Kanuni sınırlar içinde TÜFE (12 aylık ortalama) oranı", demirbaslar: "", yetkiliMahkeme: OFFICE_DEFAULTS.mahkeme, kiraOzel: "",
    kiraKullanimAmaci: "Konut", kiraBirlikteOturan: "", kefilAd: "", kefilTc: "", kefilTel: "", kefilAdres: "", kefilAzami: "", kefilMedeniHal: "Evli (eşin yazılı rızası gerekir)",
    tahliyeKiraBaslangic: "", tahliyeTarihi: "", tahliyeDuzenlemeTarihi: trDate(), tahliyeYeri: OFFICE_DEFAULTS.yer,
    alimSatimSatisBedeli: "", alimSatimKapora: "", alimSatimKaporaTuru: "Bağlanma parası / pey akçesi", alimSatimCaymaBedeli: "", alimSatimCezaiSart: "",
    alimSatimKalanOdeme: "", alimSatimOdemePlani: "", alimSatimDevirTarihi: "", alimSatimMasrafPaylasimi: "Taraflarca ayrıca kararlaştırılır",
    alimSatimTapuDurumu: "Satıcı beyanına göre taşınmaz üzerinde satışa engel ipotek, haciz, şerh veya kısıtlama bulunmamaktadır. Varsa özel hükümlerde belirtilir.",
    alimSatimTeslimDurumu: "Tapu devrinde boş ve kullanıma elverişli teslim edilir.", alimSatimHizmetBedeli: "",
    alimSatimTasinmazTuru: "Konut / işyeri", tarimAlan: "", tarimAgac: "", tarimHisse: "Tam (müstakil) tapu", tarimHisseOrani: "",
    tarimHasat: "Bu yılın ürünü hasat edildi; taşınmaz ürünsüz teslim edilir", tarimSuYol: "",
    tarimKayit: "Satıcı, tapu devrinden sonra taşınmazı Çiftçi Kayıt Sistemi (ÇKS) ve Fındık Kayıt Sistemi (FKS) kayıtlarından düşürmeyi ve alıcının kendi adına kayıt yaptırmasına engel olmamayı kabul eder. Devir tarihinden önceki döneme ait destek ödemeleri satıcıya, sonraki döneme ait olanlar alıcıya aittir.",
    alimSatimPesinat: "", alimSatimTakasKonusu: "", alimSatimTakasBedeli: "", alimSatimTakasTeslim: "", alimSatimTaksitler: "",
    alimSatimMuacceliyet: "Kalan borcun tamamı muaccel olur", alimSatimIhtarSuresi: "15 gün", alimSatimFaiz: "Vadesinde ödenmeyen tutara ödeme tarihine kadar yasal temerrüt faizi uygulanır",
    alimSatimTeminat: "", alimSatimDevirSekli: "Bedelin tamamı ödendikten sonra tapu devri yapılır", alimSatimTeslimTarihi: "",
    alimSatimYerlesik: "Taraflar Türkiye'de yerleşik (yalnızca TL / ürün)", alimSatimSenet: "Senet düzenlenmez",
    altinCinsi: "24 ayar has gram altın", altinHesapFiyati: "",
    altinTlKarsiligi: "Ödeme günündeki Borsa İstanbul Kıymetli Madenler Piyasası has altın gram satış fiyatı; bu fiyat yoksa İstanbul Kuyumcular Odası ilan ettiği gram altın satış fiyatı",
    ayniUrun: "Kabuklu fındık", ayniRandiman: "50", ayniHesapFiyati: "", ayniTeslimYeri: "satıcının Düzce / Cumayeri'de göstereceği depo veya tüccar",
    ayniKalite: "Kuru, sağlam, küf ve yabancı madde içermeyen, ticari kalitede ve nem oranı TMO alım standartlarına uygun",
    ayniEksik: "Satıcı seçer: eksik kısım TL olarak ödenir veya son vadeye eklenir",
    ayniFiyatKaynagi: "Vade tarihindeki Toprak Mahsulleri Ofisi (TMO) fındık alım fiyatı ile bölgedeki tüccar alım fiyatının (ticaret borsası kayıtları esas alınarak) aritmetik ortalaması; esas randımana göre",
    alimSatimKomisyonPaylasimi: "Taraflarca aksi kararlaştırılmadıkça eşit paylaşılır.", alimSatimEkMaddeler: "",
    satisVaadiResmiSekil: "Noterde düzenleme şeklinde yapılacak", satisVaadiSerhDurumu: "Taraf talep ederse şerh verilecek",
    satisVaadiNoterTarihi: "", satisVaadiMasrafPaylasimi: "Taraflarca ayrıca kararlaştırılır",
    satisVaadiIfaSarti: "Satış bedelinin tamamı ödendiğinde resmi satış/devri için taraflar ilgili kurumda işlem yapacaktır.", satisVaadiEkMaddeler: "",
    yetkiIlanBedeli: "", yetkiSuresi: "", yetkiTuru: "Münhasır yetki", yetkiHizmetBedeli: "", yetkiKomisyonPaylasimi: "", yetkiCaymaBedeli: "", yetkiCezaiSart: "",
    yetkiPazarlama: "İlan portalları, sosyal medya, fotoğraf/video, tabela, müşteri görüşmesi, yer gösterme ve tanıtım çalışmaları emlak işletmesi tarafından yürütülür.",
    yetkiEkMaddeler: "", yetkiKiraImza: "Verilir", yetkiKiraImzaDanisman: "",
    yerGostermeAmac: "Satın alma / kiralama", yerGostermeTarihi: trDate(), yerGostermeBedel: "", yerGostermeTakipSuresi: "6 ay", yerGostermeHizmetBedeli: "",
    yerGostermeSekli: "Fiziki gösterim / online gösterim / konum paylaşımı", yerGostermeNot: "", yerGostermeDigerTasinmazlar: "", yerGostermeEkMaddeler: "",
    ortaklikHizmetBedeli: "", ortaklikOran: "", ortaklikCaymaBedeli: "", ortaklikCezaiSart: "",
    ortaklikGorevPaylasimi: "Portföy sahibi ve müşteri sahibi taraflarca belirlenir.", ortaklikNot: "", ortaklikEkMaddeler: "",
    sigParty1: "", sigParty2: "", sigWitness: "",
  };
}
// Sözleşmeye yazılacak alanlar: yalnızca bu liste (giriş şifresi vb. asla kayda girmez).
let CONTRACT_FIELDS = [];
let CONTRACT_FIELD_SET = new Set();
function initContractFields() {
  CONTRACT_FIELDS = Object.keys(defaultData("kira")).filter((id) => $(id));
  CONTRACT_FIELD_SET = new Set(CONTRACT_FIELDS);
}
function getData() {
  const d = {};
  for (const id of CONTRACT_FIELDS) d[id] = val(id);
  return d;
}
function stripLeaked(o) { for (const k of LEAKED_KEYS) delete o[k]; return o; }
function migrateData(o) {
  o = stripLeaked({ ...(o || {}) });
  o.contractType = normalizeType(o.contractType);
  const cp = (to, from) => { if ((o[to] === undefined || o[to] === "") && o[from]) o[to] = o[from]; };
  if (o.contractType === "alimSatim") {
    cp("alimSatimSatisBedeli", "satisBedeli"); cp("alimSatimKapora", "kapora"); cp("alimSatimCaymaBedeli", "vaadiCaymaBedeli");
    cp("alimSatimCezaiSart", "vaadiCezaiSart"); cp("alimSatimEkMaddeler", "ekMaddeler");
  }
  if (o.contractType === "yetkiSatis") {
    cp("yetkiIlanBedeli", "yetkiSatisIlanFiyati"); cp("yetkiSuresi", "yetkiSatisSuresi"); cp("yetkiHizmetBedeli", "yetkiSatisHizmetBedeli");
    cp("yetkiCaymaBedeli", "yetkiSatisCaymaBedeli"); cp("yetkiCezaiSart", "yetkiSatisCezaiSart"); cp("yetkiEkMaddeler", "yetkiSatisEkMaddeler");
  }
  if (o.contractType === "yetkiKiralama") {
    cp("yetkiIlanBedeli", "yetkiKiralamaIlanKira"); cp("yetkiSuresi", "yetkiKiralamaSuresi"); cp("yetkiHizmetBedeli", "yetkiKiralamaHizmetBedeli");
    cp("yetkiCaymaBedeli", "yetkiKiralamaCaymaBedeli"); cp("yetkiCezaiSart", "yetkiKiralamaCezaiSart"); cp("yetkiEkMaddeler", "yetkiKiralamaEkMaddeler");
  }
  return o;
}
function getDrafts() { return readJson(DRAFTS_KEY).map(migrateData); }
function setDrafts(arr) { writeJson(DRAFTS_KEY, arr.slice(0, 500)); }

/* ---------- Tutar alanları ---------- */
const MONEY_FIELDS = [
  "aylikKira", "depozito", "aidat", "qbBedel", "qbPazarlik", "qbAidat", "qbDepozito",
  "alimSatimSatisBedeli", "alimSatimKapora", "alimSatimPesinat", "alimSatimTakasBedeli", "kefilAzami", "ayniHesapFiyati", "altinHesapFiyati", "musMin", "musMax", "alimSatimCaymaBedeli", "alimSatimCezaiSart", "alimSatimKalanOdeme", "alimSatimHizmetBedeli",
  "yetkiIlanBedeli", "yetkiHizmetBedeli", "yetkiCaymaBedeli", "yetkiCezaiSart",
  "yerGostermeBedel", "yerGostermeHizmetBedeli", "ortaklikHizmetBedeli", "ortaklikCaymaBedeli", "ortaklikCezaiSart", "cariTutar",
];
function digitsOnly(v) { return String(v || "").replace(/[^0-9]/g, ""); }
// Yalnızca rakam/nokta/boşluk ve isteğe bağlı "TL" içeren değerler biçimlenir;
// "Kiracıya ait", "%2 + KDV" gibi metinler olduğu gibi korunur.
function isPlainAmount(v) { return /^[\d.\s]*(tl|₺)?\s*$/i.test(String(v || "").trim()); }
function formatTL(v) {
  const s = String(v ?? "");
  if (!isPlainAmount(s)) return s;
  const d = digitsOnly(s).replace(/^0+(?=\d)/, "");
  return d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " TL" : "";
}
function amountOf(v) { return isPlainAmount(v) ? parseInt(digitsOnly(v) || "0", 10) || 0 : 0; }
function money(n) { return Math.round(Number(n || 0)).toLocaleString("tr-TR") + " TL"; }
function reformatMoneyInput(el) {
  const old = el.value;
  if (!isPlainAmount(old)) return;
  const pos = el.selectionStart ?? old.length;
  const digitsAfter = digitsOnly(old.slice(pos)).length;
  const nv = formatTL(old);
  if (nv === old) return;
  el.value = nv;
  let p = nv.replace(/\s*TL$/, "").length, c = 0;
  while (p > 0 && c < digitsAfter) { p--; if (/\d/.test(nv[p])) c++; }
  try { el.setSelectionRange(p, p); } catch (e) {}
}
function normalizeMoneyFields() { for (const id of MONEY_FIELDS) { const el = $(id); if (el && el.value) el.value = formatTL(el.value); } }
function setupMoneyFields() {
  for (const id of MONEY_FIELDS) {
    const el = $(id);
    if (!el) continue;
    el.inputMode = "decimal";
    el.autocomplete = "off";
    el.classList.add("moneyInputReady");
    if (!el.placeholder) el.placeholder = "Örn: 1.500.000 TL";
    el.addEventListener("input", () => reformatMoneyInput(el), true);
    el.addEventListener("blur", () => { el.value = formatTL(el.value); if (CONTRACT_FIELD_SET.has(id)) render(); });
  }
}

/* ---------- Doğrulama yardımcıları ---------- */
function parseTrDate(s) {
  const m = String(s || "").match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (!m) return null;
  const d = new Date(+m[3], +m[2] - 1, +m[1]);
  return isNaN(d) ? null : d;
}
function isValidTC(s) {
  if (!/^[1-9]\d{10}$/.test(s)) return false;
  const d = [...s].map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8], even = d[1] + d[3] + d[5] + d[7];
  if ((((odd * 7 - even) % 10) + 10) % 10 !== d[9]) return false;
  return d.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === d[10];
}

/* ---------- Belge oluşturma ---------- */
function row(k, v) { return `<tr><th>${esc(k)}</th><td>${esc(v || "")}</td></tr>`; }
function clauseHtml(text) {
  return String(text || "").split("\n").map((l) => (l.trim() ? `<div class="cl">${esc(l)}</div>` : '<div class="gap"></div>')).join("");
}
function sectionIf(title, text) { return text ? `<div class="articleTitle">${esc(title)}</div><div class="clauseList">${clauseHtml(text)}</div>` : ""; }
function signDisplay(name, key) {
  if (name === "Emlak İşletmesi") return [val("ofisAdi") || OFFICE_DEFAULTS.ofisAdi, val("ofisYetkili")].filter(Boolean).join(" / ");
  if (key === "sigParty1") return val("party1Name");
  if (key === "sigParty2") return val("party2Name");
  if (key === "sigWitness" && /Kefil/.test(name)) return val("kefilAd");
  return "";
}
function sig(name, key) {
  const s = val(key);
  const okSig = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s);
  return `<div class="signBox"><b>${esc(name)}</b><div class="signName">${esc(signDisplay(name, key))}</div><div class="printedSig ${okSig ? "" : "empty"}">${okSig ? `<img src="${s}" alt="imza">` : "İmza"}</div><div class="signHint">Ad soyad / kaşe / imza</div></div>`;
}
function signs(a, b, third = "Şahit / 3. İmza") { return `<div class="signs finalSignBlock">${sig(a, "sigParty1")}${sig(b, "sigParty2")}${third ? sig(third, "sigWitness") : ""}</div>`; }
function signs2(a, b) { return `<div class="signs two finalSignBlock">${sig(a, "sigParty1")}${sig(b, "sigParty2")}</div>`; }
function initialSig(name, key) { return `<div class="initialBox"><div class="line"></div><div class="who">${esc(name)}</div><div class="nm">${esc(signDisplay(name, key))}</div><div class="hint">paraf</div></div>`; }
function initials(a, b, third = "Şahit / 3. İmza") { return `<div class="initials">${initialSig(a, "sigParty1")}${initialSig(b, "sigParty2")}${third ? initialSig(third, "sigWitness") : ""}</div>`; }
function initials2(a, b) { return `<div class="initials two">${initialSig(a, "sigParty1")}${initialSig(b, "sigParty2")}</div>`; }
function commonHead(title) {
  return `<div class="meta">Sözleşme No: <b>${esc(val("sozlesmeNo"))}</b> &nbsp;|&nbsp; Tarih: ${esc(val("tarih"))} &nbsp;|&nbsp; Yer: ${esc(val("duzenlemeYeri"))}</div>`
    + `<div class="officeHead"><div class="officeLeft"><img class="docLogo" src="${LOGO_SRC}" alt=""><div><div class="officeName">${esc(val("ofisAdi") || OFFICE_DEFAULTS.ofisAdi)}</div><div>${esc(val("ofisAdres"))}</div></div></div>`
    + `<div class="officeRight"><b>Yetkili:</b> ${esc(val("ofisYetkili"))}<br><b>Tel:</b> ${esc(val("ofisTel"))}${val("yetkiBelgeNo") ? "<br><b>Yetki Belge No:</b> " + esc(val("yetkiBelgeNo")) : ""}${val("ofisVergiNo") ? "<br><b>Vergi/T.C. No:</b> " + esc(val("ofisVergiNo")) : ""}</div></div><h1>${esc(title)}</h1>`;
}
function partiesTable(a, b) {
  return `<h2>Taraflar</h2><table>${row(a, val("party1Name"))}${row(a + " T.C./Vergi No", val("party1Tc"))}${row(a + " Telefon", val("party1Tel"))}${row(a + " Adres", val("party1Adres"))}${row(b, val("party2Name"))}${row(b + " T.C./Vergi No", val("party2Tc"))}${row(b + " Telefon", val("party2Tel"))}${row(b + " Adres", val("party2Adres"))}</table>`;
}
function propertyTable() {
  return `<h2>Taşınmaz Bilgileri</h2><table>${row("Adres", val("tasinmazAdres"))}${row("İl / İlçe", val("ilIlce"))}${row("Mahalle", val("mahalle"))}${row("Nitelik", val("nitelik"))}${row("Ada / Parsel / BB No", [val("ada"), val("parselBb")].filter(Boolean).join(" / "))}${row("m² / Oda / Kat", val("m2OdaKat"))}${row("Tapu / Takyidat Notu", val("tapuTakyidat"))}</table>`;
}
const kiraKosullar = `1. Kiracı, kiralananı özenle kullanmak zorundadır.
2. Kiracı, kiralananda ve çevrede oturanlara iyi niyet kuralları içinde davranmaya zorunludur.
3. Kiracı, kiralananı kısmen veya tamamen üçüncü kişilere kiralayamaz, alt kiraya veremez; devir ve temlik edemez.
4. Kiracı, kiralayanın yazılı izni olmadıkça, kiralananda değişiklik yapamaz; aksi halde, doğacak zararı karşılamak zorundadır.
5. Üçüncü kişilerin kiralanan üzerinde hak iddia etmeleri halinde kiracı, durumu derhal kiralayana haber vermek zorundadır.
6. Kiracı, kiralananda yapılması gereken onarımları derhal kiralayana bildirmek zorundadır; aksi halde doğacak zarardan sorumludur.
7. Kiracı, kat malikleri kurulunca kendisine tebliğ edilen hususları kiralayana haber vermek zorundadır.
8. Kiracı, kat malikleri kurulu kararı uyarınca yapılması gereken işlere izin vermek zorundadır.
9. Kiracı, kiralanandaki onarımlara katlanmak ve kiralanandaki olağan kullanımdan dolayı yapılması gereken onarımları yapmak/yaptırmak ve giderlerini karşılamak zorundadır.
10. Kiralananın mülkiyet hakkından doğan vergileri kiralayana, kullanımdan doğan vergi, resim ve harçları kiracıya aittir. Uyuşmazlık halinde, yerel örf ve adetler uygulanır.
11. Kiracı, kira sözleşmesinin sonunda, kiralananı aldığı şekilde kiralayana teslim etmek zorundadır. Kiralananla birlikte teslim edilen demirbaşlar da alındığı şekilde teslim edilmediği takdirde, oluşan hasarların bedelinin kiralayana ödenmesi veya eski hale getirilmesi zorunludur.
12. Kiralananın iyi ve kullanılmaya elverişli halde teslim edildiği asıldır. Aksi durum kiracı tarafından ispatlanmak zorundadır. Kiralananın normal kullanımından dolayı ortaya çıkacak yıpranma ve eskiliklerden dolayı kiracı sorumlu değildir.
13. Kiracı, kira sözleşmesinin sona ermesi veya satışa çıkarılması halinde, kiralananın gezilmesine ve incelenmesine izin vermek zorundadır.
14. Kiralananın boşaltılması/tahliyesi gerektiği hallerde, kiralananın boşaltılmaması durumunda ortaya çıkacak zararlardan dolayı kiracı sorumlu olacaktır.
15. Kiracı, kendisi veya birlikte oturanların sağlığı için ciddi tehlike oluşturmayan kusurlardan dolayı kiralayanı teslim almaktan kaçınamaz, sözleşmeyi bozamaz ve kiradan indirim talebinde bulunamaz.
16. Kiracı, kiralayana yaptığı faydalı ve lüks şeylerin bedelini kiralayandan isteyemez ve sözleşme bitiminde bunları kiralayana teslim etmek zorundadır.
17. Kiracı, kiralayanın yazılı olurunu almak ve giderleri kendisine ait olmak üzere genel anten, uydu anteni, kablo televizyon gibi donanımları yaptırabilir.
18. İşbu kira sözleşmesinde yer almayan hususlar hakkında 6098 sayılı Türk Borçlar Kanunu hükümleri geçerlidir.`;
function legalWarning(t) {
  const lines = ["Taraflar, sözleşmede yazılı bilgilerin doğru olduğunu, belgeyi okuyup anladıklarını ve serbest iradeleriyle imzaladıklarını kabul eder."];
  if (["kira", "tahliye", "yetkiKiralama"].includes(t)) lines.push("Kira ilişkilerinde dava şartı arabuluculuk, görevli mahkeme ve icra hükümleri saklıdır.");
  if (["alimSatim", "satisVaadi", "yetkiSatis", "yetkiKiralama", "yerGosterme", "ortaklik"].includes(t)) lines.push("Emlak aracılık hizmet bedellerinde yürürlükteki mevzuattaki üst sınırlar ve tek hizmet bedeli ilkesi saklıdır.");
  if (["alimSatim", "satisVaadi", "yetkiSatis", "yetkiKiralama", "ortaklik"].includes(t)) lines.push("Kapora, cayma bedeli ve cezai şart alanları boş bırakılmışsa ilgili hüküm uygulanmaz; yazılı tutar ve şartlar esas alınır.");
  if (t === "alimSatim") lines.push("Tapu devri ilgili kurumlarda tamamlanmadan mülkiyet devri gerçekleşmiş sayılmaz.");
  if (t === "satisVaadi") lines.push("Taşınmaz satış vaadi sözleşmesi noterde düzenleme şeklinde yapılmadıkça geçerli değildir (TMK 706, TBK 237); bu belge noterde yapılacak resmi sözleşmeye esas ön protokoldür.");
  if (t === "alimSatim") lines.push("Taşınmaz satışı tapu müdürlüğünde veya noterde resmi şekilde yapılmadıkça mülkiyeti geçirmez; bu belge tarafların ön anlaşmasını ve kapora ilişkisini düzenler.");
  lines.push(t === "tahliye" ? "Bu tahliye taahhütnamesi tek nüsha olarak hazırlanmış bağımsız belgedir." : "İşbu belge taraf sayısına göre nüsha halinde düzenlenir; imzalı nüshalar taraflarca saklanır.");
  return `<div class="legal"><b>Yasal Uyarı / Kontrol:</b> ${esc(lines.join(" "))}</div>`;
}
function kefilliMi() { return !!val("kefilAd").trim(); }
function kiraOzelKosullar() {
  const L = [];
  L.push(`Kiralanan ${trLower(val("kiraKullanimAmaci") || "konut")} olarak kullanılmak amacıyla kiralanmıştır; kiracı kiralananı bu amaç dışında kullanamaz.${val("kiraBirlikteOturan").trim() ? " Kiralananda kiracıyla birlikte oturacak kişiler: " + val("kiraBirlikteOturan").trim() + "." : ""}`);
  L.push(`Kira bedeli her ay peşin ödenir (ödeme günü: ${val("odemeGunu") || "her ayın ilk beş günü"}; ödeme şekli: ${val("odemeSekli") || "banka havalesi"}). Ödemelerin banka kanalıyla ve açıklamasına ilgili ay yazılarak yapılması esastır; elden ödemeler yazılı makbuz karşılığı yapılır.`);
  if (val("depozito").trim()) L.push(`Kiracının ödediği ${val("depozito")} güvence bedeli (depozito) üç aylık kira bedelini aşamaz. Konut ve çatılı işyeri kiralarında güvence bedeli, kiraya verenin onayı olmadan çekilmemek üzere bir bankada vadeli tasarruf hesabına yatırılabilir; kira sona erdiğinde kiralananın hasarsız teslimi ve borç bulunmaması halinde iade edilir (TBK 342).`);
  L.push(`Yenilenen kira yıllarında kira bedeli artışı: ${sentence(val("artisOrani") || "taraflarca kararlaştırılan oranda")} Konut ve çatılı işyeri kiralarında artış, bir önceki kira yılının on iki aylık TÜFE ortalamasını geçemez (TBK 344).`);
  L.push(`Aidat, ısınma, elektrik, su, doğalgaz, internet ve benzeri yan giderler: ${sentence(val("aidat") || "kiracıya aittir")} Kiracı abonelikleri kendi adına yaptırır ve tahliyede kapatarak borçsuz teslim eder.`);
  L.push("Kiracı kira bedelini veya yan giderleri ödemezse kiraya veren, en az otuz gün süre vererek yazılı ihtarda bulunabilir (TBK 315). Bir kira yılı içinde iki haklı ihtara sebep olunması tahliye sebebidir (TBK 352/2).");
  L.push("Konut ve çatılı işyeri kiracısı, sözleşme süresinin bitiminden en az on beş gün önce bildirimde bulunmadıkça sözleşme aynı koşullarla bir yıl uzamış sayılır (TBK 347).");
  L.push("Taraflar, tebligat adresi olarak kiracı için kiralananın, kiraya veren için formdaki adresin geçerli olduğunu kabul eder.");
  return L.map((x, i) => `${i + 1}. ${x}`).join("\n");
}
function kefaletHtml() {
  if (!kefilliMi()) return "";
  const evli = /Evli/.test(val("kefilMedeniHal"));
  return `<h2>Müteselsil Kefalet</h2><table>${row("Kefil Ad Soyad", val("kefilAd"))}${row("Kefil T.C. No", val("kefilTc"))}${row("Kefil Telefon", val("kefilTel"))}${row("Kefil Adres", val("kefilAdres"))}${row("Azami Kefalet Tutarı", val("kefilAzami"))}</table>`
    + `<div class="clauseList">${clauseHtml("Kefil, kiracının bu sözleşmeden doğan kira bedeli, yan gider, tazminat ve diğer tüm borçlarından, aşağıda kendi el yazısıyla belirttiği azami tutara kadar kiracı ile birlikte müteselsil kefil sıfatıyla sorumlu olmayı kabul eder. Kefalet, kira sözleşmesinin uzaması halinde de azami tutarla sınırlı olarak devam eder.")}</div>`
    + `<div class="handBox"><div class="handLine"><span>Azami tutar (kefilin el yazısıyla, rakam ve yazıyla):</span></div><div class="handLine"><span>Kefalet tarihi (kefilin el yazısıyla):</span></div><div class="handLine"><span>"Müteselsil kefilim" (kefilin el yazısıyla):</span></div>${evli ? '<div class="handLine"><span>Eşin rızası — "Eşimin kefil olmasına rıza gösteriyorum", ad soyad, tarih, imza:</span></div>' : ""}</div>`;
}
function renderKira() {
  const third = kefilliMi() ? "Müteselsil Kefil" : "Şahit / 3. İmza";
  return `${commonHead("Kira Sözleşmesi")}${partiesTable("Kiraya Veren", "Kiracı")}${propertyTable()}<h2>Kira Şartları</h2><table>${row("Aylık Kira Bedeli", val("aylikKira"))}${row("Depozito (Güvence)", val("depozito"))}${row("Kira Başlangıç Tarihi", val("kiraBaslangic"))}${row("Kira Süresi / Bitiş", val("kiraBitis"))}${row("Kullanım Amacı", val("kiraKullanimAmaci"))}${row("Ödeme Günü", val("odemeGunu"))}${row("Ödeme Şekli / IBAN", val("odemeSekli"))}${row("Aidat / Ortak Gider", val("aidat"))}${row("Artış Oranı", val("artisOrani"))}${row("Demirbaş / Teslim Durumu", val("demirbaslar"))}${row("Uyuşmazlık / Yetki", val("yetkiliMahkeme"))}</table>${initials("Kiraya Veren", "Kiracı", third)}<div class="articleTitle">GENEL KOŞULLAR</div><div class="clauseList">${clauseHtml(kiraKosullar)}</div><div class="articleTitle">ÖZEL KOŞULLAR</div><div class="clauseList">${clauseHtml(kiraOzelKosullar())}</div>${sectionIf("Ek Maddeler", val("kiraOzel"))}${kefaletHtml()}${legalWarning("kira")}${signs("Kiraya Veren", "Kiracı", third)}`;
}
function renderTahliye() {
  const text = `Kiracısı olduğum yukarıda bilgileri yazılı taşınmazı, hiçbir ihtar ve ihbara gerek kalmaksızın, ${val("tahliyeTarihi") || "……/……/………"} tarihinde kayıtsız ve şartsız olarak tahliye ederek kiraya verene boş, sağlam ve kullanıma elverişli şekilde teslim etmeyi kabul ve taahhüt ederim.

İşbu tahliye taahhütnamesi; kira sözleşmesinden bağımsız, serbest irade ile ve kira başlangıcından sonra/ayrıca düzenlenmiş bir taahhütname olarak imzalanmıştır. Kiracı, belirtilen tarihte taşınmazı tahliye etmemesi halinde kiraya verenin yasal icra ve dava yollarına başvurabileceğini kabul eder.`;
  return `${commonHead("Tahliye Taahhütnamesi")}${partiesTable("Kiraya Veren", "Kiracı")}${propertyTable()}<div class="articleTitle">TAHLİYE TAAHHÜDÜ</div><div class="clauseList">${clauseHtml(text)}</div><h2>Taahhüt Bilgileri</h2><table>${row("Kira Başlangıç Tarihi", val("tahliyeKiraBaslangic") || val("kiraBaslangic"))}${row("Taahhüt Edilen Tahliye Tarihi", val("tahliyeTarihi"))}${row("Taahhütname Düzenleme Tarihi", val("tahliyeDuzenlemeTarihi"))}${row("Düzenleme Yeri", val("tahliyeYeri"))}</table><div class="handBox"><div class="handLine"><span>Tahliye tarihi (kiracının el yazısıyla):</span></div></div>${initials("Kiraya Veren", "Kiracı")}${legalWarning("tahliye")}${signs("Kiraya Veren", "Kiracı")}`;
}
const alimSatimMaddeleri = `1. Satıcı, yukarıda bilgileri yazılı taşınmazı formda belirtilen satış bedeli ve şartlarla alıcıya satmayı; alıcı da bu şartlarla satın almayı kabul eder.
2. Alıcı tarafından verilen kapora/bağlanma parası sözleşmenin kurulduğuna delil niteliğindedir. Kapora türü açıkça cayma parası olarak seçilmişse, cayan taraf için yazılı cayma bedeli hükümleri uygulanır.
3. Cayma bedeli yazılmışsa, haklı sebep olmaksızın işlemden vazgeçen taraf formda yazılı cayma bedelini diğer tarafa ve varsa emlak hizmet bedeline ilişkin kararlaştırılan tutarları ödemeyi kabul eder.
4. Cezai şart yazılmışsa, tapuya gelmemek, ödeme planına uymamak, taşınmazı kararlaştırılan şekilde teslim etmemek, takyidatı gizlemek veya belge ibrazından kaçınmak gibi sözleşmeye aykırılıklarda cezai şart uygulanır.
5. Satıcı; taşınmazın tapu kaydı, imar/kullanım durumu, ipotek, haciz, şerh, kira, aidat, vergi ve fiili kullanım durumuna ilişkin bilgileri doğru beyan ettiğini kabul eder.
6. Alıcı, taşınmazı görerek ve mevcut fiili/tapusal durumunu inceleyerek işbu sözleşmeyi imzaladığını kabul eder. Gizli ayıp ve hile halleri saklıdır.
7. Satış bedelinin ödeme şekli, varsa takas ve vadeli ödeme planı yukarıda yazılıdır; bunlara ilişkin özel hükümler aşağıda ayrıca düzenlenmiştir.
8. Tapu harcı, döner sermaye, vergi, ekspertiz, kredi ve diğer masrafların paylaşımı formda yazılı şekilde uygulanır; boşsa taraflar tapu öncesinde ayrıca yazılı kararlaştırır.
9. Emlak işletmesi tarafından tarafların bir araya getirilmesi, pazarlık ve belge hazırlık süreçlerinin yürütülmesi halinde hizmet bedeli doğar. Tarafların emlak işletmesini bertaraf ederek işlem yapması hizmet bedeli sorumluluğunu ortadan kaldırmaz.
10. Uyuşmazlıklarda dava şartı arabuluculuk ve görevli mahkeme kuralları saklı kalmak kaydıyla formda yazılı mahkeme ve icra daireleri yetkilidir.`;
function getTaksitler() {
  try { const a = JSON.parse(val("alimSatimTaksitler") || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function setTaksitler(a) { setVal("alimSatimTaksitler", a.length ? JSON.stringify(a) : ""); }
function isPlainKg(v) { return /^[\d.\s]*(kg)?\s*$/i.test(String(v || "").trim()); }
function kgOf(v) { return isPlainKg(v) ? parseInt(digitsOnly(v) || "0", 10) || 0 : 0; }
function formatKg(v) {
  const s = String(v ?? "");
  if (!isPlainKg(s)) return s;
  const d = digitsOnly(s).replace(/^0+(?=\d)/, "");
  return d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " kg" : "";
}
function kgText(n) { return formatKg(String(Math.round(n))) + (n >= 1000 && n % 1000 === 0 ? ` (${n / 1000} ton)` : ""); }
function isUrunRow(x) { return x && x.tur === "Urun"; }
const DOVIZ = { USD: "ABD Doları", EUR: "Avro" };
function isDovizRow(x) { return x && !!DOVIZ[x.tur]; }
function isAltinRow(x) { return x && x.tur === "Altin"; }
function isMiktarRow(x) { return isUrunRow(x) || isAltinRow(x); }
function formatGr(v) {
  const s = String(v ?? "");
  if (!/^[\d.\s]*(gr|g|gram)?\s*$/i.test(s.trim())) return s;
  const d = digitsOnly(s).replace(/^0+(?=\d)/, "");
  return d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " gr" : "";
}
function grOf(v) { return /^[\d.\s]*(gr|g|gram)?\s*$/i.test(String(v || "").trim()) ? parseInt(digitsOnly(v) || "0", 10) || 0 : 0; }
function altinAdi() { return trLower(val("altinCinsi").trim() || "24 ayar has gram altın"); }
function rowCur(x) { return isDovizRow(x) ? x.tur : "TL"; }
function dovizSerbest() { return /yerleşik değil/.test(val("alimSatimYerlesik")); }
function curAmount(v) { return /^[\d.\s]*(tl|₺|usd|\$|eur|€)?\s*$/i.test(String(v || "").trim()) ? parseInt(digitsOnly(v) || "0", 10) || 0 : 0; }
function formatCur(v, cur) {
  if (cur === "TL") return formatTL(v);
  const s = String(v ?? "");
  if (!/^[\d.\s]*(usd|\$|eur|€)?\s*$/i.test(s.trim())) return s;
  const d = digitsOnly(s).replace(/^0+(?=\d)/, "");
  return d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " " + cur : "";
}
function fmtCur(n, cur) { return cur === "TL" ? money(n) : Math.round(n).toLocaleString("tr-TR") + " " + cur; }
function urunAdi() { return trLower(val("ayniUrun").trim() || "kabuklu fındık"); }
function odemeHesap() {
  const bedel = amountOf(val("alimSatimSatisBedeli")), kapora = amountOf(val("alimSatimKapora")), pesinat = amountOf(val("alimSatimPesinat"));
  const takas = val("alimSatimTakasKonusu").trim() ? amountOf(val("alimSatimTakasBedeli")) : 0;
  const taksitler = getTaksitler().filter((x) => x && (x.tarih || x.tutar || x.miktar));
  const vadeli = taksitler.filter((x) => !isUrunRow(x) && !isDovizRow(x)).reduce((t, x) => t + amountOf(x.tutar), 0);
  const doviz = {};
  taksitler.filter(isDovizRow).forEach((x) => { doviz[x.tur] = (doviz[x.tur] || 0) + curAmount(x.tutar); });
  const dovizVar = Object.keys(doviz).length > 0;
  const altinGr = taksitler.filter(isAltinRow).reduce((t, x) => t + grOf(x.miktar), 0);
  const altinVar = taksitler.some(isAltinRow);
  const altinFiyat = amountOf(val("altinHesapFiyati"));
  const altinTL = altinGr * altinFiyat;
  const urunKg = taksitler.filter(isUrunRow).reduce((t, x) => t + kgOf(x.miktar), 0);
  const urunVar = taksitler.some(isUrunRow);
  const fiyat = amountOf(val("ayniHesapFiyati"));
  const urunTL = urunKg * fiyat;
  const kalanVade = bedel - kapora - pesinat - takas;
  return { bedel, kapora, pesinat, takas, vadeli, urunKg, urunVar, fiyat, urunTL, taksitler, kalanVade, doviz, dovizVar, altinGr, altinVar, altinFiyat, altinTL, farkBilinmiyor: (urunVar && !fiyat) || (altinVar && !altinFiyat) || dovizVar, fark: bedel - (kapora + pesinat + takas + vadeli + urunTL + altinTL) };
}
function isTarim() { return /Tarım/.test(val("alimSatimTasinmazTuru")); }
function vadeliOzetText(h) {
  return [h.vadeli ? money(h.vadeli) : "", ...Object.keys(h.doviz).map((c) => fmtCur(h.doviz[c], c)), h.urunKg ? `${kgText(h.urunKg)} ${urunAdi()}` : "", h.altinGr ? `${formatGr(String(h.altinGr))} ${altinAdi()}` : ""].filter(Boolean).join(" + ") || "0 TL";
}
function satisOdemeHtml() {
  const h = odemeHesap();
  const kapora = val("alimSatimKapora") ? `${val("alimSatimKapora")} (${val("alimSatimKaporaTuru")})` : "";
  const takas = val("alimSatimTakasKonusu").trim() ? val("alimSatimTakasKonusu").trim() + (val("alimSatimTakasBedeli") ? " — takas değeri " + val("alimSatimTakasBedeli") : "") : "";
  let html = `<h2>Satış Bedeli ve Ödeme</h2><table>${row("Satış Bedeli", val("alimSatimSatisBedeli"))}${row("Kapora / Bağlanma Parası", kapora)}${val("alimSatimPesinat") ? row("Peşinat", val("alimSatimPesinat")) : ""}${takas ? row("Takas", takas) : ""}${h.taksitler.length ? row("Vadeli Ödemeler", `${vadeliOzetText(h)} (${h.taksitler.length} vade, aşağıdaki plana göre)`) : val("alimSatimKalanOdeme") ? row("Kalan Ödeme", val("alimSatimKalanOdeme")) : ""}${val("alimSatimOdemePlani") ? row("Ödeme Açıklaması", val("alimSatimOdemePlani")) : ""}</table>`;
  if (h.taksitler.length) {
    html += `<table class="planTable"><tr><th>No</th><th>Vade Tarihi</th><th>Ödeme</th><th>Not</th></tr>${h.taksitler.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.tarih || "")}</td><td>${isAltinRow(x) ? esc(`${formatGr(x.miktar || "")} ${altinAdi()}`) : isUrunRow(x) ? esc(`${kgText(kgOf(x.miktar))} ${urunAdi()} (%${val("ayniRandiman") || "50"} randıman)`) : esc(x.tutar || "")}</td><td>${esc(x.not || "")}</td></tr>`).join("")}<tr><td></td><td><b>Toplam</b></td><td><b>${esc(vadeliOzetText(h))}</b></td><td></td></tr></table>`;
    if (h.altinVar) html += `<table>${row("Altınla Ödeme", val("altinCinsi") || "24 ayar has gram altın")}${h.altinFiyat ? row("Hesap Fiyatı", `${money(h.altinFiyat)}/gram (altınla ödenen kısmın hesap değeri ${money(h.altinTL)})`) : ""}${row("TL Ödemede Esas Fiyat", val("altinTlKarsiligi"))}</table>`;
    if (h.urunVar) html += `<table>${row("Ürünle Ödeme", `${val("ayniUrun") || "Kabuklu fındık"}, %${val("ayniRandiman") || "50"} randıman esaslı`)}${h.fiyat ? row("Hesap Fiyatı", `${money(h.fiyat)}/kg (ürünle ödenen kısmın hesap değeri ${money(h.urunTL)})`) : ""}${row("Teslim Yeri", val("ayniTeslimYeri"))}${row("Kalite", val("ayniKalite"))}${row("Eksik Teslimde", val("ayniEksik"))}${row("TL'ye Çevirme Fiyatı", val("ayniFiyatKaynagi"))}</table>`;
  }
  if (h.taksitler.length || val("alimSatimTeminat")) {
    html += `<h2>Vade ve Teminat</h2><table>${h.taksitler.length ? row("Taksit Ödenmezse", val("alimSatimMuacceliyet")) + row("İhtar Sonrası Ödeme Süresi", val("alimSatimIhtarSuresi")) + row("Gecikme Faizi", val("alimSatimFaiz")) : ""}${row("Teminat", val("alimSatimTeminat") || "Alınmadı")}</table>`;
  }
  html += `<h2>Tapu Devri ve Teslim</h2><table>${row("Tapu Devri", val("alimSatimDevirSekli"))}${row("Tapu Devir Tarihi", val("alimSatimDevirTarihi"))}${row("Fiili Teslim Tarihi", val("alimSatimTeslimTarihi"))}${row("Tapu Harcı / Masraf Paylaşımı", val("alimSatimMasrafPaylasimi"))}${row("İpotek / Haciz / Şerh / Kiracı Durumu", val("alimSatimTapuDurumu"))}${row("Teslim Durumu", val("alimSatimTeslimDurumu"))}</table>`;
  if (isTarim()) {
    const hisse = val("tarimHisse") + (/Hisseli/.test(val("tarimHisse")) && val("tarimHisseOrani") ? " — satılan pay: " + val("tarimHisseOrani") : "");
    html += `<h2>Tarım Arazisi / Bahçe Bilgileri</h2><table>${row("Alan", val("tarimAlan"))}${row("Ağaç / Ocak Durumu", val("tarimAgac"))}${row("Tapu Durumu", hisse)}${row("Ürün / Hasat", val("tarimHasat"))}${row("Yol, Su ve Sınır", val("tarimSuYol"))}</table>`;
  }
  return html;
}
function sentence(t) { t = String(t || "").trim(); return t && !/[.!?]$/.test(t) ? t + "." : t; }
function ayniHukumler(h, ihtar) {
  const L = [], urun = urunAdi(), r = parseInt(val("ayniRandiman"), 10) || 50, ornek = r - 2;
  L.push(`Satış bedelinin ödeme planında ürün olarak gösterilen kısmı ${urun} ile ayni olarak ödenir. Bu borç ürün cinsinden (kg) belirlenmiştir${h.fiyat ? `; ${money(h.fiyat)}/kg hesap fiyatı yalnızca bedelin hesaplanmasına esas alınmıştır` : ""}. Ürün fiyatlarındaki artış veya düşüş teslim edilecek miktarı değiştirmez.`);
  L.push(`Miktarlar %${r} randıman esasına göredir. Teslim edilen ürünün randımanı farklıysa teslim miktarı randımanla orantılı olarak düzeltilir (örneğin %${ornek} randımanlı 1.000 kg ürün ${Math.round((1000 * ornek) / r)} kg sayılır). Randıman, teslimde taraflarca birlikte veya ticaret borsası / lisanslı depo analiziyle tespit edilir; analiz masrafı yarı yarıya karşılanır.`);
  L.push(`Teslim edilecek ürün: ${sentence(val("ayniKalite") || "ticari kalitede")} Teslim yeri: ${sentence(val("ayniTeslimYeri") || "satıcının göstereceği yer")} Teslim her vade tarihine kadar yapılır; teslimde tartı fişi ve taraflarca imzalanan teslim tutanağı düzenlenir. Nakliye, çuval ve tartı giderleri alıcıya aittir.`);
  L.push(`TL'ye çevirmede kullanılacak fiyat: ${sentence(val("ayniFiyatKaynagi") || "vade tarihindeki TMO ve tüccar alım fiyatlarının ortalaması")}`);
  L.push("Hasadın don, kuraklık, dolu, hastalık veya benzeri nedenlerle düşük olması ürün borcunu ortadan kaldırmaz; eksik teslimde bir sonraki madde uygulanır.");
  const e = val("ayniEksik"), sonVade = "Son vadede de teslim edilmeyen miktar, son vade tarihindeki fiyat üzerinden TL'ye çevrilerek " + ihtar + " içinde nakden ödenir.";
  if (/^Eksik kısım TL/.test(e)) L.push(`Vadesinde teslim edilmeyen ürün miktarı, vade tarihindeki fiyat üzerinden TL'ye çevrilir ve vade tarihinden itibaren ${ihtar} içinde satıcıya nakden ödenir.`);
  else if (/^Eksik kısım son vadeye/.test(e)) L.push(`Vadesinde teslim edilmeyen ürün miktarı son vadeye eklenir ve son vade tarihinde teslim edilir. ${sonVade}`);
  else if (/^Alıcı seçer/.test(e)) L.push(`Vadesinde teslim edilmeyen ürün miktarı için alıcı, vade tarihinden itibaren 7 gün içinde satıcıya yapacağı yazılı bildirimle; eksik miktarı vade tarihindeki fiyat üzerinden TL'ye çevirip ${ihtar} içinde nakden ödemeyi veya son vadeye eklemeyi seçer. Bildirim yapılmazsa eksik miktar TL olarak ödenir. ${sonVade}`);
  else L.push(`Vadesinde teslim edilmeyen ürün miktarı için satıcı, vade tarihinden itibaren 7 gün içinde alıcıya yapacağı yazılı bildirimle; eksik miktarın vade tarihindeki fiyat üzerinden TL'ye çevrilerek ${ihtar} içinde nakden ödenmesini veya son vadeye eklenmesini seçer. Bildirim yapılmazsa eksik miktar son vadeye eklenir. ${sonVade}`);
  L.push("Bir vadede fazla teslim edilen ürün, sonraki vadenin miktarından düşülür.");
  return L;
}
function satisOzelHukumler() {
  const h = odemeHesap(), L = [];
  const ihtar = val("alimSatimIhtarSuresi") || "15 gün";
  L.push("Kapora, peşinat ve takas değeri satış bedelinden mahsup edilir. Ödemelerin banka kanalıyla yapılması esastır; banka dekontu makbuz yerine geçer, elden yapılan ödemeler yalnızca alıcıya verilen imzalı makbuzla ispat edilir.");
  if (h.taksitler.length) {
    L.push("Vadeli ödemeler, ödeme planında yazılı vade tarihlerinde, tutar ve miktarlarda satıcıya yapılır. Vade tarihi resmi tatile denk gelirse izleyen ilk iş günü vade sayılır.");
    if (h.urunVar) ayniHukumler(h, ihtar).forEach((x) => L.push(x));
    if (h.altinVar) {
      L.push(`Ödeme planında altın olarak gösterilen vadeler ${altinAdi()} olarak ödenir. Bu borç gram cinsinden belirlenmiştir${h.altinFiyat ? `; ${money(h.altinFiyat)}/gram hesap fiyatı yalnızca bedelin hesaplanmasına esas alınmıştır` : ""}. Altın fiyatlarındaki değişim ödenecek gram miktarını değiştirmez.`);
      L.push(`Alıcı, altını aynen (darphane veya rafineri ambalajlı ya da kuyumcu ekspertiz belgeli olarak) teslim edebileceği gibi, vade tarihindeki şu fiyat üzerinden hesaplanan TL karşılığını da ödeyebilir: ${sentence(val("altinTlKarsiligi") || "ödeme günündeki gram altın satış fiyatı")} Vadesinde ödenmeyen altın borcunda satıcı, vade veya ödeme günündeki fiyattan birini seçebilir.`);
    }
    if (h.dovizVar) L.push(`Ödeme planındaki döviz cinsinden vadeler, taraflardan birinin Türkiye'de yerleşik olmaması nedeniyle döviz olarak kararlaştırılmıştır. Döviz borcu aynı döviz cinsinden ödenir; alıcı, ödeme günündeki T.C. Merkez Bankası döviz satış kuru üzerinden Türk lirası olarak da ödeyebilir. Vadesinde ödenmeyen döviz borcunda satıcı, vade veya ödeme günündeki kurdan birini seçebilir (TBK 99).`);
    if (senetVar()) L.push(`Alıcı, ödeme planındaki para ile ödenecek her vade için satıcı lehine, vade tarihli ve vade tutarında birer senet (bono) düzenleyip imzalayarak bu sözleşmeyle birlikte satıcıya teslim eder${h.urunVar || h.altinVar ? "; fındık ve altınla ödenecek vadeler için senet düzenlenmez" : ""}. Senetler satış bedelinin ödenmesi için verilmiştir; her senet ödendiğinde alıcıya iade edilir ve satış bedeli borcu o tutarda sona erer. Senet verilmesi bu sözleşmedeki muacceliyet, faiz ve teminat hükümlerini ortadan kaldırmaz; satıcı aynı alacağı birden fazla tahsil edemez.`);
    if (/tamamı muaccel/.test(val("alimSatimMuacceliyet"))) L.push(`Herhangi bir taksit${h.urunVar ? " (TL'ye çevrilen ürün bedelleri dahil)" : ""} vadesinde ödenmez ve satıcının yazılı ihtarına rağmen ${ihtar} içinde ödenmezse, kalan taksitlerin tamamı muaccel olur ve satıcı kalan bedelin tamamını isteyebilir.`);
    else L.push(`Vadesinde ödenmeyen taksit için satıcı yazılı ihtar gönderir; alıcı geciken taksiti ihtardan itibaren ${ihtar} içinde öder. Diğer taksitlerin vadesi değişmez.`);
    if (val("alimSatimFaiz").trim()) L.push(sentence(val("alimSatimFaiz")));
  }
  if (val("alimSatimTeminat").trim()) L.push(`Ödenmemiş bedelin teminatı: ${val("alimSatimTeminat").trim()}. Borç tamamen ödendiğinde teminat iade edilir; ipotek varsa satıcı tarafından gecikmeksizin kaldırılır (fek edilir).`);
  const devir = val("alimSatimDevirSekli"), tarih = val("alimSatimDevirTarihi");
  if (/ipotek/.test(devir)) L.push(`Tapu devri ${tarih ? tarih + " tarihinde" : "kararlaştırılan tarihte"} yapılır; ödenmemiş kalan bedel için tapu devriyle aynı anda taşınmaz üzerinde satıcı lehine ipotek tesis edilir. İpotek masrafları aksi yazılmadıkça alıcıya aittir.`);
  else if (/belirtilen tarihte/.test(devir)) L.push(`Tapu devri ${tarih ? tarih + " tarihinde" : "kararlaştırılan tarihte"} yapılır; kalan bedel ödeme planındaki vadelerde ödenir. Satıcı, kalan bedel için${val("alimSatimTeminat").trim() ? " yukarıdaki teminat dışında" : ""} ayrıca güvence almadan devir yapmanın riskini bildiğini kabul eder.`);
  else L.push(`Tapu devri, satış bedelinin tamamı ödendikten sonra ${tarih ? "en geç " + tarih + " tarihinde" : "son ödemeden itibaren en geç 15 gün içinde"} yapılır. Satıcı, son ödemeyi takiben tapuda hazır bulunmayı ve devri yapmayı taahhüt eder.`);
  const teslimZamani = val("alimSatimTeslimTarihi") ? val("alimSatimTeslimTarihi") + " tarihinde" : isTarim() && /satıcıya aittir/.test(val("tarimHasat")) ? "satıcının bu yılki hasadı tamamlamasından sonra" : "tapu devrinde";
  L.push(`Taşınmazın fiili teslimi ${teslimZamani} yapılır. Teslim tarihine kadar doğan emlak vergisi, aidat, elektrik, su ve benzeri borçlar satıcıya, sonrası alıcıya aittir.`);
  if (val("alimSatimTakasKonusu").trim()) {
    const tk = val("alimSatimTakasKonusu").trim();
    L.push(`Takas: Alıcı, satış bedelinin ${val("alimSatimTakasBedeli") || "taraflarca belirlenen"} tutarındaki kısmına mahsuben "${tk}" malını satıcıya devreder. Takas malının değeri taraflarca bu tutar olarak kabul edilmiştir; sonradan değer farkı talep edilemez.`);
    L.push(`Takas malının devir ve teslim zamanı: ${sentence(val("alimSatimTakasTeslim") || "tapu devri ile aynı gün")} Takas malı araç ise noterde, taşınmaz ise tapuda resmi devir yapılır; devir masrafları aksi yazılmadıkça devralan tarafa aittir.`);
    L.push("Alıcı, takas malı üzerinde rehin, haciz, ipotek, şerh, kredi, vergi veya trafik cezası borcu ve gizli ayıp bulunmadığını beyan eder. Aksi çıkarsa bu borç ve ayıpların bedeli alıcı tarafından ayrıca nakden ödenir.");
    L.push(`Takas malı süresinde devredilmez veya devri hukuken mümkün olmazsa alıcı, takas değerini satıcının yazılı talebinden itibaren ${ihtar} içinde nakden ödemekle yükümlüdür.`);
  }
  L.push("Taraflar, resmi satış işleminde satış bedelinin gerçek bedel üzerinden beyan edileceğini; eksik beyandan doğacak vergi, ceza ve sorumluluğun beyanda bulunan tarafa ait olacağını bildiklerini kabul eder.");
  return L.map((x, i) => `${i + 1}. ${x}`).join("\n");
}
function tarimHukumleri() {
  const L = [];
  L.push("Taşınmaz tarım arazisi niteliğindedir. Taraflar; 5403 sayılı Toprak Koruma ve Arazi Kullanımı Kanunu uyarınca tarım arazilerinin Bakanlıkça belirlenen asgari büyüklüklerin altında ifraz edilemeyeceğini, hisselendirilemeyeceğini ve pay/paydaş sayısının artırılamayacağını; gereken hallerde satış için İl/İlçe Tarım ve Orman Müdürlüğünün uygunluk yazısının alınacağını bildiklerini kabul eder. Mevzuat engeli nedeniyle resmi satış yapılamazsa taraflar aldıklarını karşılıklı olarak iade eder; bu halde cayma bedeli ve cezai şart uygulanmaz.");
  L.push(`Satıcı; arazinin ${val("tarimAlan") || "tapu kaydında yazılı alanda"} olduğunu${val("tarimAgac") ? " ve ağaç/ocak durumunun " + val("tarimAgac") + " olduğunu" : ""} beyan eder. Satış götürü (toptan) bedel üzerinden yapılmıştır; tapu alanı esastır, ağaç sayısındaki küçük farklar bedeli etkilemez.`);
  L.push(`Ürün ve hasat: ${sentence(val("tarimHasat"))} Ürün hakkı kimde ise hasada kadarki bakım, gübreleme, ilaçlama ve hasat giderleri de ona aittir.`);
  if (val("tarimKayit").trim()) L.push(sentence(val("tarimKayit")));
  if (/Hisseli/.test(val("tarimHisse"))) L.push(`Taşınmaz hisseli olup satışa konu pay ${val("tarimHisseOrani") || "tapuda yazılı paydır"}. Taraflar, diğer paydaşların yasal önalım (şufa) hakkı bulunduğunu (TMK 732 vd.) bildiklerini; önalım hakkı kullanılırsa bu sözleşmenin kendiliğinden sona ereceğini, satıcının aldığı bedelleri derhal iade edeceğini ve bu halde cayma bedeli ile cezai şartın uygulanmayacağını kabul eder.`);
  if (val("tarimSuYol").trim()) L.push(`Yol, su ve sınır durumu: ${sentence(val("tarimSuYol"))} Satıcı, komşu parsellerle bildiği bir sınır, yol veya su uyuşmazlığı bulunmadığını beyan eder.`);
  return L.map((x, i) => `${i + 1}. ${x}`).join("\n");
}
function satisEkBolumler() {
  return `<div class="articleTitle">ÖDEME, TAKAS, DEVİR VE TESLİME İLİŞKİN ÖZEL HÜKÜMLER</div><div class="clauseList">${clauseHtml(satisOzelHukumler())}</div>${isTarim() ? `<div class="articleTitle">TARIM ARAZİSİNE İLİŞKİN HÜKÜMLER</div><div class="clauseList">${clauseHtml(tarimHukumleri())}</div>` : ""}`;
}
function renderAlimSatim() {
  return `${commonHead("Taşınmaz Alım Satım / Kapora Sözleşmesi")}${partiesTable("Satıcı", "Alıcı")}${propertyTable()}${satisOdemeHtml()}<h2>Cayma, Cezai Şart ve Hizmet Bedeli</h2><table>${row("Cayma Bedeli", val("alimSatimCaymaBedeli"))}${row("Cezai Şart", val("alimSatimCezaiSart"))}${row("Emlak Hizmet Bedeli", val("alimSatimHizmetBedeli"))}${row("Komisyon Paylaşımı", val("alimSatimKomisyonPaylasimi"))}</table>${initials("Satıcı", "Alıcı")}<div class="articleTitle">ALIM SATIM / KAPORA SÖZLEŞME MADDELERİ</div><div class="clauseList">${clauseHtml(alimSatimMaddeleri)}</div>${satisEkBolumler()}${sectionIf("Alım Satım Ek Maddeleri", val("alimSatimEkMaddeler"))}${legalWarning("alimSatim")}${signs("Satıcı", "Alıcı")}`;
}
function satisVaadiMaddeleri() {
  const noter = val("satisVaadiNoterTarihi");
  return `1. Satış vaadinde bulunan taraf, yukarıda bilgileri yazılı taşınmazı formda belirtilen bedel, ödeme planı ve şartlarla satış vaadini kabul eden tarafa devretmeyi; karşı taraf da bedeli ödemeyi ve resmi devir işlemlerine katılmayı kabul eder.
2. Taraflar, taşınmaz satış vaadi sözleşmesinin noterde düzenleme şeklinde yapılmadıkça geçerli olmadığını (TMK 706, TBK 237, Noterlik Kanunu 60 ve 89) bildiklerini; işbu belgenin, ${noter ? "en geç " + noter + " tarihinde" : "taraflarca kararlaştırılan tarihte"} noterde düzenlenecek resmi satış vaadi sözleşmesine esas ön protokol olduğunu ve belirtilen tarihte notere giderek resmi sözleşmeyi bu belgedeki şartlarla imzalamayı taahhüt ettiklerini kabul eder. Resmi sözleşme yapılamazsa taraflar birbirlerinden aldıklarını iade eder.
3. Satış bedeli, kapora, peşinat, varsa takas ve vadeli ödeme planı yukarıda yazılıdır; ödemeye, takasa, devir ve teslime ilişkin özel hükümler aşağıda ayrıca düzenlenmiştir.
4. Kapora türü açıkça cayma parası olarak seçilmişse, haklı sebep olmaksızın işlemden dönen taraf için formda yazılı cayma bedeli uygulanır. Cayma bedeli boş bırakılmışsa bu hüküm uygulanmaz.
5. Cezai şart yazılmışsa; resmi işlem gününde hazır bulunmamak, ödeme planına uymamak, takyidat veya hukuki engel gizlemek, gerekli belgeyi vermemek, taşınmazı kararlaştırılan şekilde teslim etmemek gibi aykırılıklarda uygulanır.
6. Satış vaadinde bulunan taraf; taşınmazın tapu kaydı, malikliği, hisse durumu, imar/yapı kullanma durumu, ipotek, haciz, şerh, kira, aidat, vergi ve fiili kullanım durumuna ilişkin bilgileri doğru beyan ettiğini kabul eder.
7. Satış vaadini kabul eden taraf, taşınmazı görerek ve mevcut tapusal/fiili durumunu inceleyerek işlem yaptığını kabul eder. Gizli ayıp, hile, sahte beyan ve üçüncü kişi hakları saklıdır.
8. Tapu harcı, noter/şerh masrafı, döner sermaye, vergi, ekspertiz, kredi ve benzeri giderlerin kim tarafından karşılanacağı formda yazılıdır; boşsa taraflar resmi işlem öncesinde ayrıca yazılı kararlaştırır.
9. Taraflardan biri satış vaadinin tapuya şerhini talep ederse, şerh masrafı ve işlemleri formda belirtilen şekilde karşılanır. Şerh, tapu kütüğüne kaydedildiği tarihten itibaren beş yıl süreyle etkilidir (TMK 1009). Şerh verilmesi veya verilmemesi tarafların yasal haklarını ortadan kaldırmaz.
10. Emlak işletmesi tarafından tarafların bir araya getirilmesi, pazarlık, portföy, ilan, belge hazırlığı ve takip işlemlerinin yürütülmesi halinde hizmet bedeli doğar. Tarafların emlak işletmesini bertaraf ederek işlem yapması hizmet bedeli sorumluluğunu ortadan kaldırmaz.
11. Taraflar, tebligat adreslerinin formda yazılı adresler olduğunu; adres değişiklikleri yazılı bildirilmedikçe eski adrese yapılan bildirimlerin geçerli sayılacağını kabul eder.
12. Uyuşmazlıklarda dava şartı arabuluculuk, görevli mahkeme ve icra hükümleri saklı kalmak kaydıyla formda yazılı mahkeme ve icra daireleri yetkilidir.`;
}
function renderSatisVaadi() {
  return `${commonHead("Taşınmaz Satış Vaadi Sözleşmesi")}<div class="docSub">Noterde düzenleme şeklinde yapılacak resmi satış vaadi sözleşmesine esas ön protokol</div>${partiesTable("Satış Vaadinde Bulunan", "Satış Vaadini Kabul Eden")}${propertyTable()}${satisOdemeHtml()}<h2>Resmi Şekil, Şerh, Cayma ve Hizmet Bedeli</h2><table>${row("Resmi Şekil / Noter", val("satisVaadiResmiSekil"))}${row("Notere Gidilecek Son Tarih", val("satisVaadiNoterTarihi"))}${row("Tapuya Şerh", val("satisVaadiSerhDurumu"))}${row("Noter / Şerh Masraf Paylaşımı", val("satisVaadiMasrafPaylasimi"))}${row("Vaadin Yerine Getirilme Şartı", val("satisVaadiIfaSarti"))}${row("Cayma Bedeli", val("alimSatimCaymaBedeli"))}${row("Cezai Şart", val("alimSatimCezaiSart"))}${row("Emlak Hizmet Bedeli", val("alimSatimHizmetBedeli"))}${row("Komisyon Paylaşımı", val("alimSatimKomisyonPaylasimi"))}</table>${initials("Satış Vaadinde Bulunan", "Satış Vaadini Kabul Eden")}<div class="articleTitle">SATIŞ VAADİ SÖZLEŞME MADDELERİ</div><div class="clauseList">${clauseHtml(satisVaadiMaddeleri())}</div>${satisEkBolumler()}${sectionIf("Satış Vaadi Ek Maddeleri", val("satisVaadiEkMaddeler"))}${legalWarning("satisVaadi")}${signs("Satış Vaadinde Bulunan", "Satış Vaadini Kabul Eden")}`;
}
function yetkiMaddeleri(sale) {
  return `1. İş sahibi, yukarıda bilgileri yazılı taşınmazın ${sale ? "satış" : "kiralama"} pazarlaması için emlak işletmesini işbu sözleşmede yazılı süre ve şartlarla yetkilendirir.
2. Emlak işletmesi; ilan, pazarlama, fotoğraf/video, sosyal medya, müşteri görüşmesi, yer gösterme, teklif alma-verme ve belge hazırlık süreçlerini yürütür.
3. İş sahibi, taşınmaza ilişkin tapu, imar, yapı kullanma, aidat, vergi, takyidat, kiracı/oturum ve fiili kullanım bilgilerini doğru verdiğini kabul eder. Eksik veya yanlış beyandan doğacak sorumluluk iş sahibine aittir.
4. Yetki türü münhasır olarak belirlenmişse iş sahibi, yetki süresi içinde aynı taşınmaz için başka kişi/ofis üzerinden veya doğrudan işlem yapması halinde hizmet bedeli, cayma bedeli ve cezai şart hükümlerinden sorumlu olur.
5. Emlak işletmesi tarafından bulunan müşteriyle, iş sahibi veya yakınları/şirketleri/temsilcileri üzerinden doğrudan işlem yapılması emlak işletmesini bertaraf etme sayılır ve hizmet bedeli doğar.
6. Cayma bedeli ve cezai şart yazılmışsa; iş sahibinin haklı sebep olmadan pazarlamayı durdurması, müşteriyi gizlemesi, işlemden vazgeçmesi veya bilgi saklaması halinde uygulanır. Bu bedellerde mevzuattaki hizmet bedeli sınırları saklıdır.
7. Hizmet bedeli; ${sale ? "satışın gerçekleşmesi veya tarafların satış işleminde anlaşması" : "kiralama işleminin gerçekleşmesi veya kira sözleşmesinin imzalanması"} halinde muaccel olur.
8. Yetki süresi sonunda taraflar yazılı olarak yenileme yapmadıkça yetki sona erer; ancak yetki süresinde gösterilen/ilişki kurulan müşteriyle yapılan işlemlerde hizmet bedeli hakkı saklıdır.
${sale ? "9" : (val("yetkiKiraImza") === "Verilmez" ? kiraMalSahibiImzaMaddesi() : kiraImzaYetkisiMaddesi()) + "\n10"}. Taraflar tebligat adreslerinin formda yazılı adresler olduğunu, değişikliklerin yazılı bildirilmedikçe eski adrese yapılacak bildirimlerin geçerli olacağını kabul eder.`;
}
const DANISMAN_KEY = "emlakDanismanlar";
let remoteDanismanlar = [];
function danismanAdlari() {
  const names = [];
  const add = (n) => { n = String(n || "").trim(); if (n && !names.some((x) => trLower(x) === trLower(n))) names.push(n); };
  add(currentUser?.ad);
  add(val("ofisYetkili") || OFFICE_DEFAULTS.ofisYetkili);
  remoteDanismanlar.forEach(add);
  readJson(DANISMAN_KEY).forEach(add);
  getDrafts().forEach((d) => { add(d.yetkiKiraImzaDanisman); add(d.olusturanAd); });
  return names;
}
function fillDanismanOptions() {
  const sel = $("yetkiKiraImzaDanisman");
  if (!sel) return;
  const cur = sel.value === "__yeni" ? "" : sel.value;
  const names = danismanAdlari();
  if (cur && !names.some((n) => n === cur)) names.push(cur);
  sel.innerHTML = names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("") + '<option value="__yeni">+ Listede yok, yeni danışman ekle…</option>';
  sel.value = cur && names.includes(cur) ? cur : names[0] || "";
}
function addDanismanFromPrompt() {
  const name = (prompt("Danışmanın adı soyadı:") || "").trim();
  if (name) {
    writeJson(DANISMAN_KEY, [name, ...readJson(DANISMAN_KEY).filter((x) => trLower(x) !== trLower(name))].slice(0, 50));
    fillDanismanOptions();
    setVal("yetkiKiraImzaDanisman", name);
  } else fillDanismanOptions();
  render();
}
// Danışman listesi kullanıcı hesaplarından alınır (okuma izni yoksa yerel liste yeterli).
async function loadRemoteDanismanlar() {
  try {
    const { db, fs } = await firebaseDb();
    const snap = await fs.getDocs(fs.collection(db, "kullanicilar"));
    const arr = [];
    snap.forEach((x) => { const u = x.data() || {}; if (u.aktif !== false && u.ad) arr.push(u.ad); });
    remoteDanismanlar = arr.sort((a, b) => a.localeCompare(b, "tr"));
    fillDanismanOptions();
  } catch (e) { /* izin yoksa sessizce geç */ }
}
function kiraImzaDanismani() { const v = val("yetkiKiraImzaDanisman").trim(); return (v !== "__yeni" && v) || val("ofisYetkili").trim(); }
function kiraMalSahibiImzaMaddesi() {
  return `9. Kira sözleşmesinin imzalanması: İş sahibi, kira sözleşmesini bizzat imzalayacaktır; emlak işletmesine ve danışmanlarına iş sahibi adına kira sözleşmesi imzalama yetkisi verilmemiştir.
Emlak işletmesi; bulduğu kiracı adayını ve teklif edilen kira şartlarını iş sahibine bildirir, kira sözleşmesini hazırlar, imza ve teslim sürecini organize eder. İş sahibi, kendisine bildirilen kiracı adayı hakkında makul süre içinde olumlu ya da olumsuz cevap vermeyi kabul eder.
Kira sözleşmesinin iş sahibi tarafından bizzat imzalanması; emlak işletmesinin bulduğu, gösterdiği veya ilişki kurduğu kiracıyla yapılan kiralamada doğan hizmet bedeli hakkını ortadan kaldırmaz.`;
}
function kiraImzaYetkisiMaddesi() {
  const kim = kiraImzaDanismani();
  return `9. Kira sözleşmesini imzalama yetkisi: İş sahibi, emlak işletmesini ve işletme adına yetkili emlak danışmanını${kim ? " (" + kim + ")" : ""}; yukarıda bilgileri yazılı taşınmaz için yetki süresi içinde bulunan kiracıyla, formda yazılı ilan/hedef kira bedeli ve şartlarla kira sözleşmesini iş sahibi adına ve hesabına imzalamaya, kiracıyla kira şartlarını görüşmeye, kiralananı teslim etmeye ve teslim tutanağı düzenlemeye yetkili kılar. Bu yetkiyle imzalanan kira sözleşmesi iş sahibini bağlar; iş sahibi sözleşmeden doğan hak ve borçların kendisine ait olduğunu kabul eder.
Emlak danışmanı; formda yazılı kira bedelinin altında, farklı süre veya şartlarla ya da ek madde içeren bir kira sözleşmesini iş sahibinin yazılı (mesaj/e-posta dahil) onayı olmadan imzalayamaz. Kiracı adayının kimlik ve iletişim bilgileri sözleşme imzalanmadan önce iş sahibine bildirilir; imzalanan sözleşmenin bir nüshası iş sahibine gecikmeksizin teslim edilir.
Bu yetki, ayrıca yazılı olarak verilmedikçe kira bedeli ve depozitoyu iş sahibi adına tahsil etme, tahliye taahhüdü alma, kira sözleşmesini feshetme veya dava/icra takibi yapma yetkisi vermez. Resmi kurumlarda, e-Devlet kira sözleşmesi işlemlerinde veya üçüncü kişilerce vekaletname ya da dijital yetki istenmesi halinde iş sahibi gerekli yetkiyi vermeyi kabul eder. İş sahibi bu yetkiyi yazılı bildirimle her zaman geri alabilir; geri alma, bildirimden önce imzalanmış sözleşmeleri ve doğmuş hizmet bedelini etkilemez.`;
}
function renderYetki(type) {
  const sale = type === "yetkiSatis";
  return `${commonHead(sale ? "Satış Yetkilendirme Sözleşmesi" : "Kiralama Yetkilendirme Sözleşmesi")}${partiesTable("Mülk Sahibi", "Emlak İşletmesi")}${propertyTable()}<h2>Yetki ve Pazarlama Şartları</h2><table>${row(sale ? "İlan / Hedef Satış Bedeli" : "İlan / Hedef Kira Bedeli", val("yetkiIlanBedeli"))}${row("Yetki Süresi", val("yetkiSuresi"))}${row("Yetki Türü", val("yetkiTuru"))}${row("Hizmet Bedeli / Komisyon", val("yetkiHizmetBedeli"))}${row("Komisyon Paylaşımı", val("yetkiKomisyonPaylasimi"))}${row("Cayma Bedeli", val("yetkiCaymaBedeli"))}${row("Cezai Şart", val("yetkiCezaiSart"))}${row("Pazarlama / İlan Koşulları", val("yetkiPazarlama"))}${sale ? "" : row("Kira Sözleşmesini İmzalama Yetkisi", val("yetkiKiraImza") === "Verilmez" ? "Verilmedi; kira sözleşmesini mal sahibi kendisi imzalayacak (bkz. madde 9)" : "Verildi" + (kiraImzaDanismani() ? " — Yetkili danışman: " + kiraImzaDanismani() : "") + " (bkz. madde 9)")}</table>${initials2("Mülk Sahibi", "Emlak İşletmesi")}<div class="articleTitle">${sale ? "SATIŞ" : "KİRALAMA"} YETKİ SÖZLEŞME MADDELERİ</div><div class="clauseList">${clauseHtml(yetkiMaddeleri(sale))}</div>${sectionIf("Yetki Ek Maddeleri", val("yetkiEkMaddeler"))}${legalWarning(type)}${signs2("Mülk Sahibi", "Emlak İşletmesi")}`;
}
const yerGostermeMaddeleri = `1. Emlak işletmesi, yukarıda bilgileri yazılı taşınmazı müşteriye fiziki olarak, elektronik ortamda veya konum/ilan bilgisi paylaşımı yoluyla göstermiştir.
2. Taşınmaz gösterme hizmeti karşılığında ayrıca yer gösterme ücreti alınmaz; hizmet bedeli ancak satış/kiralama işleminin gerçekleşmesi halinde formda yazılı şartlara ve mevzuat sınırlarına göre doğar.
3. Müşteri, gösterilen taşınmazı emlak işletmesini devre dışı bırakarak doğrudan mal sahibi, yakınları, şirketi, ortağı, temsilcisi veya üçüncü kişiler üzerinden satın alır/kiralarsa hizmet bedelinden sorumlu olacağını kabul eder.
4. Takip süresi içinde aynı taşınmaza ilişkin doğrudan veya dolaylı işlem yapılması halinde, işlem emlak işletmesinin gösterme/aracılık faaliyeti sonucu gerçekleşmiş sayılır.
5. Müşteri, kendisine verilen adres, mal sahibi iletişim bilgisi, fiyat ve portföy bilgilerini üçüncü kişilerle paylaşamaz; paylaşım nedeniyle doğacak işlem ve zararlardan sorumludur.
6. Birden fazla taşınmaz gösterilmişse, her taşınmaz için gösterim bilgisi ayrıca yazılır ve müşteri imzası tüm gösterimleri kapsar.
7. Hizmet bedeli oranı/tutarı formda yazılıdır; boş bırakılmışsa mevzuattaki üst sınırlar aşılmamak üzere tarafların ayrıca imzaladığı aracılık/yetki hükümleri esas alınır.
8. Taraflar, bu belgenin taşınmazın gösterildiğini ve müşteri-portföy bağlantısını ispat için düzenlendiğini kabul eder.`;
function renderYerGosterme() {
  return `${commonHead("Taşınmaz Yer Gösterme Belgesi")}${partiesTable("Emlak İşletmesi", "Müşteri")}${propertyTable()}<h2>Gösterim Bilgileri</h2><table>${row("Gösterim Amacı", val("yerGostermeAmac"))}${row("Gösterim Tarihi / Saati", val("yerGostermeTarihi"))}${row("İlan / Satış / Kira Bedeli", val("yerGostermeBedel"))}${row("Takip Süresi", val("yerGostermeTakipSuresi"))}${row("Hizmet Bedeli / Komisyon", val("yerGostermeHizmetBedeli"))}${row("Gösterim Şekli", val("yerGostermeSekli"))}${row("Gösterim Notu", val("yerGostermeNot"))}${val("yerGostermeDigerTasinmazlar").trim() ? row("Aynı Gün Gösterilen Diğer Taşınmazlar", val("yerGostermeDigerTasinmazlar").trim()) : ""}</table>${initials2("Emlak İşletmesi", "Müşteri")}<div class="articleTitle">YER GÖSTERME MADDELERİ</div><div class="clauseList">${clauseHtml(yerGostermeMaddeleri)}</div>${sectionIf("Yer Gösterme Ek Maddeleri", val("yerGostermeEkMaddeler"))}${legalWarning("yerGosterme")}${signs2("Emlak İşletmesi", "Müşteri")}`;
}
const ortaklikMaddeleri = `1. Taraflar, yukarıda bilgileri yazılı taşınmaz/müşteri/iş için hizmet ortaklığı ve komisyon paylaşımı yapmak üzere anlaşmıştır.
2. Portföy sahibi ofis; taşınmaz bilgileri, mal sahibi irtibatı, yetki durumu ve portföy doğruluğundan, müşteri sahibi ofis ise müşteri bilgileri, talep ve ödeme yeterliliği konusunda bildiği bilgileri paylaşmaktan sorumludur.
3. Hizmet bedeli, formda yazılı oran/tutar üzerinden ve mevzuattaki üst sınırlar aşılmadan paylaşılır. Paylaşım oranı yazılmamışsa taraflar eşit paylaşımı kabul eder.
4. Taraflardan biri diğer tarafı devre dışı bırakarak müşteri/mal sahibi ile doğrudan işlem yaparsa, diğer tarafın komisyon payı, cayma bedeli ve varsa cezai şart alacağı saklıdır.
5. Taraflar, iş sahibinin hizmet ortaklığından bilgilendirilmesi ve gerekli belge/örneklerin süresinde gönderilmesi konusunda birlikte hareket eder.
6. Müşteri, portföy, fiyat, pazarlık, kimlik ve iletişim bilgileri gizlidir; taraflar bu bilgileri işin gereği dışında üçüncü kişilerle paylaşamaz.
7. Komisyon tahsilatı hangi ofis tarafından yapılırsa yapılsın, tahsil eden taraf diğer tarafın payını gecikmeksizin öder.
8. Uyuşmazlıklarda dava şartı arabuluculuk ve görevli mahkeme kuralları saklı kalmak kaydıyla formda yazılı mahkeme ve icra daireleri yetkilidir.`;
function renderOrtaklik() {
  return `${commonHead("Hizmet Ortaklığı / Komisyon Paylaşım Sözleşmesi")}${partiesTable("1. Emlak Ofisi", "2. Emlak Ofisi")}${propertyTable()}<h2>Ortaklık Şartları</h2><table>${row("Hizmet Bedeli", val("ortaklikHizmetBedeli"))}${row("Paylaşım Oranı", val("ortaklikOran"))}${row("Cayma Bedeli", val("ortaklikCaymaBedeli"))}${row("Cezai Şart", val("ortaklikCezaiSart"))}${row("Görev Paylaşımı", val("ortaklikGorevPaylasimi"))}${row("Portföy / Müşteri Notu", val("ortaklikNot"))}</table>${initials2("1. Emlak Ofisi", "2. Emlak Ofisi")}<div class="articleTitle">HİZMET ORTAKLIĞI MADDELERİ</div><div class="clauseList">${clauseHtml(ortaklikMaddeleri)}</div>${sectionIf("Ortaklık Ek Maddeleri", val("ortaklikEkMaddeler"))}${legalWarning("ortaklik")}${signs2("1. Emlak Ofisi", "2. Emlak Ofisi")}`;
}
function senetVar() { return /ayrı senet/.test(val("alimSatimSenet")); }
function sayiYazi(n) {
  n = Math.floor(Number(n) || 0);
  if (!n) return "sıfır";
  const b = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"], o = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];
  const grp = ["", "bin", "milyon", "milyar", "trilyon"];
  const uc = (x) => { const y = Math.floor(x / 100), z = Math.floor((x % 100) / 10), t = x % 10; return [y ? (y === 1 ? "yüz" : b[y] + " yüz") : "", o[z], b[t]].filter(Boolean).join(" "); };
  const parts = [];
  for (let i = 0; n > 0; i++, n = Math.floor(n / 1000)) {
    const k = n % 1000;
    if (k) parts.unshift([i === 1 && k === 1 ? "" : uc(k), grp[i]].filter(Boolean).join(" "));
  }
  return parts.join(" ");
}
function senetlerHtml() {
  const rows = getTaksitler().filter((x) => x && !isMiktarRow(x) && curAmount(x.tutar));
  if (!rows.length) return "";
  const borclu = val("party2Name") || "……………………", lehtar = val("party1Name") || "……………………";
  const yer = val("duzenlemeYeri") || "……………", tarih = val("tarih") || "……/……/………";
  return `<div class="senetBaslik">SENETLER — ${esc(val("sozlesmeNo"))} (${rows.length} adet; her biri ayrı kesilip borçlu tarafından imzalanır)</div>` + rows.map((x, i) => {
    const cur = rowCur(x), n = curAmount(x.tutar), curName = cur === "TL" ? "Türk Lirası" : DOVIZ[cur];
    return `<div class="bono"><div class="bonoTop"><b>BONO</b><span>No: ${i + 1}/${rows.length}</span><span>Vade: <b>${esc(x.tarih || "……/……/………")}</b></span><span class="bonoTutar">#${esc(n.toLocaleString("tr-TR"))},00 ${cur}#</span></div>`
      + `<div class="bonoText">İşbu bononun karşılığında <b>${esc(x.tarih || "……/……/………")}</b> tarihinde, lehtar <b>${esc(lehtar)}</b> veya emrühavalesine yukarıda yazılı <b>${esc(n.toLocaleString("tr-TR"))} ${curName}</b> (yazıyla: <b>${esc(sayiYazi(n))} ${curName}</b>) ödeyeceğim. Bedeli malen ahzolunmuştur.</div>`
      + `<div class="bonoGrid"><div><b>Ödeme yeri:</b> ${esc(yer)}</div><div><b>Düzenleme yeri / tarihi:</b> ${esc(yer)} / ${esc(tarih)}</div><div><b>Borçlu (düzenleyen):</b> ${esc(borclu)}</div><div><b>T.C. / Vergi No:</b> ${esc(val("party2Tc"))}</div><div class="span2"><b>Adres:</b> ${esc(val("party2Adres"))}</div></div>`
      + `<div class="bonoSign"><div>Borçlu imza</div><div>Kefil (aval) ad soyad / imza</div></div></div>`;
  }).join("");
}
function renderCopies(html, t) {
  const copies = t === "tahliye" ? 1 : 2;
  let out = "";
  for (let i = 1; i <= copies; i++) {
    out += `<section class="copy"><div class="copyStamp">${copies === 1 ? "Tek nüsha" : i + ". nüsha"}</div>${html}</section>`;
    if (i < copies) out += '<div class="pageBreak"></div>';
  }
  if ((t === "alimSatim" || t === "satisVaadi") && senetVar()) {
    const sh = senetlerHtml();
    if (sh) out += `<div class="pageBreak"></div><section class="copy senetCopy">${sh}</section>`;
  }
  return out;
}
let lastType = "kira";
function render() {
  const t = normalizeType(val("contractType"));
  if (val("contractType") !== t) setVal("contractType", t);
  lastType = t;
  const info = labels[t] || labels.kira;
  $("party1Label").textContent = info[0];
  $("party2Label").textContent = info[1];
  $("previewTitle").textContent = info[2];
  updateDetailGroups(t);
  updateSignatureLabels(t);
  let html;
  if (t === "kira") html = renderKira();
  else if (t === "tahliye") html = renderTahliye();
  else if (t === "alimSatim") html = renderAlimSatim();
  else if (t === "satisVaadi") html = renderSatisVaadi();
  else if (t === "yetkiSatis" || t === "yetkiKiralama") html = renderYetki(t);
  else if (t === "yerGosterme") html = renderYerGosterme();
  else html = renderOrtaklik();
  $("doc").innerHTML = renderCopies(html, t);
  checkMissing(t);
  updateFeeHints(t);
  updateEditState();
  if ($("kiraImzaDanismanField")) $("kiraImzaDanismanField").classList.toggle("hide", val("yetkiKiraImza") === "Verilmez");
  if ($("tarimFields")) $("tarimFields").classList.toggle("hide", !isTarim());
  if ($("ayniFields")) $("ayniFields").classList.toggle("hide", !getTaksitler().some(isUrunRow));
  if ($("altinFields")) $("altinFields").classList.toggle("hide", !getTaksitler().some(isAltinRow));
  if ($("tgMiktar")) {
    $("tgMiktar").classList.toggle("hide", val("tgTur") === "TL");
    $("tgMiktar").placeholder = val("tgTur") === "Urun" ? "Vade başına kg (örn 20000)" : val("tgTur") === "Altin" ? "Vade başına gram (örn 250)" : `Vade başına ${val("tgTur")} tutarı`;
  }
  updateOdemeOzet();
}
let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}
function updateDetailGroups(t) {
  document.querySelectorAll(".detailGroup").forEach((g) => g.classList.toggle("hide", !(g.dataset.contracts || "").split(",").includes(t)));
}
const FIELD_NAMES = {
  tarih: "Düzenleme tarihi", party1Name: "1. taraf adı", party2Name: "2. taraf adı", tasinmazAdres: "Taşınmaz adresi", aylikKira: "Aylık kira",
  kiraBaslangic: "Kira başlangıcı", alimSatimSatisBedeli: "Satış bedeli", tahliyeKiraBaslangic: "Kira başlangıcı", tahliyeTarihi: "Tahliye tarihi",
  yetkiIlanBedeli: "İlan/hedef bedel", yerGostermeTarihi: "Gösterim tarihi", ortaklikOran: "Paylaşım oranı",
};
function checkMissing(t) {
  const req = ["tarih", "party1Name", "party2Name", "tasinmazAdres"];
  if (t === "kira") req.push("aylikKira", "kiraBaslangic");
  if (t === "tahliye") req.push("tahliyeKiraBaslangic", "tahliyeTarihi");
  if (t === "alimSatim" || t === "satisVaadi") req.push("alimSatimSatisBedeli");
  if (t === "yetkiSatis" || t === "yetkiKiralama") req.push("yetkiIlanBedeli");
  if (t === "yerGosterme") req.push("yerGostermeTarihi");
  if (t === "ortaklik") req.push("ortaklikOran");
  const info = labels[t] || labels.kira;
  const miss = req.filter((id) => !val(id).trim()).map((id) => (id === "party1Name" ? info[0] : id === "party2Name" ? info[1] : FIELD_NAMES[id] || id));
  const warns = [], errs = [];
  for (const [id, who] of [["party1Tc", info[0]], ["party2Tc", info[1]]]) {
    const v = digitsOnly(val(id));
    if (v.length === 11 && !isValidTC(v)) warns.push(`${who} T.C. kimlik numarası geçersiz görünüyor`);
  }
  if (t === "tahliye") {
    const kb = parseTrDate(val("tahliyeKiraBaslangic")), dz = parseTrDate(val("tahliyeDuzenlemeTarihi")), th = parseTrDate(val("tahliyeTarihi"));
    if (kb && dz && dz <= kb) warns.push("Tahliye taahhüdü kira başlangıcıyla aynı gün veya önce düzenlenmiş; Yargıtay uygulamasına göre geçersiz sayılabilir");
    if (dz && th && th <= dz) warns.push("Tahliye tarihi, taahhütname tarihinden sonra olmalı");
  }
  if (t === "alimSatim" || t === "satisVaadi") {
    const h = odemeHesap();
    if (h.dovizVar && !dovizSerbest()) errs.push("Türkiye'de yerleşik kişiler arasında taşınmaz satış bedeli döviz cinsinden veya dövize endeksli kararlaştırılamaz (32 sayılı Karar Tebliği md. 8). Dövizli vadeleri TL'ye çevirin");
    if (h.altinVar && !dovizSerbest()) warns.push("Altın cinsinden taşınmaz bedelinin yerleşikler arasında 32 sayılı Karar'a uygunluğu tartışmalı; kullanmadan önce avukata danışın");
    if (h.dovizVar) {} else if (h.farkBilinmiyor) warns.push("Fındık/altın için hesap fiyatı girilmedi; toplamın satış bedeline eşitliği kontrol edilemiyor");
    else if (h.bedel && h.taksitler.length && h.fark !== 0) warns.push(`Ödemeler toplamı satış bedeline eşit değil (${h.fark > 0 ? money(h.fark) + " eksik" : money(-h.fark) + " fazla"})`);
    if (val("alimSatimTakasKonusu").trim() && !amountOf(val("alimSatimTakasBedeli"))) warns.push("Takas malının değeri yazılmamış");
    if (isTarim() && /Hisseli/.test(val("tarimHisse")) && !val("tarimHisseOrani").trim()) warns.push("Satılan hisse oranı yazılmamış");
    if (t === "satisVaadi" && !val("satisVaadiNoterTarihi").trim()) warns.push("Notere gidilecek son tarih yazılmamış");
  }
  if (t === "kira") {
    const kira = amountOf(val("aylikKira")), dep = amountOf(val("depozito"));
    if (kira && dep > kira * 3) warns.push("Depozito üç aylık kirayı aşıyor (TBK 342)");
    if (kefilliMi() && !amountOf(val("kefilAzami"))) warns.push("Kefilin azami sorumluluk tutarı yazılmamış (TBK 583)");
    const kv = digitsOnly(val("kefilTc"));
    if (kv.length === 11 && !isValidTC(kv)) warns.push("Kefil T.C. kimlik numarası geçersiz görünüyor");
  }
  let html = "";
  if (errs.length) html += `<div class="issues err"><b>Hukuki engel:</b> ${esc(errs.join(" • "))}</div>`;
  if (miss.length) html += `<div class="issues err"><b>Eksik:</b> ${esc(miss.join(", "))}</div>`;
  if (warns.length) html += `<div class="issues warn"><b>Kontrol:</b> ${esc(warns.join(" • "))}</div>`;
  $("missingBox").innerHTML = html;
  const st = $("statusText").parentElement;
  st.classList.toggle("ok", !miss.length && !warns.length && !errs.length);
  st.classList.toggle("warn", !!(miss.length || warns.length || errs.length));
  $("statusText").textContent = errs.length ? "Hukuki engel var" : miss.length ? `${miss.length} eksik alan` : warns.length ? "Kontrol önerilir" : "Çıktı almaya hazır";
}
// Taşınmaz Ticareti Hakkında Yönetmelik: satışta toplam %4, kiralamada bir aylık kira (KDV hariç) üst sınır;
// aksi yazılı kararlaştırılmadıkça taraflar arasında eşit paylaşılır.
function feeCaps(kind, base) {
  if (!base) return null;
  const total = kind === "satis" ? base * 0.04 : base;
  return { total, side: total / 2 };
}
function feeHintHtml(kind, base, targetId) {
  const c = feeCaps(kind, base);
  if (!c) return "";
  const what = kind === "satis" ? "satış bedelinin %4'ü" : "bir aylık kira bedeli";
  return `<span>Yasal üst sınır (KDV hariç): toplam <b>${money(c.total)}</b> (${what}); aksi kararlaştırılmadıkça taraf başına <b>${money(c.side)}</b>.</span><button class="linkBtn" type="button" data-fee-target="${targetId}" data-fee-value="${Math.round(c.side)}">Taraf payını yaz</button>`;
}
function updateFeeHints(t) {
  const hs = $("feeHintSatis"), hy = $("feeHintYetki");
  if (hs) {
    const h = feeHintHtml("satis", amountOf(val("alimSatimSatisBedeli")), "alimSatimHizmetBedeli");
    hs.innerHTML = h; hs.classList.toggle("hide", !h);
  }
  if (hy) {
    const h = feeHintHtml(t === "yetkiKiralama" ? "kira" : "satis", amountOf(val("yetkiIlanBedeli")), "yetkiHizmetBedeli");
    hy.innerHTML = h; hy.classList.toggle("hide", !h);
  }
}

/* ---------- Vadeli ödeme planı düzenleyicisi ---------- */
function turOptions(cur) {
  const opts = [["TL", "TL"], ["Urun", "Fındık"], ["Altin", "Altın"]];
  if (dovizSerbest() || DOVIZ[cur]) opts.push(["USD", "USD"], ["EUR", "EUR"]);
  return opts.map(([v, t]) => `<option value="${v}"${v === cur ? " selected" : ""}>${t}</option>`).join("");
}
function refreshTurOptions() {
  const tg = $("tgTur");
  if (tg) {
    const cur = tg.value;
    tg.innerHTML = '<option value="TL">TL olarak</option><option value="Urun">Fındık olarak</option><option value="Altin">Altın olarak</option>' + (dovizSerbest() ? '<option value="USD">USD olarak</option><option value="EUR">EUR olarak</option>' : "");
    tg.value = [...tg.options].some((o) => o.value === cur) ? cur : "TL";
  }
}
function renderTaksitEditor() {
  refreshTurOptions();
  const box = $("taksitEditor");
  if (!box) return;
  const arr = getTaksitler();
  box.innerHTML = (arr.length ? '<div class="taksitHead"><span>Vade tarihi</span><span>Tür</span><span>Tutar / miktar</span><span>Not</span><span></span></div>' : '<div class="hint">Vadeli ödeme yok. Satır ekleyin veya kalan tutarı aşağıdan otomatik taksitlendirin.</div>')
    + arr.map((x, i) => {
      const u = isMiktarRow(x), g = isAltinRow(x);
      return `<div class="taksitRow"><input class="trDate" data-ti="${i}" data-tk="tarih" value="${esc(x.tarih || "")}" placeholder="GG.AA.YYYY" /><select class="trTur" data-ti="${i}" data-tk="tur">${turOptions(x.tur || "TL")}</select><input class="trVal moneyInputReady" data-ti="${i}" data-tk="${u ? "miktar" : "tutar"}" value="${esc(u ? x.miktar || "" : x.tutar || "")}" placeholder="${g ? "Gram" : u ? "Miktar (kg)" : "Tutar (" + rowCur(x) + ")"}" inputmode="numeric" /><input class="trNot" data-ti="${i}" data-tk="not" value="${esc(x.not || "")}" placeholder="Örn: Banka / hasat sonrası" /><button type="button" class="iconBtn trDel" title="Satırı sil" data-tdel="${i}">✕</button></div>`;
    }).join("")
    + '<button type="button" class="linkBtn" onclick="addTaksit()">+ Vade satırı ekle</button>';
  updateOdemeOzet();
}
function updateOdemeOzet() {
  const el = $("odemeOzet");
  if (!el) return;
  const h = odemeHesap();
  if (!h.bedel) { el.innerHTML = ""; return; }
  const part = (k, v) => (v ? `<span>${k}: <b>${money(v)}</b></span>` : "");
  const urun = h.urunKg ? `<span>Fındık: <b>${esc(kgText(h.urunKg))}</b>${h.fiyat ? " ≈ " + money(h.urunTL) : ""}</span>` : "";
  const dvz = Object.keys(h.doviz).map((c) => `<span>${c}: <b>${fmtCur(h.doviz[c], c)}</b></span>`).join("");
  const alt = h.altinGr ? `<span>Altın: <b>${formatGr(String(h.altinGr))}</b>${h.altinFiyat ? " ≈ " + money(h.altinTL) : ""}</span>` : "";
  const durum = h.dovizVar ? "Dövizli vadeler TL toplamına katılmadı" : h.farkBilinmiyor ? (h.altinVar && !h.altinFiyat ? "Altının TL karşılığı için hesap fiyatı (TL/gram) girin" : "Fındığın TL karşılığı için hesap fiyatı girin") : h.fark === 0 ? "Toplam satış bedeline eşit ✓" : h.fark > 0 ? `Planlanmamış kalan: <b>${money(h.fark)}</b>` : `Fazla planlanan: <b>${money(-h.fark)}</b>`;
  el.innerHTML = `${part("Kapora", h.kapora)}${part("Peşinat", h.pesinat)}${part("Takas", h.takas)}${part("Vadeli TL", h.vadeli)}${dvz}${urun}${alt}<span class="${h.fark === 0 && !h.farkBilinmiyor ? "ok" : "bad"}">${durum}</span>`;
}
function addTaksit() { const a = getTaksitler(); const last = a[a.length - 1]; a.push({ tarih: "", tur: last && last.tur === "Urun" ? "Urun" : "TL", tutar: "", miktar: "", not: "" }); setTaksitler(a); renderTaksitEditor(); render(); }
function removeTaksit(i) { const a = getTaksitler(); a.splice(i, 1); setTaksitler(a); renderTaksitEditor(); render(); }
function addMonths(d, n) {
  const r = new Date(d.getFullYear(), d.getMonth() + n, 1);
  r.setDate(Math.min(d.getDate(), new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate()));
  return r;
}
function generateTaksitler() {
  const n = parseInt(val("tgAdet"), 10), ilk = parseTrDate(val("tgIlk")), step = parseInt(val("tgAralik"), 10) || 1, urun = val("tgTur") === "Urun", altin = val("tgTur") === "Altin", dvz = DOVIZ[val("tgTur")] ? val("tgTur") : "";
  const h = odemeHesap();
  if (!n || n < 1 || n > 120) { toast("Vade sayısını girin (1-120).", "warn"); return; }
  if (!ilk) { toast("İlk vade tarihini GG.AA.YYYY olarak girin.", "warn"); return; }
  let perKg = 0, lastKg = 0, perDvz = 0, perGr = 0, lastGr = 0;
  if (altin) {
    perGr = grOf(val("tgMiktar"));
    if (perGr) lastGr = perGr;
    else if (h.altinFiyat && h.kalanVade > 0) { const totalGr = Math.round(h.kalanVade / h.altinFiyat); perGr = Math.floor(totalGr / n); lastGr = totalGr - perGr * (n - 1); }
    else { toast("Vade başına gram yazın veya önce altın hesap fiyatını (TL/gram) girin.", "warn"); return; }
  } else if (dvz) {
    perDvz = curAmount(val("tgMiktar"));
    if (!perDvz) { toast(`Vade başına ${dvz} tutarını yazın.`, "warn"); return; }
  } else if (urun) {
    perKg = kgOf(val("tgMiktar"));
    if (perKg) lastKg = perKg;
    else if (h.fiyat && h.kalanVade > 0) { const totalKg = Math.round(h.kalanVade / h.fiyat); perKg = Math.floor(totalKg / n); lastKg = totalKg - perKg * (n - 1); }
    else { toast("Vade başına kg yazın veya önce hesap fiyatını (TL/kg) girin.", "warn"); return; }
  } else {
    if (!h.bedel) { toast("Önce satış bedelini girin.", "warn"); return; }
    if (h.kalanVade <= 0) { toast("Kapora, peşinat ve takas düşüldükten sonra taksitlendirilecek tutar kalmıyor.", "warn"); return; }
  }
  if (getTaksitler().length && !confirm("Mevcut vade satırları silinip yeniden oluşturulsun mu?")) return;
  const base = Math.floor(h.kalanVade / n), a = [];
  for (let i = 0; i < n; i++) {
    const tarih = addMonths(ilk, i * step).toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" });
    if (altin) a.push({ tarih, tur: "Altin", miktar: formatGr(String(i === n - 1 ? lastGr : perGr)), tutar: "", not: "Altın veya TL karşılığı" });
    else if (dvz) a.push({ tarih, tur: dvz, tutar: formatCur(String(perDvz), dvz), miktar: "", not: "Senetle ödeme" });
    else if (urun) a.push({ tarih, tur: "Urun", miktar: formatKg(String(i === n - 1 ? lastKg : perKg)), tutar: "", not: "Hasat sonrası teslim" });
    else a.push({ tarih, tur: "TL", tutar: formatTL(String(i === n - 1 ? h.kalanVade - base * (n - 1) : base)), miktar: "", not: "Banka havalesi" });
  }
  setTaksitler(a);
  renderTaksitEditor();
  render();
}

/* ---------- Form durumu ---------- */
let editingExistingNo = "";
function setData(data) {
  data = { ...defaultData(normalizeType(data?.contractType || "kira")), ...migrateData(data) };
  fillDanismanOptions();
  for (const id of CONTRACT_FIELDS) {
    const el = $(id), v = data[id] ?? "";
    if (el && el.tagName === "SELECT" && v && ![...el.options].some((o) => o.value === v)) el.add(new Option(v, v), el.options.length - (id === "yetkiKiraImzaDanisman" ? 1 : 0));
    setVal(id, v);
  }
  if (!val("yetkiKiraImzaDanisman") || val("yetkiKiraImzaDanisman") === "__yeni") fillDanismanOptions();
  normalizeMoneyFields();
  renderTaksitEditor();
  render();
  loadSignaturesToCanvas();
}
function updateEditState() {
  const chip = $("editState"), no = $("noChip");
  if (no) no.textContent = val("sozlesmeNo") || "-";
  if (chip) {
    const editing = !!editingExistingNo && editingExistingNo === val("sozlesmeNo");
    chip.textContent = editing ? "Kayıtlı sözleşme düzenleniyor" : "Yeni sözleşme (kaydedilmedi)";
    chip.classList.toggle("editing", editing);
  }
  const os = $("officeSummary");
  if (os) os.textContent = [val("ofisAdi"), val("ofisYetkili")].filter(Boolean).join(" • ");
}
function formHasUserData() { return ["party1Name", "party2Name", "tasinmazAdres", "party1Tc", "party2Tc"].some((id) => val(id).trim()); }
function setContract(t) {
  editingExistingNo = "";
  setData(defaultData(normalizeType(t)));
}
function startNewContract() {
  editingExistingNo = "";
  setData(defaultData(val("contractType") || "kira"));
  activateTab("form");
}
function newDraft() {
  if (formHasUserData() && !confirm("Form temizlenip yeni sözleşme açılsın mı? Kaydedilmemiş değişiklikler kaybolur.")) return;
  startNewContract();
}

/* ---------- Ana sayfa ve hatırlatmalar ---------- */
let homeQueued = false;
function renderHomeSoon() { if (homeQueued) return; homeQueued = true; setTimeout(() => { homeQueued = false; renderHome(); }, 0); }
const REM_DONE_KEY = "emlakHatirlatmaTamam";
const REM_PAST_DAYS = 90, REM_AHEAD_DAYS = 60;
let remFilter = "all";
function dayStart(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function fmtDate(d) { return d.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" }); }
function isoDay(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function daysFromToday(d) { return Math.round((dayStart(d) - dayStart(new Date())) / 86400000); }
// "6 ay", "1 yıl", "45 gün" veya tarih → başlangıca eklenmiş bitiş tarihi
function addDuration(start, text) {
  const t = String(text || "");
  const direct = parseTrDate(t);
  if (direct) return direct;
  if (!start) return null;
  let m = t.match(/(\d+)\s*(yıl|yil|sene)/i);
  if (m) return addMonths(start, 12 * +m[1]);
  m = t.match(/(\d+)\s*ay/i);
  if (m) return addMonths(start, +m[1]);
  m = t.match(/(\d+)\s*gün/i);
  if (m) { const d = new Date(start); d.setDate(d.getDate() + +m[1]); return d; }
  return null;
}
function getRemDone() { try { return new Set(JSON.parse(localStorage.getItem(REM_DONE_KEY) || "[]")); } catch (e) { return new Set(); } }
function setRemDone(set) { try { localStorage.setItem(REM_DONE_KEY, JSON.stringify([...set].slice(-2000))); } catch (e) {} }
function buildReminders() {
  const out = [];
  const add = (r) => { if (r.date && !isNaN(r.date)) out.push({ ...r, key: `${r.ref}|${r.kind}|${isoDay(r.date)}` }); };
  for (const d of getDrafts().filter(isRealContractRecord)) {
    const no = d.sozlesmeNo, t = d.contractType, p1 = d.party1Name || "", p2 = d.party2Name || "";
    const base = { ref: no, no, type: t, open: no };
    if (t === "alimSatim" || t === "satisVaadi") {
      let rows = [];
      try { rows = JSON.parse(d.alimSatimTaksitler || "[]") || []; } catch (e) {}
      rows.forEach((x, i) => {
        const dt = parseTrDate(x && x.tarih);
        if (!dt) return;
        const what = x.tur === "Urun" ? `${x.miktar || ""} ${trLower(d.ayniUrun || "fındık")} teslimi` : x.tur === "Altin" ? `${x.miktar || ""} altın ödemesi` : `${x.tutar || ""} ödeme`;
        const senet = /ayrı senet/.test(d.alimSatimSenet || "") && x.tur !== "Urun" && x.tur !== "Altin";
        add({ ...base, kind: "vade" + i, date: dt, icon: x.tur === "Urun" ? "🌰" : x.tur === "Altin" ? "🪙" : "💰", title: `${i + 1}. vade: ${what}${senet ? " (senet)" : ""}`, who: p2, phone: d.party2Tel });
      });
      if (parseTrDate(d.alimSatimDevirTarihi)) add({ ...base, kind: "tapu", date: parseTrDate(d.alimSatimDevirTarihi), icon: "🏛️", title: "Tapu devri", who: `${p1} → ${p2}`, phone: d.party1Tel });
      if (parseTrDate(d.alimSatimTeslimTarihi)) add({ ...base, kind: "teslim", date: parseTrDate(d.alimSatimTeslimTarihi), icon: "🔑", title: "Taşınmazın fiili teslimi", who: `${p1} → ${p2}`, phone: d.party1Tel });
      if (t === "satisVaadi" && parseTrDate(d.satisVaadiNoterTarihi)) add({ ...base, kind: "noter", date: parseTrDate(d.satisVaadiNoterTarihi), icon: "📜", title: "Notere gidilecek son gün (satış vaadi)", who: `${p1} / ${p2}`, phone: d.party1Tel });
    }
    if (t === "kira") {
      const start = parseTrDate(d.kiraBaslangic);
      if (start) {
        // Bir sonraki (veya yakın geçmişteki) kira yılı dönümü: artış ve uzama/bildirim zamanı
        const now = dayStart(new Date());
        for (let y = 1; y <= 30; y++) {
          const ann = addMonths(start, 12 * y);
          const diff = daysFromToday(ann);
          if (diff < -REM_PAST_DAYS) continue;
          if (diff > 400) break;
          add({ ...base, kind: "kirayil" + y, date: ann, icon: "📈", title: `Kira ${y}. yılını dolduruyor — artış (TÜFE 12 aylık ort.) ve yenileme`, who: `${p1} / ${p2}`, phone: d.party2Tel });
          const notice = new Date(ann); notice.setDate(notice.getDate() - 15);
          if (notice >= now || daysFromToday(notice) >= -REM_PAST_DAYS) add({ ...base, kind: "kirabildirim" + y, date: notice, icon: "✉️", title: "Kira yılı bitimine 15 gün: kiracı fesih bildirimi süresi (TBK 347)", who: p2, phone: d.party2Tel });
        }
      }
      const end = parseTrDate(d.kiraBitis);
      if (end) add({ ...base, kind: "kirabitis", date: end, icon: "🏁", title: "Kira sözleşmesi süresi bitiyor", who: `${p1} / ${p2}`, phone: d.party2Tel });
    }
    if (t === "tahliye" && parseTrDate(d.tahliyeTarihi)) add({ ...base, kind: "tahliye", date: parseTrDate(d.tahliyeTarihi), icon: "🚪", title: "Taahhüt edilen tahliye tarihi (1 ay içinde icra takibi yapılabilir)", who: p2, phone: d.party2Tel });
    if (t === "yetkiSatis" || t === "yetkiKiralama") {
      const end = addDuration(parseTrDate(d.tarih), d.yetkiSuresi);
      if (end) add({ ...base, kind: "yetki", date: end, icon: "📝", title: `${t === "yetkiSatis" ? "Satış" : "Kiralama"} yetkisinin süresi doluyor — yenileme görüşmesi`, who: p1, phone: d.party1Tel });
    }
    if (t === "yerGosterme") {
      const end = addDuration(parseTrDate(d.yerGostermeTarihi) || parseTrDate(d.tarih), d.yerGostermeTakipSuresi);
      if (end) add({ ...base, kind: "takip", date: end, icon: "👁️", title: "Yer gösterme takip süresi bitiyor (doğrudan işlem kontrolü)", who: p2, phone: d.party2Tel });
    }
  }
  for (const c of getCariRecords()) {
    if (c.durum !== "bekliyor") continue;
    const dt = parseTrDate(c.vade);
    if (!dt) continue;
    add({ ref: c.id, kind: "cari", date: dt, icon: c.tur === "gider" ? "📤" : "📥", title: `${CARI_TUR[c.tur] || c.tur}: ${c.tutar || money(c.tutarNum)} — ${c.kategori || ""}`, who: c.kisi, no: c.sozlesmeNo || "", cari: c.id });
  }
  for (const m of getMusteriList()) {
    if (!isMusAktif(m)) continue;
    const dt = parseTrDate(m.musSonrakiArama);
    if (dt) add({ ref: m.id, kind: "ara", date: dt, icon: "📞", title: `Müşteriyi ara: ${m.musAd}`, who: musTalepOzet(m), phone: m.musTel, mus: m.id });
  }
  const done = getRemDone();
  return out
    .map((r) => ({ ...r, diff: daysFromToday(r.date), done: done.has(r.key) }))
    .filter((r) => r.diff >= -REM_PAST_DAYS && r.diff <= REM_AHEAD_DAYS)
    .sort((a, b) => a.date - b.date);
}
function remWhen(diff) {
  if (diff === 0) return "Bugün";
  if (diff === 1) return "Yarın";
  if (diff < 0) return `${-diff} gün gecikti`;
  return `${diff} gün sonra`;
}
function renderHome() {
  const box = $("remList");
  if (!box) return;
  const all = buildReminders();
  const open = all.filter((r) => !r.done);
  const late = open.filter((r) => r.diff < 0), soon7 = open.filter((r) => r.diff >= 0 && r.diff <= 7), soon30 = open.filter((r) => r.diff >= 0 && r.diff <= 30);
  const urgent = late.length + open.filter((r) => r.diff === 0).length;
  if ($("navRemCount")) $("navRemCount").textContent = urgent || "";
  if ($("bnRemCount")) $("bnRemCount").classList.toggle("on", urgent > 0);
  const now = new Date();
  if ($("homeHello")) $("homeHello").textContent = currentUser?.ad ? `Merhaba, ${currentUser.ad}` : "Merhaba";
  if ($("homeDate")) $("homeDate").textContent = now.toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + (urgent ? ` • ${urgent} acil hatırlatma` : "");
  // Özet kartları
  const drafts = getDrafts().filter(isRealContractRecord);
  const thisMonth = drafts.filter((d) => { const t = parseTrDate(d.tarih); return t && t.getMonth() === now.getMonth() && t.getFullYear() === now.getFullYear(); }).length;
  let alacak = 0, gelirAy = 0, giderAy = 0;
  getCariRecords().forEach((x) => {
    const n = Number(x.tutarNum || cariAmount(x.tutar) || 0), t = parseTrDate(x.tarih);
    if (x.durum === "iptal") return;
    if (x.tur === "alacak" && x.durum !== "tamam") alacak += n;
    if (t && t.getMonth() === now.getMonth() && t.getFullYear() === now.getFullYear()) {
      if (x.tur === "gider") giderAy += n; else if (x.tur === "gelir" || x.tur === "tahsilat") gelirAy += n;
    }
  });
  const kpi = (label, v, cls = "", nav = "") => `<div class="kpi ${cls}"${nav ? ` data-act="hnav" data-to="${nav}" role="button"` : ""}><span>${label}</span><b>${v}</b></div>`;
  $("homeKpis").innerHTML = kpi("Gecikmiş hatırlatma", late.length, late.length ? "kpiBad" : "", "") + kpi("Önümüzdeki 7 gün", soon7.length, soon7.length ? "kpiWarn" : "") + kpi("Bu ay sözleşme", `${thisMonth}<small> / ${drafts.length} toplam</small>`, "", "archive") + kpi("Aktif portföy", getQuickList().filter(isPortAcik).length, "", "quick") + kpi("Aktif müşteri", getMusteriList().filter(isMusAktif).length, "", "musteri") + kpi("Bekleyen alacak", money(alacak), "", "cari");
  // Filtre
  document.querySelectorAll("#remFilters [data-rf]").forEach((b) => b.classList.toggle("on", b.dataset.rf === remFilter));
  const list = remFilter === "late" ? late : remFilter === "7" ? soon7 : remFilter === "30" ? soon30 : remFilter === "done" ? all.filter((r) => r.done) : open;
  box.innerHTML = list.length ? list.map((r) => {
    const cls = r.done ? "done" : r.diff < 0 ? "late" : r.diff <= 7 ? "soon" : "";
    const tel = String(r.phone || "").replace(/[^\d+]/g, "");
    return `<div class="rem ${cls}"><div class="remIcon">${r.icon}</div><div class="remBody"><div class="remTitle">${esc(r.title)}</div><div class="remMeta"><b>${esc(fmtDate(r.date))}</b> • ${esc(remWhen(r.diff))}${r.who ? " • " + esc(r.who) : ""}${r.no ? ` • <span class="mono">${esc(r.no)}</span>` : ""}</div></div><div class="remActions">${tel ? `<a class="iconBtn" href="tel:${esc(tel)}" title="Ara"><svg class="ic"><use href="#i-phone"/></svg></a>` : ""}<button class="iconBtn" title="Takvime ekle" data-act="rcal" data-key="${esc(r.key)}"><svg class="ic"><use href="#i-cal"/></svg></button>${r.cari ? `<button class="btn ghost sm" data-act="rcari" data-id="${esc(r.cari)}">Aç</button>` : r.mus ? `<button class="btn ghost sm" data-act="mopen" data-id="${esc(r.mus)}">Aç</button>` : `<button class="btn ghost sm" data-act="ropen" data-no="${esc(r.open)}">Aç</button>`}<button class="btn sm ${r.done ? "ghost" : "ok"}" data-act="rdone" data-key="${esc(r.key)}" title="${r.done ? "Geri al" : "Tamamlandı"}"><svg class="ic"><use href="#i-check"/></svg>${r.done ? "Geri al" : ""}</button></div></div>`;
  }).join("") : `<div class="empty">${remFilter === "done" ? "Tamamlanan hatırlatma yok." : "Bu aralıkta hatırlatma yok. 🎉"}</div>`;
  // Son sözleşmeler
  const rec = $("homeRecent");
  if (rec) {
    const last = drafts.slice().sort((a, b) => parseSyncTime(b) - parseSyncTime(a)).slice(0, 6);
    rec.innerHTML = last.length ? last.map((x) => `<div class="rec"><div class="recMain"><span class="typeBadge ${esc(x.contractType)}">${esc(TYPE_SHORT[x.contractType] || "SÖZ")}</span><div><div class="recTitle">${esc(recordTitle(x))}</div><div class="recMeta"><span class="mono">${esc(x.sozlesmeNo)}</span> • ${esc(x.tarih || "")}</div></div></div><div class="recActions"><button class="btn ghost sm" data-act="open" data-no="${esc(x.sozlesmeNo)}">Aç</button></div></div>`).join("") : '<div class="empty">Henüz sözleşme yok. Yukarıdaki "Hızlı başlat" ile ilk sözleşmenizi hazırlayın.</div>';
  }
}
function toggleRemDone(key) {
  const s = getRemDone();
  if (s.has(key)) s.delete(key); else s.add(key);
  setRemDone(s);
  renderHome();
}
function startContractOfType(t) {
  if (formHasUserData() && !confirm("Formdaki kaydedilmemiş bilgiler temizlenip yeni sözleşme açılsın mı?")) return;
  editingExistingNo = "";
  setData(defaultData(t));
  activateTab("form");
}
/* Takvim: Android'de telefonun takvim uygulaması, tarayıcıda Google Takvim; toplu aktarım .ics dosyası */
function remDescription(r) { return [r.title, r.who, r.no ? "Sözleşme No: " + r.no : "", "Emlak Sözleşmem"].filter(Boolean).join("\n"); }
function addReminderToCalendar(key) {
  const r = buildReminders().find((x) => x.key === key);
  if (!r) return;
  const title = `${r.icon} ${r.title}`;
  if (NATIVE && NATIVE.addCalendarEvents) { NATIVE.addCalendarEvents(JSON.stringify([remPayload(r)])); return; }
  if (NATIVE && NATIVE.addCalendarEvent) { NATIVE.addCalendarEvent(title, remDescription(r), isoDay(r.date)); return; }
  const d1 = isoDay(r.date).replace(/-/g, ""), next = new Date(r.date); next.setDate(next.getDate() + 1);
  const url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${d1}/${isoDay(next).replace(/-/g, "")}&details=${encodeURIComponent(remDescription(r))}`;
  window.open(url, "_blank", "noopener");
}
function remPayload(r) { return { key: r.key, title: `${r.icon} ${r.title}`, desc: remDescription(r), date: isoDay(r.date) }; }
function icsEscape(s) { return String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
function exportRemindersIcs() {
  const list = buildReminders().filter((r) => !r.done && r.diff >= 0);
  if (!list.length) { toast("Aktarılacak yaklaşan hatırlatma yok.", "info"); return; }
  // Android uygulamasında doğrudan telefonun Google Takvim'ine yazılır
  if (NATIVE && NATIVE.addCalendarEvents) { NATIVE.addCalendarEvents(JSON.stringify(list.map(remPayload))); toast(`${list.length} hatırlatma takvime gönderiliyor…`, "info", 2500); return; }
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const ev = list.map((r) => {
    const d1 = isoDay(r.date).replace(/-/g, ""), n = new Date(r.date); n.setDate(n.getDate() + 1);
    return ["BEGIN:VEVENT", `UID:${icsEscape(r.key)}@emlaksozlesmem`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d1}`, `DTEND;VALUE=DATE:${isoDay(n).replace(/-/g, "")}`, `SUMMARY:${icsEscape(r.title)}`, `DESCRIPTION:${icsEscape(remDescription(r))}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEscape(r.title)}`, "TRIGGER:-PT15H", "END:VALARM",
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEscape(r.title)}`, "TRIGGER:PT9H", "END:VALARM", "END:VEVENT"].join("\r\n");
  });
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Emlak Sozlesmem//TR", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Emlak Sözleşmem", ...ev, "END:VCALENDAR"].join("\r\n");
  downloadBlob(new Blob([ics], { type: "text/calendar" }), "emlak-hatirlatmalar.ics");
  toast(`${list.length} hatırlatma .ics dosyasına aktarıldı. Google Takvim'de (bilgisayardan) Ayarlar > İçe aktar ile yükleyin; telefonda Android uygulamasını kullanın.`, "success", 7000);
}

/* ---------- Görünüm / gezinme ---------- */
const VIEW_TITLES = { home: "Ana Sayfa", musteri: "Müşteriler", quick: "Portföyler", contract: "Sözleşme", archive: "Arşiv", cari: "Kasa / Cari", admin: "Kullanıcılar" };
function activateTab(name) {
  const isStep = ["form", "details", "sign"].includes(name);
  const view = isStep ? "contract" : name === "contract" ? "contract" : name;
  if (view === "admin" && !(currentUser && currentUser.rol === "admin")) return;
  const step = isStep ? name : document.body.dataset.step || "form";
  const prevView = document.body.dataset.view;
  document.body.dataset.view = view;
  document.body.dataset.step = step;
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("hide", v.id !== "view-" + view));
  document.querySelectorAll("[data-nav]").forEach((b) => b.classList.toggle("active", b.dataset.nav === view));
  document.querySelectorAll(".stepTab").forEach((b) => b.classList.toggle("active", b.dataset.tab === step));
  document.querySelectorAll(".stepPanel").forEach((p) => p.classList.toggle("hide", p.id !== "tab-" + step));
  if ($("mobileTitle")) $("mobileTitle").textContent = VIEW_TITLES[view] || "";
  if (view !== "contract") togglePreview(false);
  if (prevView !== view || isStep) window.scrollTo({ top: 0, behavior: prevView === view ? "smooth" : "auto" });
  if (view === "contract" && step === "sign") setTimeout(loadSignaturesToCanvas, 60);
  if (view === "archive") { renderSaved(); syncFirebaseToLocal(true); }
  if (view === "cari") { renderCariList(); syncCariFirebaseToLocal(true); }
  if (view === "quick") { renderQuickList(); renderPortMatches(); syncCollections(true); }
  if (view === "musteri") { renderMusteriList(); renderMusMatches(); syncCollections(true); }
  document.querySelector(".moreMenu")?.classList.add("hide");
  $("moreBtn")?.classList.toggle("active", ["archive", "cari", "admin"].includes(view));
  if (view === "home") renderHome();
  if (view === "admin") loadUsersList();
}
function toggleMoreMenu() { document.querySelector(".moreMenu")?.classList.toggle("hide"); }
function togglePreview(open) {
  document.body.classList.toggle("previewOpen", !!open);
}

/* ---------- Kaydetme / arşiv ---------- */
async function saveDraft(ev) {
  const btn = ev?.target?.closest?.("button");
  return withBusy(btn, async () => {
    const data = migrateData(getData());
    const t = normalizeType(data.contractType || "kira");
    data.contractType = t;
    const isUpdate = !!editingExistingNo && editingExistingNo === data.sozlesmeNo && isValidContractNoForType(data.sozlesmeNo, t);
    const old = isUpdate ? getDrafts().find((x) => x.sozlesmeNo === data.sozlesmeNo) : null;
    if (!isUpdate) {
      await refreshFirebaseCacheSilent();
      data.sozlesmeNo = nextContractNo(t);
      setVal("sozlesmeNo", data.sozlesmeNo);
    }
    const me = currentUser || {};
    data.olusturanAd = old?.olusturanAd || me.ad || "";
    data.olusturanEmail = old?.olusturanEmail || me.email || "";
    if (isUpdate) { data.guncelleyenAd = me.ad || ""; data.guncelleyenEmail = me.email || ""; }
    data.updatedAt = nowTr();
    data.updatedAtIso = new Date().toISOString();
    const arr = getDrafts().filter((x) => x.sozlesmeNo !== data.sozlesmeNo);
    arr.unshift(data);
    setDrafts(arr);
    firebaseCache = [data, ...firebaseCache.filter((x) => x.sozlesmeNo !== data.sozlesmeNo)];
    const savedNum = contractNoNumber(data.sozlesmeNo, t);
    const cur = parseInt(localStorage.getItem(seqKey(t)) || "1", 10) || 1;
    if (savedNum + 1 > cur) localStorage.setItem(seqKey(t), String(savedNum + 1));
    editingExistingNo = data.sozlesmeNo;
    updateEditState();
    renderSaved();
    const ok = await saveContractToFirebase(data);
    const msg = (isUpdate ? "Sözleşme güncellendi: " : "Sözleşme kaydedildi: ") + data.sozlesmeNo;
    toast(ok ? msg : msg + " (bulut kaydı yapılamadı, cihazda saklandı)", ok ? "success" : "warn", 4500);
  });
}
function recordTitle(x) { return [x.party1Name, x.party2Name].filter(Boolean).join(" / ") || "İsimsiz taraflar"; }
let archiveTypeFilter = "";
function renderSaved() {
  renderHomeSoon();
  fillTahliyeSourceOptions();
  const all = getDrafts().filter(isRealContractRecord);
  if ($("navArchiveCount")) $("navArchiveCount").textContent = all.length || "";
  const el = $("savedList");
  if (!el) return;
  const q = trLower(val("archiveSearch"));
  const tf = val("archiveType");
  const counts = {};
  all.forEach((x) => { counts[x.contractType] = (counts[x.contractType] || 0) + 1; });
  const stats = $("archiveStats");
  if (stats) stats.innerHTML = all.length ? `<span class="chip ${tf ? "" : "on"}" data-act="ftype" data-type="">Tümü ${all.length}</span>` + ALL_TYPES.filter((k) => counts[k]).map((k) => `<span class="chip ${tf === k ? "on" : ""}" data-act="ftype" data-type="${k}">${esc(TYPE_NAME_SHORT[k])} ${counts[k]}</span>`).join("") : "";
  const arr = all.filter((x) => (!tf || x.contractType === tf) && (!q || trLower([x.sozlesmeNo, x.party1Name, x.party2Name, x.tasinmazAdres, x.mahalle, x.olusturanAd].join(" ")).includes(q)));
  if (!arr.length) { el.innerHTML = `<div class="empty">${all.length ? "Aramaya uygun kayıt bulunamadı." : "Henüz kayıtlı sözleşme yok."}</div>`; return; }
  el.innerHTML = arr.map((x) => {
    const no = esc(x.sozlesmeNo);
    const tah = x.contractType === "kira" ? `<button class="btn ghost sm" data-act="tahliye" data-no="${no}">Tahliye</button>` : "";
    return `<div class="rec"><div class="recMain"><span class="typeBadge ${esc(x.contractType)}">${esc(TYPE_SHORT[x.contractType] || "SÖZ")}</span><div><div class="recTitle">${esc(recordTitle(x))}</div><div class="recMeta"><span class="mono">${no}</span> • ${esc(TYPE_NAME_SHORT[x.contractType] || "")} • ${esc(x.updatedAt || "")}${x.olusturanAd ? " • " + esc(x.olusturanAd) : ""}</div>${x.tasinmazAdres ? `<div class="recDesc">${esc(x.tasinmazAdres)}</div>` : ""}</div></div><div class="recActions"><button class="btn primary sm" data-act="open" data-no="${no}">Aç</button>${tah}<button class="btn ghost sm danger" data-act="del" data-no="${no}">Sil</button></div></div>`;
  }).join("");
}
function findDraft(no) { return getDrafts().find((x) => x.sozlesmeNo === no); }
function loadDraft(no) {
  const item = findDraft(no);
  if (!item) return;
  editingExistingNo = item.sozlesmeNo || "";
  setData(item);
  activateTab("form");
  toast(item.sozlesmeNo + " açıldı", "info", 2200);
}
async function deleteDraft(no) {
  const item = findDraft(no);
  if (!item) return;
  if (!confirm(`${item.sozlesmeNo} silinsin mi?\n\nKayıt hem bu cihazdan hem buluttan silinir.`)) return;
  setDrafts(getDrafts().filter((x) => x.sozlesmeNo !== no));
  const ok = await deleteContractFromFirebaseByNo(no);
  firebaseCache = firebaseCache.filter((x) => x.sozlesmeNo !== no);
  recalibrateSequence(item.contractType);
  renderSaved();
  if (editingExistingNo === no) editingExistingNo = "";
  if (val("sozlesmeNo") === no) setData(defaultData(item.contractType));
  toast(no + (ok ? " silindi." : " cihazdan silindi; buluttan silinemedi."), ok ? "success" : "warn");
}
function fillTahliyeSourceOptions() {
  const sel = $("tahliyeSource");
  if (!sel) return;
  const cur = sel.value;
  const arr = getDrafts().filter((x) => x.contractType === "kira");
  sel.innerHTML = '<option value="">Kayıt seç</option>' + arr.map((x) => `<option value="${esc(x.sozlesmeNo)}">${esc(x.sozlesmeNo)} — ${esc(recordTitle(x))}</option>`).join("");
  sel.value = cur;
}
function applyTahliyeData(src) {
  if (!src) return;
  const d = {
    ...defaultData("tahliye"), ...src,
    contractType: "tahliye", sozlesmeNo: nextContractNo("tahliye"), tarih: trDate(),
    tahliyeKiraBaslangic: src.kiraBaslangic || src.tahliyeKiraBaslangic || "",
    tahliyeDuzenlemeTarihi: trDate(), tahliyeYeri: src.duzenlemeYeri || OFFICE_DEFAULTS.yer, tahliyeTarihi: "",
    // Kira sözleşmesindeki imzalar tahliye taahhüdüne taşınmaz; taahhütname ayrıca imzalanmalıdır.
    sigParty1: "", sigParty2: "", sigWitness: "",
  };
  editingExistingNo = "";
  setData(d);
  activateTab("details");
  toast("Kira kaydından tahliye taahhütnamesi oluşturuldu. Tahliye tarihini girin.", "info");
}
function applyTahliyeSource() {
  const src = findDraft(val("tahliyeSource"));
  if (src) applyTahliyeData(src); else toast("Önce bir kira kaydı seçin.", "warn");
}
function exportJson() {
  const blob = new Blob([JSON.stringify(getDrafts(), null, 2)], { type: "application/json" });
  downloadBlob(blob, "emlak-sozlesme-yedek-" + new Date().toISOString().slice(0, 10) + ".json");
}
function importJsonFile(file) {
  const r = new FileReader();
  r.onload = () => {
    try {
      const incoming = JSON.parse(r.result);
      if (!Array.isArray(incoming)) throw new Error("Liste değil");
      const map = new Map(getDrafts().map((x) => [x.sozlesmeNo, x]));
      let n = 0;
      incoming.map(migrateData).filter(isRealContractRecord).forEach((x) => {
        const old = map.get(x.sozlesmeNo);
        if (!old || parseSyncTime(x) >= parseSyncTime(old)) { map.set(x.sozlesmeNo, x); n++; }
      });
      setDrafts([...map.values()].sort((a, b) => parseSyncTime(b) - parseSyncTime(a)));
      recalibrateAllSequences();
      renderSaved();
      toast(n + " kayıt içe aktarıldı.", "success");
    } catch (err) { toast("Yedek dosyası okunamadı.", "error"); }
  };
  r.readAsText(file);
}

/* ---------- Portföy ön bilgi ---------- */
const QUICK_FIELDS = ["qbDate", "qbType", "qbDurum", "qbOwner", "qbOwnerTel", "qbOwnerAdres", "qbAdres", "qbIlIlce", "qbMahalle", "qbNitelik", "qbOda", "qbM2", "qbM2OdaKat", "qbAdaParsel", "qbTapuDurumu", "qbBedel", "qbPazarlik", "qbAidat", "qbDepozito", "qbDemirbas", "qbKullanimTeslim", "qbImarIskan", "qbAnahtar", "qbIlanIzin", "qbNot"];
let currentQuickId = "";
function getQuickInfo() { const q = {}; for (const id of QUICK_FIELDS) q[id] = val(id); return q; }
// Seçim kutusunda olmayan eski değerleri kaybetmeden yerleştirir
function setValKeep(id, v) {
  const el = $(id);
  if (el && el.tagName === "SELECT" && v && ![...el.options].some((o) => o.value === v)) el.add(new Option(v, v));
  setVal(id, v);
}
function setQuickInfo(q) {
  q = q || {};
  for (const id of QUICK_FIELDS) setValKeep(id, q[id] || (id === "qbType" ? "Satılık" : id === "qbDurum" ? "Aktif" : id === "qbNitelik" ? "Konut / Daire" : ""));
  normalizeMoneyFields();
  currentQuickId = q.id || "";
  if ($("quickEditState")) { $("quickEditState").textContent = currentQuickId ? "Kayıtlı portföy düzenleniyor" : "Yeni kayıt"; $("quickEditState").classList.toggle("editing", !!currentQuickId); }
  const fg = $("qbFiyatGecmisiBox");
  if (fg) fg.innerHTML = q.qbFiyatGecmisi && q.qbFiyatGecmisi.length ? "<b>Fiyat geçmişi:</b> " + q.qbFiyatGecmisi.map((x) => `${esc(x.tarih)}: ${esc(x.bedel)}`).join(" → ") + ` → <b>şimdi ${esc(q.qbBedel || "-")}</b>` : "";
  renderPortMatches();
}
function blankQuick() { return { qbDate: trDate(), qbIlIlce: OFFICE_DEFAULTS.yer, qbNitelik: "Konut / Daire", qbDurum: "Aktif" }; }
function clearQuickInfo() {
  if (QUICK_FIELDS.some((id) => !["qbDate", "qbType", "qbIlIlce", "qbNitelik", "qbDurum"].includes(id) && val(id).trim()) && !confirm("Form temizlensin mi?")) return;
  setQuickInfo(blankQuick());
}
function quickNotes(q) {
  return [`Pazarlık payı: ${q.qbPazarlik || "-"}`, `Kullanım/teslim: ${q.qbKullanimTeslim || "-"}`, `İmar/iskân/kredi: ${q.qbImarIskan || "-"}`, `Anahtar/gösterim: ${q.qbAnahtar || "-"}`, `İlan izni: ${q.qbIlanIzin || "-"}`, `Not: ${q.qbNot || "-"}`].join("\n");
}
function appendText(oldText, add) { return oldText && !oldText.includes(add) ? oldText + "\n" + add : add; }
function portM2OdaKat(q) { return [q.qbM2 ? digitsOnly(q.qbM2) + " m²" : "", q.qbOda, q.qbM2OdaKat].filter(Boolean).join(" / "); }
function fillPropertyFromPortfoy(d, q) {
  d.tasinmazAdres = q.qbAdres || d.tasinmazAdres; d.ilIlce = q.qbIlIlce || d.ilIlce; d.mahalle = q.qbMahalle || d.mahalle;
  d.nitelik = q.qbNitelik || d.nitelik; d.m2OdaKat = portM2OdaKat(q) || d.m2OdaKat; d.parselBb = q.qbAdaParsel || d.parselBb; d.tapuTakyidat = q.qbTapuDurumu || d.tapuTakyidat;
  return d;
}
function applyQuickInfoToContract(qIn) {
  const q = qIn || getQuickInfo();
  if (!q.qbOwner && !q.qbAdres) { toast("Önce mal sahibi veya taşınmaz adresini girin.", "warn"); return; }
  const d = fillPropertyFromPortfoy(getData(), q);
  d.party1Name = q.qbOwner || d.party1Name; d.party1Tel = q.qbOwnerTel || d.party1Tel; d.party1Adres = q.qbOwnerAdres || d.party1Adres;
  const t = normalizeType(d.contractType);
  const notes = quickNotes(q);
  if (t === "kira") {
    d.aylikKira = q.qbBedel || d.aylikKira; d.depozito = q.qbDepozito || d.depozito; d.aidat = q.qbAidat || d.aidat; d.demirbaslar = q.qbDemirbas || d.demirbaslar;
    d.kiraOzel = appendText(d.kiraOzel, notes);
  }
  if (t === "alimSatim" || t === "satisVaadi") {
    d.alimSatimSatisBedeli = q.qbBedel || d.alimSatimSatisBedeli; d.alimSatimTapuDurumu = q.qbTapuDurumu || d.alimSatimTapuDurumu;
    d.alimSatimTeslimDurumu = q.qbKullanimTeslim || d.alimSatimTeslimDurumu;
    if (/Tarla|Bahçe/.test(q.qbNitelik || "")) d.alimSatimTasinmazTuru = "Tarım arazisi / bahçe (fındık, zeytin vb.)";
    else if (/Arsa/.test(q.qbNitelik || "")) d.alimSatimTasinmazTuru = "Arsa / arazi";
    if (/Tarla|Bahçe/.test(q.qbNitelik || "") && q.qbM2) d.tarimAlan = digitsOnly(q.qbM2) + " m²";
    if (t === "alimSatim") d.alimSatimEkMaddeler = appendText(d.alimSatimEkMaddeler, notes); else d.satisVaadiEkMaddeler = appendText(d.satisVaadiEkMaddeler, notes);
  }
  if (t === "yetkiSatis" || t === "yetkiKiralama") {
    d.yetkiIlanBedeli = q.qbBedel || d.yetkiIlanBedeli;
    if (q.qbIlanIzin) d.yetkiPazarlama = appendText(d.yetkiPazarlama, "İlan izni: " + q.qbIlanIzin);
    d.yetkiEkMaddeler = appendText(d.yetkiEkMaddeler, notes);
  }
  if (t === "yerGosterme") {
    d.yerGostermeBedel = q.qbBedel || d.yerGostermeBedel;
    d.yerGostermeNot = [q.qbAnahtar, q.qbKullanimTeslim, q.qbNot].filter(Boolean).join("\n") || d.yerGostermeNot;
  }
  if (t === "ortaklik") d.ortaklikNot = appendText(d.ortaklikNot, notes);
  setData(d);
  activateTab("form");
  toast("Portföy bilgileri " + (labels[t]?.[2] || "sözleşme") + " formuna aktarıldı.", "success");
}
function startYetkiFromPortfoy() {
  const q = getQuickInfo();
  if (!q.qbOwner && !q.qbAdres) { toast("Önce mal sahibi veya adresi girin.", "warn"); return; }
  if (formHasUserData() && !confirm("Sözleşme formundaki kaydedilmemiş bilgiler temizlenip yetki sözleşmesi hazırlansın mı?")) return;
  editingExistingNo = "";
  setData(defaultData(/Kiralık/.test(q.qbType) && !/Satılık/.test(q.qbType) ? "yetkiKiralama" : "yetkiSatis"));
  applyQuickInfoToContract(q);
}
function getQuickList() { return readJson(QUICK_KEY).filter((x) => x && !x.deleted); }
function saveQuickInfo() {
  const q = getQuickInfo();
  if (!q.qbOwner && !q.qbAdres) { toast("Mal sahibi veya adres girin.", "warn"); return; }
  const all = readJson(QUICK_KEY);
  const old = all.find((x) => x.id === currentQuickId);
  q.id = currentQuickId || "PF" + Date.now();
  q.qbFiyatGecmisi = (old && old.qbFiyatGecmisi) || [];
  if (old && old.qbBedel && amountOf(old.qbBedel) !== amountOf(q.qbBedel)) q.qbFiyatGecmisi = [...q.qbFiyatGecmisi, { tarih: (old.updatedAt || "").slice(0, 10) || trDate(), bedel: old.qbBedel }].slice(-20);
  q.olusturanAd = (old && old.olusturanAd) || currentUser?.ad || "";
  q.olusturanEmail = (old && old.olusturanEmail) || currentUser?.email || "";
  q.updatedAt = nowTr();
  q.updatedAtIso = new Date().toISOString();
  writeJson(QUICK_KEY, [q, ...all.filter((x) => x.id !== q.id)].slice(0, 1000));
  setQuickInfo(q);
  renderQuickList();
  renderHomeSoon();
  pushRecord("portfoy", q).then((ok) => toast(ok ? "Portföy kaydedildi." : "Portföy cihazda kaydedildi; buluta yazılamadı.", ok ? "success" : "warn"));
}
function portDurumClass(d) { return /Aktif/.test(d || "Aktif") ? "ok" : /Opsiyon/.test(d) ? "warn" : "off"; }
function portOzet(q) { return [q.qbType, q.qbNitelik, q.qbOda, q.qbM2 ? digitsOnly(q.qbM2) + " m²" : "", [q.qbMahalle, q.qbIlIlce].filter(Boolean).join(", ")].filter(Boolean).join(" • "); }
function renderQuickList() {
  const el = $("quickList");
  if ($("navPortCount")) $("navPortCount").textContent = getQuickList().filter((q) => isPortAcik(q)).length || "";
  if (!el) return;
  const qs = trLower(val("quickSearch")), df = val("portDurumFilter"), tf = val("portTurFilter");
  const all = getQuickList().sort((a, b) => parseSyncTime(b) - parseSyncTime(a));
  const arr = all.filter((q) => (!qs || trLower([q.qbOwner, q.qbAdres, q.qbMahalle, q.qbIlIlce, q.qbOwnerTel, q.qbNot].join(" ")).includes(qs))
    && (!df || (df === "acik" ? isPortAcik(q) : (q.qbDurum || "Aktif") === df)) && (!tf || (q.qbType || "").includes(tf)));
  if (!arr.length) { el.innerHTML = `<div class="empty">${all.length ? "Sonuç yok." : "Henüz portföy yok."}</div>`; return; }
  const musList = getMusteriList();
  el.innerHTML = arr.map((q) => {
    const n = isPortAcik(q) ? musList.filter((m) => isMusAktif(m) && matchScore(m, q)).length : 0;
    return `<div class="rec"><div class="recMain"><div><div class="recTitle"><span class="pill ${portDurumClass(q.qbDurum)}">${esc(q.qbDurum || "Aktif")}</span>${esc(q.qbOwner || "Portföy")} <span class="amount">${esc(q.qbBedel || "")}</span></div><div class="recMeta">${esc(portOzet(q))}</div>${q.qbAdres ? `<div class="recDesc">${esc(q.qbAdres)}</div>` : ""}</div></div><div class="recActions">${n ? `<button class="btn ok sm" data-act="qmatch" data-id="${esc(q.id)}">${n} müşteri</button>` : ""}<button class="btn ghost sm" data-act="qopen" data-id="${esc(q.id)}">Aç</button><button class="btn accent sm" data-act="qapply" data-id="${esc(q.id)}">Aktar</button><button class="btn ghost sm danger" data-act="qdel" data-id="${esc(q.id)}">Sil</button></div></div>`;
  }).join("");
}
function loadQuickInfo(id) { const q = getQuickList().find((x) => x.id === id); if (q) { setQuickInfo(q); window.scrollTo({ top: 0, behavior: "smooth" }); } return q; }
function deleteQuickInfo(id) {
  const q = getQuickList().find((x) => x.id === id);
  if (!q || !confirm((q.qbOwner || "Kayıt") + " portföyü silinsin mi?")) return;
  removeRecord("portfoy", id);
  if (currentQuickId === id) setQuickInfo(blankQuick());
  renderQuickList();
}

/* ---------- Müşteriler ---------- */
const MUS_KEY = "emlakMusteriler";
const MUS_FIELDS = ["musAd", "musTel", "musRol", "musDurum", "musIslem", "musNitelik", "musMin", "musMax", "musBolge", "musOda", "musM2", "musSonGorusme", "musSonrakiArama", "musNot"];
function getMusteriList() { return readJson(MUS_KEY).filter((x) => x && !x.deleted); }
function getMusteriForm() { const m = { id: val("musId") }; for (const id of MUS_FIELDS) m[id] = val(id); return m; }
function isMusAktif(m) { return !/Pasif|Anlaşıldı/.test(m.musDurum || ""); }
function isPortAcik(q) { return /Aktif|Opsiyon/.test(q.qbDurum || "Aktif"); }
function clearMusteriForm() {
  setVal("musId", "");
  MUS_FIELDS.forEach((id) => setVal(id, ""));
  setVal("musRol", "Alıcı"); setVal("musDurum", "Sıcak"); setVal("musIslem", "Satılık"); setVal("musSonGorusme", trDate());
  if ($("musFormTitle")) $("musFormTitle").textContent = "Yeni Müşteri";
  renderMusMatches();
}
function setMusteriForm(m) {
  setVal("musId", m.id);
  MUS_FIELDS.forEach((id) => setValKeep(id, m[id] || ""));
  normalizeMoneyFields();
  if ($("musFormTitle")) $("musFormTitle").textContent = m.musAd || "Müşteri";
  renderMusMatches();
}
function saveMusteri(ev) {
  const m = getMusteriForm();
  if (!m.musAd.trim()) { toast("Müşterinin adını girin.", "warn"); return; }
  const all = readJson(MUS_KEY), old = all.find((x) => x.id === m.id);
  m.id = m.id || "MS" + Date.now().toString(36).toUpperCase();
  m.gosterilenler = (old && old.gosterilenler) || [];
  m.olusturanAd = (old && old.olusturanAd) || currentUser?.ad || "";
  m.olusturanEmail = (old && old.olusturanEmail) || currentUser?.email || "";
  m.updatedAt = nowTr();
  m.updatedAtIso = new Date().toISOString();
  writeJson(MUS_KEY, [m, ...all.filter((x) => x.id !== m.id)].slice(0, 2000));
  setMusteriForm(m);
  renderMusteriList();
  renderQuickList();
  renderHomeSoon();
  pushRecord("musteri", m).then((ok) => toast(ok ? "Müşteri kaydedildi." : "Müşteri cihazda kaydedildi; buluta yazılamadı.", ok ? "success" : "warn"));
}
function deleteMusteri(id) {
  const m = getMusteriList().find((x) => x.id === id);
  if (!m || !confirm(`${m.musAd} silinsin mi?`)) return;
  removeRecord("musteri", id);
  if (val("musId") === id) clearMusteriForm();
  renderMusteriList();
  renderQuickList();
}
function openMusteri(id, scrollToMatches) {
  const m = getMusteriList().find((x) => x.id === id);
  if (!m) return;
  activateTab("musteri");
  setMusteriForm(m);
  setTimeout(() => (scrollToMatches ? $("musMatches") : $("musAd"))?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
}
function musTalepOzet(m) {
  const butce = m.musMin || m.musMax ? [m.musMin, m.musMax].filter(Boolean).join(" – ") : "";
  return [m.musIslem, m.musNitelik, butce, m.musBolge, m.musOda ? m.musOda + "+ oda" : "", m.musM2 ? m.musM2 + "+ m²" : ""].filter(Boolean).join(" • ");
}
function waNumber(tel) {
  let d = digitsOnly(tel);
  if (d.startsWith("0")) d = "90" + d.slice(1);
  else if (d.length === 10 && d.startsWith("5")) d = "90" + d;
  return d;
}
function telLinks(tel, text) {
  const t = String(tel || "").replace(/[^\d+]/g, "");
  if (!t) return "";
  return `<a class="iconBtn" href="tel:${esc(t)}" title="Ara"><svg class="ic"><use href="#i-phone"/></svg></a><a class="iconBtn wa" href="https://wa.me/${esc(waNumber(tel))}${text ? "?text=" + encodeURIComponent(text) : ""}" target="_blank" rel="noopener" title="WhatsApp">WA</a>`;
}
function renderMusteriList() {
  const el = $("musList");
  if ($("navMusCount")) $("navMusCount").textContent = getMusteriList().filter(isMusAktif).length || "";
  if (!el) return;
  const qs = trLower(val("musSearch")), f = val("musFilter");
  const all = getMusteriList().sort((a, b) => parseSyncTime(b) - parseSyncTime(a));
  const ports = getQuickList().filter(isPortAcik);
  const arr = all.filter((m) => (f === "hepsi" || isMusAktif(m)) && (!f || f === "hepsi" || m.musIslem === f) && (!qs || trLower([m.musAd, m.musTel, m.musBolge, m.musNot, m.musNitelik].join(" ")).includes(qs)));
  if (!arr.length) { el.innerHTML = `<div class="empty">${all.length ? "Sonuç yok." : "Henüz müşteri yok."}</div>`; return; }
  el.innerHTML = arr.map((m) => {
    const n = ports.filter((q) => matchScore(m, q)).length;
    const sonraki = parseTrDate(m.musSonrakiArama);
    const gec = sonraki && daysFromToday(sonraki) < 0;
    return `<div class="rec"><div class="recMain"><div><div class="recTitle"><span class="pill ${/Sıcak/.test(m.musDurum) ? "gider" : /Ilık/.test(m.musDurum) ? "alacak" : "role"}">${esc(m.musDurum || "")}</span>${esc(m.musAd)} <span class="muted small">${esc(m.musRol || "")}</span></div><div class="recMeta">${esc(musTalepOzet(m))}</div><div class="recDesc">${m.musTel ? esc(m.musTel) : ""}${m.musSonrakiArama ? ` • <span class="${gec ? "lateText" : ""}">Aranacak: ${esc(m.musSonrakiArama)}</span>` : ""}</div></div></div><div class="recActions">${telLinks(m.musTel)}${n ? `<button class="btn ok sm" data-act="mmatch" data-id="${esc(m.id)}">${n} portföy</button>` : ""}<button class="btn ghost sm" data-act="mopen" data-id="${esc(m.id)}">Aç</button><button class="btn ghost sm danger" data-act="mdel" data-id="${esc(m.id)}">Sil</button></div></div>`;
  }).join("");
}

/* ---------- Portföy – müşteri eşleştirme ---------- */
function nitelikKategori(t) {
  t = trLower(t);
  if (/tarla|bahçe|bahce|fındık|zeytin|tarım|bağ/.test(t)) return "tarim";
  if (/arsa/.test(t)) return "arsa";
  if (/villa|müstakil/.test(t)) return "mustakil";
  if (/işyeri|dükkan|ofis|depo|mağaza|fabrika/.test(t)) return "isyeri";
  if (/daire|konut|rezidans|apartman/.test(t)) return "konut";
  return "";
}
function odaSayisi(s) { const m = String(s || "").match(/(\d+)\s*\+/) || String(s || "").match(/^\s*(\d+)/); return m ? +m[1] : 0; }
// Uygun değilse null; uygunsa puan ve gerekçeler
function matchScore(m, q) {
  if (!isPortAcik(q)) return null;
  const islem = m.musIslem || "Satılık";
  if (!(q.qbType || "Satılık").includes(islem)) return null;
  const reasons = [], misses = [];
  let score = 40;
  const price = amountOf(q.qbBedel), min = amountOf(m.musMin), max = amountOf(m.musMax);
  if (price && max && price > max * 1.1) return null;
  if (price && min && price < min * 0.6) return null;
  if (price && max) { if (price <= max) { score += 20; reasons.push("Bütçe uygun"); } else { score += 5; misses.push(`Bütçenin %${Math.round((price / max - 1) * 100)} üstünde`); } }
  if (m.musNitelik) {
    if (nitelikKategori(m.musNitelik) !== nitelikKategori(q.qbNitelik)) return null;
    score += 15; reasons.push(q.qbNitelik);
  }
  const bolgeler = String(m.musBolge || "").split(/[,;\n]/).map((x) => trLower(x).trim()).filter(Boolean);
  if (bolgeler.length) {
    const yer = trLower([q.qbIlIlce, q.qbMahalle, q.qbAdres].join(" "));
    const hit = bolgeler.find((b) => yer.includes(b));
    if (hit) { score += 20; reasons.push("Bölge: " + hit); } else { score -= 10; misses.push("Bölge farklı"); }
  }
  if (m.musOda) {
    const n = odaSayisi(q.qbOda);
    if (n && n < +m.musOda) return null;
    if (n) { score += 5; reasons.push(q.qbOda); }
  }
  if (m.musM2) {
    const a = parseInt(digitsOnly(q.qbM2), 10) || 0;
    if (a && a < +digitsOnly(m.musM2) * 0.9) return null;
    if (a) { score += 5; reasons.push(a + " m²"); }
  }
  return { score: Math.max(5, Math.min(100, score)), reasons, misses };
}
function matchBadge(r) { return `<span class="matchScore ${r.score >= 75 ? "hi" : r.score >= 50 ? "mid" : ""}">%${r.score}</span>`; }
function portfoyMesaji(q) {
  return [`${q.qbType || ""} ${q.qbNitelik || ""}`.trim(), [q.qbMahalle, q.qbIlIlce].filter(Boolean).join(", "), [q.qbOda, q.qbM2 ? digitsOnly(q.qbM2) + " m²" : "", q.qbM2OdaKat].filter(Boolean).join(" • "), q.qbBedel ? "Fiyat: " + q.qbBedel : "", "", `${val("ofisAdi") || OFFICE_DEFAULTS.ofisAdi} – ${val("ofisYetkili") || OFFICE_DEFAULTS.ofisYetkili} ${val("ofisTel") || OFFICE_DEFAULTS.ofisTel}`].filter((x, i) => x || i === 4).join("\n");
}
let musMatchTimer, portMatchTimer;
function renderMusMatches() {
  const box = $("musMatches");
  if (!box) return;
  const m = getMusteriForm();
  if (!m.musAd && !m.musMax && !m.musBolge) { box.innerHTML = ""; if ($("musMatchChip")) $("musMatchChip").textContent = ""; return; }
  const list = getQuickList().map((q) => ({ q, r: matchScore(m, q) })).filter((x) => x.r).sort((a, b) => b.r.score - a.r.score);
  const saved = getMusteriList().find((x) => x.id === m.id);
  const shown = new Map(((saved && saved.gosterilenler) || []).map((g) => [g.portId, g.tarih]));
  if ($("musMatchChip")) { $("musMatchChip").textContent = list.length ? `${list.length} uygun portföy` : "Uygun portföy yok"; $("musMatchChip").classList.toggle("editing", list.length > 0); }
  box.innerHTML = `<h3 class="secTitle">Uygun portföyler (${list.length})</h3>` + (list.length ? list.slice(0, 20).map(({ q, r }) => `<div class="match">${matchBadge(r)}<div class="matchBody"><div class="recTitle">${esc(portOzet(q))}</div><div class="recMeta"><b>${esc(q.qbBedel || "-")}</b> • ${esc(q.qbOwner || "")}${shown.has(q.id) ? ` • <span class="okText">✓ gösterildi ${esc(shown.get(q.id))}</span>` : ""}</div><div class="matchTags">${r.reasons.map((x) => `<span class="tagOk">${esc(x)}</span>`).join("")}${r.misses.map((x) => `<span class="tagNo">${esc(x)}</span>`).join("")}</div></div><div class="recActions">${m.musTel ? `<a class="btn ghost sm" href="https://wa.me/${esc(waNumber(m.musTel))}?text=${encodeURIComponent("Merhaba " + m.musAd + ", aradığınız kriterlere uygun bir portföyümüz var:\n\n" + portfoyMesaji(q))}" target="_blank" rel="noopener">WhatsApp'la gönder</a>` : ""}<button class="btn ghost sm" data-act="qopenTab" data-id="${esc(q.id)}">Portföy</button><button class="btn accent sm" data-act="yg" data-mus="${esc(m.id)}" data-port="${esc(q.id)}">Yer gösterme belgesi</button></div></div>`).join("") : '<div class="empty">Bu talebe uygun aktif portföy yok. Bütçe veya bölgeyi genişletmeyi deneyin.</div>');
}
function renderPortMatches() {
  const box = $("portMatches");
  if (!box) return;
  const q = { ...getQuickInfo(), id: currentQuickId };
  if (!q.qbBedel && !q.qbAdres && !q.qbMahalle) { box.innerHTML = ""; return; }
  const list = getMusteriList().filter(isMusAktif).map((m) => ({ m, r: matchScore(m, q) })).filter((x) => x.r).sort((a, b) => b.r.score - a.r.score);
  box.innerHTML = `<h3 class="secTitle">Bu portföye uygun müşteriler (${list.length})</h3>` + (list.length ? list.slice(0, 20).map(({ m, r }) => `<div class="match">${matchBadge(r)}<div class="matchBody"><div class="recTitle">${esc(m.musAd)} <span class="muted small">${esc(m.musDurum || "")}</span></div><div class="recMeta">${esc(musTalepOzet(m))}</div><div class="matchTags">${r.reasons.map((x) => `<span class="tagOk">${esc(x)}</span>`).join("")}${r.misses.map((x) => `<span class="tagNo">${esc(x)}</span>`).join("")}</div></div><div class="recActions">${telLinks(m.musTel, "Merhaba " + m.musAd + ", aradığınız kriterlere uygun bir portföyümüz var:\n\n" + portfoyMesaji(q))}<button class="btn ghost sm" data-act="mopen" data-id="${esc(m.id)}">Müşteri</button>${currentQuickId ? `<button class="btn accent sm" data-act="yg" data-mus="${esc(m.id)}" data-port="${esc(currentQuickId)}">Yer gösterme</button>` : ""}</div></div>`).join("") : '<div class="empty">Bu portföye uygun aktif müşteri yok.</div>');
}
function startYerGostermeFor(musId, portId) {
  const m = getMusteriList().find((x) => x.id === musId), q = getQuickList().find((x) => x.id === portId);
  if (!m || !q) { toast("Önce müşteriyi ve portföyü kaydedin.", "warn"); return; }
  if (formHasUserData() && !confirm("Sözleşme formundaki kaydedilmemiş bilgiler temizlenip yer gösterme belgesi hazırlansın mı?")) return;
  editingExistingNo = "";
  const d = fillPropertyFromPortfoy(defaultData("yerGosterme"), q);
  d.party1Name = val("ofisAdi") || OFFICE_DEFAULTS.ofisAdi; d.party1Tel = val("ofisTel") || OFFICE_DEFAULTS.ofisTel; d.party1Adres = val("ofisAdres") || OFFICE_DEFAULTS.yer;
  d.party2Name = m.musAd; d.party2Tel = m.musTel;
  d.yerGostermeAmac = m.musIslem === "Kiralık" ? "Kiralama" : "Satın alma";
  d.yerGostermeBedel = q.qbBedel || "";
  d.yerGostermeTarihi = trDate();
  setData(d);
  // Müşteri kartına "gösterildi" kaydı
  const all = readJson(MUS_KEY), rec = all.find((x) => x.id === musId);
  if (rec) {
    rec.gosterilenler = [...(rec.gosterilenler || []).filter((g) => g.portId !== portId), { portId, tarih: trDate() }];
    rec.musSonGorusme = trDate();
    rec.updatedAt = nowTr(); rec.updatedAtIso = new Date().toISOString();
    writeJson(MUS_KEY, all);
    pushRecord("musteri", rec);
  }
  activateTab("form");
  toast("Yer gösterme belgesi hazırlandı. Müşteriye imzalatıp kaydedin.", "success", 4500);
}

/* ---------- Portföy ve müşteri bulut eşitlemesi ---------- */
const CRM_COLLS = { portfoy: { key: QUICK_KEY, remote: "portfoyler" }, musteri: { key: MUS_KEY, remote: "musteriler" } };
async function pushRecord(coll, rec) {
  try { const { db, fs } = await firebaseDb(); await fs.setDoc(fs.doc(db, CRM_COLLS[coll].remote, rec.id), rec); return true; }
  catch (e) { console.warn("Bulut kaydı yapılamadı", coll, e); return false; }
}
// Silinen kayıt bulutta "deleted" işaretiyle tutulur ki diğer cihazlarda geri gelmesin
function removeRecord(coll, id) {
  const c = CRM_COLLS[coll];
  const old = readJson(c.key).find((x) => x.id === id) || {};
  writeJson(c.key, readJson(c.key).filter((x) => x.id !== id));
  pushRecord(coll, { id, deleted: true, olusturanAd: old.olusturanAd || "", olusturanEmail: old.olusturanEmail || "", updatedAtIso: new Date().toISOString() });
}
async function syncCollection(coll) {
  const c = CRM_COLLS[coll];
  const { db, fs } = await firebaseDb();
  const snap = await fs.getDocs(fs.collection(db, c.remote));
  const remote = new Map();
  snap.forEach((d) => remote.set(d.id, { ...d.data(), id: d.id }));
  const local = new Map(readJson(c.key).map((x) => [x.id, x]));
  const merged = new Map();
  const ids = new Set([...local.keys(), ...remote.keys()]);
  const toPush = [];
  ids.forEach((id) => {
    const l = local.get(id), r = remote.get(id);
    if (l && (!r || parseSyncTime(l) > parseSyncTime(r))) { if (!l.deleted) merged.set(id, l); toPush.push(l); }
    else if (r && !r.deleted) merged.set(id, r);
  });
  writeJson(c.key, [...merged.values()].sort((a, b) => parseSyncTime(b) - parseSyncTime(a)));
  await Promise.all(toPush.map((x) => pushRecord(coll, x)));
  return merged.size;
}
async function syncCollections(silent = true) {
  try {
    const [p, m] = await Promise.all([syncCollection("portfoy"), syncCollection("musteri")]);
    renderQuickList(); renderMusteriList(); renderMusMatches(); renderPortMatches(); renderHomeSoon();
    if (!silent) toast(`Eşitlendi: ${p} portföy, ${m} müşteri.`, "success");
  } catch (e) {
    console.warn("Portföy/müşteri eşitlemesi yapılamadı", e);
    if (!silent) toast("Bulut eşitlemesi yapılamadı: " + e.message, "error");
  }
}
function syncCollectionsNow() { syncCollections(false); }

/* ---------- Firebase ---------- */
const FIREBASE_SETTINGS = {
  apiKey: "AIzaSyDvuNdOrDEt4oRZb1QeyzyToDNmms2RXV0",
  authDomain: "emlak-sozlesmem.firebaseapp.com",
  projectId: "emlak-sozlesmem",
  appId: "1:1023226700306:web:a3367ca2409d7d9bcf6ecb",
  collection: "sozlesmeler",
};
const FB_VER = "12.15.0";
let fbModsPromise = null;
function fbMods() {
  if (!fbModsPromise) {
    fbModsPromise = Promise.all([
      import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-firestore.js`),
      import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-auth.js`),
    ]).then(([appMod, fs, authMod]) => {
      const s = FIREBASE_SETTINGS;
      const app = appMod.getApps().length ? appMod.getApps()[0] : appMod.initializeApp({ apiKey: s.apiKey, authDomain: s.authDomain, projectId: s.projectId, appId: s.appId });
      return { app, fs, authMod, db: fs.getFirestore(app), auth: authMod.getAuth(app) };
    }).catch((e) => { fbModsPromise = null; throw e; });
  }
  return fbModsPromise;
}
async function firebaseDb() { const m = await fbMods(); return { db: m.db, fs: m.fs, collection: FIREBASE_SETTINGS.collection }; }
async function firebaseAuth() { const m = await fbMods(); return { auth: m.auth, authMod: m.authMod }; }
function setSyncState(ok, text) {
  const el = $("syncState");
  if (!el) return;
  el.classList.toggle("ok", ok === true);
  el.classList.toggle("err", ok === false);
  $("syncText").textContent = text;
}
let firebaseCache = [];
async function saveContractToFirebase(data) {
  try {
    const { db, fs, collection } = await firebaseDb();
    const payload = { ...data, updatedAtIso: data.updatedAtIso || new Date().toISOString() };
    for (const k of LEAKED_KEYS) payload[k] = fs.deleteField();
    await fs.setDoc(fs.doc(db, collection, data.sozlesmeNo), payload, { merge: true });
    setSyncState(true, "Bulut eşitlendi");
    return true;
  } catch (e) {
    console.warn("Firebase kayıt hatası", e);
    setSyncState(false, "Bulut kaydı yapılamadı");
    return false;
  }
}
async function deleteContractFromFirebaseByNo(no) {
  if (!no) return false;
  try {
    const { db, fs, collection } = await firebaseDb();
    await fs.deleteDoc(fs.doc(db, collection, no));
    return true;
  } catch (e) { console.warn("Firebase silme hatası", e); return false; }
}
function contractTypeFromNo(no) {
  no = String(no || "").toUpperCase();
  for (const t of ALL_TYPES) if (no.startsWith(codePrefix(t))) return t;
  return "";
}
function parseSyncTime(d) {
  const iso = d && d.updatedAtIso;
  if (iso) { const t = Date.parse(iso); if (!Number.isNaN(t)) return t; }
  const m = String((d && d.updatedAt) || "").match(/(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime() : 0;
}
function isRealContractRecord(d) {
  if (!d) return false;
  const no = String(d.sozlesmeNo || d.id || "");
  if (!no || no === "baglanti_testi") return false;
  let type = normalizeType(d.contractType || "");
  if (!labels[type]) type = contractTypeFromNo(no);
  return !!(labels[type] && /[A-ZÇĞİÖŞÜ]{2,}\d{3,}/i.test(no));
}
async function fetchRemoteContracts() {
  const { db, fs, collection } = await firebaseDb();
  const snap = await fs.getDocs(fs.collection(db, collection));
  const remote = [], dirty = [];
  snap.forEach((docSnap) => {
    const raw = docSnap.data() || {};
    if (LEAKED_KEYS.some((k) => k in raw)) dirty.push(docSnap.ref);
    const data = migrateData({ ...raw, id: docSnap.id, sozlesmeNo: raw.sozlesmeNo || docSnap.id });
    if (!labels[data.contractType]) data.contractType = contractTypeFromNo(data.sozlesmeNo) || "kira";
    if (isRealContractRecord(data)) remote.push(data);
  });
  // Eski sürümün kayıtlara yazdığı giriş bilgilerini buluttan temizle.
  if (dirty.length && currentUser) {
    const del = {}; LEAKED_KEYS.forEach((k) => { del[k] = fs.deleteField(); });
    Promise.all(dirty.map((ref) => fs.updateDoc(ref, del).catch(() => {}))).then(() => console.info(dirty.length + " kayıttan eski giriş alanları temizlendi."));
  }
  return remote;
}
async function refreshFirebaseCacheSilent() {
  try { firebaseCache = await fetchRemoteContracts(); recalibrateAllSequences(); return true; }
  catch (e) { console.warn("Firebase sıra kontrolü yapılamadı", e); return false; }
}
let syncing = null;
function syncFirebaseToLocal(silent = true) {
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      const remote = await fetchRemoteContracts();
      firebaseCache = remote;
      const map = new Map();
      getDrafts().forEach((d) => { if (isRealContractRecord(d)) map.set(d.sozlesmeNo, d); });
      remote.forEach((r) => {
        const old = map.get(r.sozlesmeNo);
        if (!old || parseSyncTime(r) >= parseSyncTime(old)) map.set(r.sozlesmeNo, old ? { ...old, ...r } : r);
      });
      const merged = [...map.values()].sort((a, b) => parseSyncTime(b) - parseSyncTime(a) || String(b.sozlesmeNo).localeCompare(String(a.sozlesmeNo)));
      setDrafts(merged);
      recalibrateAllSequences();
      renderSaved();
      const msg = remote.length ? `Bulut eşitlendi • ${remote.length} kayıt` : "Bulut bağlı • kayıt yok";
      if ($("firebaseStatus")) $("firebaseStatus").textContent = msg + " • " + new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
      setSyncState(true, msg);
      if (!silent) toast(msg, "success");
      return true;
    } catch (e) {
      console.warn("Firebase senkronizasyon hatası", e);
      setSyncState(false, "Bulut bağlantısı yok");
      if ($("firebaseStatus")) $("firebaseStatus").textContent = "Bulut eşitlemesi yapılamadı; cihazdaki kayıtlar gösteriliyor.";
      if (!silent) toast("Bulut eşitlemesi yapılamadı: " + e.message, "error");
      return false;
    } finally { syncing = null; }
  })();
  return syncing;
}

/* ---------- Kasa / Cari ---------- */
function getCariRecords() { return readJson(CARI_KEY); }
function setCariRecords(arr) { writeJson(CARI_KEY, (arr || []).slice(0, 2000)); }
function cariAmount(v) { return parseInt(digitsOnly(v) || "0", 10) || 0; }
function cariNewId() { return "CARI" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(); }
const CARI_TUR = { gelir: "Gelir", gider: "Gider", alacak: "Alacak", tahsilat: "Tahsilat" };
const CARI_DURUM = { tamam: "Tamamlandı", bekliyor: "Bekliyor", iptal: "İptal" };
function cariFormData(old) {
  return {
    id: val("cariId") || cariNewId(),
    olusturanAd: old?.olusturanAd || currentUser?.ad || "",
    olusturanEmail: old?.olusturanEmail || currentUser?.email || "",
    tur: val("cariTur") || "gelir", durum: val("cariDurum") || "tamam",
    tarih: val("cariTarih") || trDate(), vade: val("cariVade"), kisi: val("cariKisi"),
    tutar: formatTL(val("cariTutar")), tutarNum: cariAmount(val("cariTutar")),
    kategori: val("cariKategori"), sozlesmeNo: val("cariSozlesmeNo").trim().toUpperCase(), aciklama: val("cariAciklama"),
    updatedAtIso: new Date().toISOString(), updatedAt: nowTr(),
  };
}
function clearCariForm() {
  ["cariId", "cariVade", "cariKisi", "cariTutar", "cariSozlesmeNo", "cariAciklama"].forEach((id) => setVal(id, ""));
  setVal("cariTarih", trDate());
  setVal("cariTur", "gelir"); setVal("cariDurum", "tamam");
  if ($("cariKategori")) $("cariKategori").selectedIndex = 0;
  if ($("cariFormTitle")) $("cariFormTitle").textContent = "Yeni Kayıt";
}
function renderCariSummary(arr) {
  let gelir = 0, gider = 0, alacak = 0;
  arr.forEach((x) => {
    const n = Number(x.tutarNum || cariAmount(x.tutar) || 0);
    if (x.durum === "iptal") return;
    if (x.tur === "gider") gider += n;
    else if (x.tur === "alacak") { if (x.durum !== "tamam") alacak += n; }
    else if (x.tur === "gelir" || x.tur === "tahsilat") gelir += n;
  });
  $("cariTotalGelir").textContent = money(gelir);
  $("cariTotalGider").textContent = money(gider);
  $("cariNet").textContent = money(gelir - gider);
  $("cariNet").classList.toggle("neg", gelir - gider < 0);
  $("cariAlacak").textContent = money(alacak);
}
function populateCariAgentFilter(all) {
  const sel = $("cariAgentFilter");
  if (!sel) return;
  const cur = sel.value, names = {};
  all.forEach((x) => { if (x.olusturanEmail) names[x.olusturanEmail] = x.olusturanAd || x.olusturanEmail; });
  sel.innerHTML = '<option value="">Tüm danışmanlar</option>' + Object.keys(names).map((k) => `<option value="${esc(k)}">${esc(names[k])}</option>`).join("");
  if (cur && names[cur]) sel.value = cur;
}
function renderCariList() {
  renderHomeSoon();
  const all = getCariRecords();
  populateCariAgentFilter(all);
  let arr = all.slice().sort((a, b) => parseSyncTime(b) - parseSyncTime(a));
  if (currentUser?.rol === "admin" && val("cariAgentFilter")) arr = arr.filter((x) => x.olusturanEmail === val("cariAgentFilter"));
  renderCariSummary(arr);
  const tf = val("cariTypeFilter"), q = trLower(val("cariSearch"));
  arr = arr.filter((x) => (!tf || x.tur === tf) && (!q || trLower([x.kisi, x.aciklama, x.sozlesmeNo, x.kategori].join(" ")).includes(q)));
  const el = $("cariList");
  if (!el) return;
  if (!arr.length) { el.innerHTML = `<div class="empty">${all.length ? "Filtreye uygun kayıt yok." : "Henüz cari kaydı yok."}</div>`; return; }
  el.innerHTML = arr.map((x) => `<div class="rec"><div class="recMain"><div><div class="recTitle"><span class="pill ${esc(x.tur)}">${esc(CARI_TUR[x.tur] || x.tur)}</span>${esc(x.kisi || x.kategori || "Cari kayıt")}</div><div class="recMeta">${esc(x.tarih || "-")} • ${esc(x.kategori || "-")}${x.sozlesmeNo ? " • " + esc(x.sozlesmeNo) : ""} • ${esc(CARI_DURUM[x.durum] || x.durum || "-")}${x.vade ? " • Vade: " + esc(x.vade) : ""}${x.olusturanAd ? " • " + esc(x.olusturanAd) : ""}</div>${x.aciklama ? `<div class="recDesc">${esc(x.aciklama)}</div>` : ""}</div></div><div class="recActions"><span class="amount">${esc(x.tutar || money(x.tutarNum))}</span><button class="btn ghost sm" data-act="copen" data-id="${esc(x.id)}">Aç</button><button class="btn ghost sm danger" data-act="cdel" data-id="${esc(x.id)}">Sil</button></div></div>`).join("");
}
async function saveCari(ev) {
  const btn = ev?.target?.closest?.("button");
  const old = getCariRecords().find((x) => x.id === val("cariId"));
  const data = cariFormData(old);
  if (!data.kisi && !data.aciklama) { toast("Cari kişi/firma veya açıklama girin.", "warn"); return; }
  if (!data.tutarNum) { toast("Tutar girin.", "warn"); return; }
  await withBusy(btn, async () => {
    const arr = getCariRecords().filter((x) => x.id !== data.id);
    arr.unshift(data);
    setCariRecords(arr);
    renderCariList();
    const ok = await saveCariToFirebase(data);
    clearCariForm();
    toast(ok ? "Cari kayıt kaydedildi." : "Cari kayıt cihazda saklandı; buluta yazılamadı.", ok ? "success" : "warn");
  });
}
function editCari(id) {
  const d = getCariRecords().find((x) => x.id === id);
  if (!d) return;
  setVal("cariId", d.id); setVal("cariTur", d.tur || "gelir"); setVal("cariDurum", d.durum || "tamam"); setVal("cariTarih", d.tarih);
  setVal("cariVade", d.vade); setVal("cariKisi", d.kisi); setVal("cariTutar", d.tutar || money(d.tutarNum));
  setVal("cariKategori", d.kategori || "Diğer"); setVal("cariSozlesmeNo", d.sozlesmeNo); setVal("cariAciklama", d.aciklama);
  if ($("cariFormTitle")) $("cariFormTitle").textContent = "Kaydı Düzenle";
  window.scrollTo({ top: 0, behavior: "smooth" });
}
async function deleteCari(id) {
  const item = getCariRecords().find((x) => x.id === id);
  if (!item || !confirm(`${item.kisi || "Cari kayıt"} (${item.tutar || ""}) silinsin mi?`)) return;
  setCariRecords(getCariRecords().filter((x) => x.id !== id));
  renderCariList();
  const ok = await deleteCariFromFirebase(id);
  if (!ok) toast("Kayıt cihazdan silindi; buluttan silinemedi.", "warn");
}
async function saveCariToFirebase(data) {
  try { const { db, fs } = await firebaseDb(); await fs.setDoc(fs.doc(db, "cariKayitlari", data.id), data, { merge: true }); return true; }
  catch (e) { console.warn("Cari Firebase kayıt hatası", e); return false; }
}
async function deleteCariFromFirebase(id) {
  try { const { db, fs } = await firebaseDb(); await fs.deleteDoc(fs.doc(db, "cariKayitlari", id)); return true; }
  catch (e) { console.warn("Cari Firebase silme hatası", e); return false; }
}
async function syncCariFirebaseToLocal(silent = true) {
  try {
    if (!currentUser) return false;
    const { db, fs } = await firebaseDb();
    const admin = currentUser.rol === "admin";
    const col = fs.collection(db, "cariKayitlari");
    const snap = await fs.getDocs(admin ? col : fs.query(col, fs.where("olusturanEmail", "==", currentUser.email)));
    // Danışman cihazında başkalarının cari kayıtları tutulmaz
    const local = getCariRecords().filter((x) => admin || !x.olusturanEmail || x.olusturanEmail === currentUser.email);
    const map = new Map(local.map((x) => [x.id, x]));
    let n = 0;
    snap.forEach((d) => {
      const r = { ...d.data(), id: d.id }; n++;
      const old = map.get(r.id);
      if (!old || parseSyncTime(r) >= parseSyncTime(old)) map.set(r.id, r);
    });
    setCariRecords([...map.values()]);
    renderCariList();
    if ($("cariStatus")) $("cariStatus").textContent = `Bulut eşitlendi • ${n} kayıt`;
    if (!silent) toast("Cari kayıtlar eşitlendi.", "success");
    return true;
  } catch (e) {
    console.warn("Cari Firebase senkronizasyon hatası", e);
    if ($("cariStatus")) $("cariStatus").textContent = "Bulut eşitlemesi yapılamadı; cihazdaki kayıtlar gösteriliyor.";
    if (!silent) toast("Cari eşitleme yapılamadı: " + e.message, "error");
    return false;
  }
}

/* ---------- Yazdırma / PDF ---------- */
function asciiName(s) {
  const map = { ğ: "g", ü: "u", ş: "s", ı: "i", ö: "o", ç: "c", Ğ: "G", Ü: "U", Ş: "S", İ: "I", Ö: "O", Ç: "C" };
  return String(s).replace(/[ğüşıöçĞÜŞİÖÇ]/g, (c) => map[c]).replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function pdfFilename() {
  const title = asciiName(labels[val("contractType")]?.[2] || "Sozlesme") || "sozlesme";
  const who = asciiName(val("party2Name") || val("party1Name")).slice(0, 30);
  return [title, val("sozlesmeNo") || Date.now(), who].filter(Boolean).join("-") + ".pdf";
}
function printContract() {
  render();
  togglePreview(false);
  if (NATIVE) { setTimeout(() => NATIVE.print(labels[val("contractType")]?.[2] || "Sözleşme"), 50); return; }
  setTimeout(() => window.print(), 50);
}
function loadScriptOnce(src, id) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-loader-id="${id}"]`);
    if (existing) {
      if (existing.dataset.loaded) return resolve();
      existing.addEventListener("load", resolve, { once: true });
      existing.addEventListener("error", () => reject(new Error(id + " yüklenemedi")), { once: true });
      return;
    }
    const s = document.createElement("script");
    s.src = src; s.async = true; s.dataset.loaderId = id;
    s.onload = () => { s.dataset.loaded = "1"; resolve(); };
    s.onerror = () => { s.remove(); reject(new Error(id + " yüklenemedi (internet bağlantısını kontrol edin)")); };
    document.head.appendChild(s);
  });
}
async function ensurePdfLibs() {
  if (!window.html2canvas) await loadScriptOnce("https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js", "html2canvas");
  if (!(window.jspdf && window.jspdf.jsPDF)) await loadScriptOnce("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js", "jspdf");
}
// Her nüsha ayrı sayfadan başlar; uzun nüshalar satır/madde sınırlarından bölünür (yazı ortadan kesilmez).
async function buildPdfBlob() {
  render();
  await ensurePdfLibs();
  const CSS_W = 720, MARGIN_MM = 10, PAGE_W = 210, PAGE_H = 297;
  const contentWmm = PAGE_W - 2 * MARGIN_MM, contentHmm = PAGE_H - 2 * MARGIN_MM;
  const pxPerMm = CSS_W / contentWmm;
  const pageCss = contentHmm * pxPerMm;
  const wrap = document.createElement("div");
  wrap.className = "pdfRender";
  wrap.style.cssText = `position:fixed;left:-12000px;top:0;width:${CSS_W}px;background:#fff;z-index:-1`;
  wrap.innerHTML = `<article class="doc" style="width:${CSS_W}px">${$("doc").innerHTML}</article>`;
  document.body.appendChild(wrap);
  try {
    await Promise.all([...wrap.querySelectorAll("img")].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF("p", "mm", "a4");
    let first = true;
    for (const el of wrap.querySelectorAll(".copy")) {
      const top = el.getBoundingClientRect().top;
      const totalH = el.getBoundingClientRect().height;
      const cuts = [...new Set([...el.querySelectorAll("tr,.cl,.gap,h1,h2,.articleTitle,.initials,.legal,.handLine,.docSub,.bono,.senetBaslik,.signs,.officeHead,.meta,table,.clauseList")].map((n) => Math.round(n.getBoundingClientRect().bottom - top)))].sort((a, b) => a - b);
      const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: "#ffffff", windowWidth: 1000, logging: false });
      const k = canvas.width / el.getBoundingClientRect().width;
      let start = 0;
      while (start < totalH - 2) {
        let end = start + pageCss;
        if (end >= totalH) end = totalH;
        else {
          const best = cuts.filter((c) => c > start + pageCss * 0.5 && c <= end).pop();
          if (best) end = best;
        }
        const sliceH = Math.ceil((end - start) * k);
        const pc = document.createElement("canvas");
        pc.width = canvas.width; pc.height = sliceH;
        const ctx = pc.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, pc.width, pc.height);
        ctx.drawImage(canvas, 0, Math.floor(start * k), canvas.width, sliceH, 0, 0, canvas.width, sliceH);
        if (!first) pdf.addPage();
        first = false;
        pdf.addImage(pc.toDataURL("image/jpeg", 0.92), "JPEG", MARGIN_MM, MARGIN_MM, contentWmm, (end - start) / pxPerMm, undefined, "FAST");
        start = end;
      }
    }
    return pdf.output("blob");
  } finally { wrap.remove(); }
}
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] || "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
async function downloadBlob(blob, name) {
  if (NATIVE) { NATIVE.saveFile(await blobToBase64(blob), name, blob.type || "application/octet-stream"); return; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function downloadPdf(ev) {
  const btn = ev?.target?.closest?.("button");
  await withBusy(btn, async () => {
    try { toast("PDF hazırlanıyor…", "info", 1800); await downloadBlob(await buildPdfBlob(), pdfFilename()); }
    catch (e) { toast("PDF oluşturulamadı: " + e.message + ". Yazdır > PDF olarak kaydet seçeneğini kullanabilirsiniz.", "error", 6000); }
  });
}
function isShareCancelError(e) {
  const s = (String(e?.name || "") + " " + String(e?.message || "")).toLowerCase();
  return s.includes("abort") || s.includes("cancel") || s.includes("iptal");
}
async function sharePdfSystem(ev) {
  const btn = ev?.target?.closest?.("button");
  await withBusy(btn, async () => {
    let blob;
    try { toast("PDF hazırlanıyor…", "info", 1800); blob = await buildPdfBlob(); }
    catch (e) { toast("PDF oluşturulamadı: " + e.message, "error", 6000); return; }
    const title = labels[val("contractType")]?.[2] || "Sözleşme";
    if (NATIVE) { NATIVE.shareFile(await blobToBase64(blob), pdfFilename(), "application/pdf", `${title} - Sözleşme No: ${val("sozlesmeNo") || "-"}`); return; }
    const file = new File([blob], pdfFilename(), { type: "application/pdf" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title, text: `${title} - Sözleşme No: ${val("sozlesmeNo") || "-"}` }); return; }
      catch (e) { if (isShareCancelError(e)) return; console.warn("Paylaşım başarısız", e); }
    }
    await downloadBlob(blob, pdfFilename());
    toast("Bu cihaz doğrudan paylaşımı desteklemiyor; PDF indirildi. WhatsApp veya e-postaya dosya olarak ekleyebilirsiniz.", "info", 6000);
  });
}

/* ---------- İmza ---------- */
function updateSignatureLabels(t) {
  const info = labels[t] || labels.kira;
  $("sigTitleParty1").textContent = info[0] + " imzası";
  $("sigTitleParty2").textContent = info[1] + " imzası";
  const three = ["kira", "tahliye", "alimSatim", "satisVaadi"].includes(t);
  $("sigCardWitness").classList.toggle("hide", !three);
}
const pads = [
  { canvas: "sigCanvasParty1", input: "sigParty1" },
  { canvas: "sigCanvasParty2", input: "sigParty2" },
  { canvas: "sigCanvasWitness", input: "sigWitness" },
];
function resizeOneSignaturePad(item) {
  const c = $(item.canvas);
  if (!c) return;
  const rect = c.getBoundingClientRect();
  if (!rect.width) return; // görünmüyorken boyutlandırma yapma
  const ctx = c.getContext("2d");
  const w = Math.floor(rect.width), h = 160, ratio = window.devicePixelRatio || 1;
  c.width = w * ratio; c.height = h * ratio;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#0b3a8c";
  ctx.clearRect(0, 0, w, h);
  const src = val(item.input);
  if (src) {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(w / img.width, h / img.height);
      const dw = img.width * s, dh = img.height * s;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    };
    img.src = src;
  }
}
function loadSignaturesToCanvas() { pads.forEach(resizeOneSignaturePad); }
function initSignaturePads() {
  pads.forEach((item) => {
    const c = $(item.canvas);
    if (!c) return;
    const ctx = c.getContext("2d");
    let drawing = false, last = null, moved = false;
    const point = (e) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    c.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      drawing = true; moved = false;
      c.setPointerCapture?.(e.pointerId);
      last = point(e);
      ctx.beginPath(); ctx.arc(last.x, last.y, 1.1, 0, Math.PI * 2); ctx.fillStyle = ctx.strokeStyle; ctx.fill();
    });
    c.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      e.preventDefault();
      const p = point(e);
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      last = p; moved = true;
    });
    const end = () => {
      if (!drawing) return;
      drawing = false;
      try { $(item.input).value = c.toDataURL("image/png"); render(); } catch (e) {}
    };
    ["pointerup", "pointercancel"].forEach((ev) => c.addEventListener(ev, end));
  });
  let tm;
  window.addEventListener("resize", () => { clearTimeout(tm); tm = setTimeout(loadSignaturesToCanvas, 250); });
}
function clearSignature(inputId) {
  setVal(inputId, "");
  const item = pads.find((x) => x.input === inputId);
  if (item) resizeOneSignaturePad(item);
  render();
}
function clearAllSignatures() {
  if (!confirm("Tüm imzalar temizlensin mi?")) return;
  ["sigParty1", "sigParty2", "sigWitness"].forEach((id) => setVal(id, ""));
  loadSignaturesToCanvas();
  render();
}

function fillSampleRent() {
  if (formHasUserData() && !confirm("Formdaki bilgiler örnek verilerle değiştirilsin mi?")) return;
  editingExistingNo = "";
  setData({
    ...defaultData("kira"),
    party1Name: "Mülk Sahibi Ad Soyad", party2Name: "Kiracı Ad Soyad",
    tasinmazAdres: "Düzce / Cumayeri ... Mah. ... Sok. No: ... Daire: ...", mahalle: "Merkez",
    aylikKira: "25.000 TL", depozito: "25.000 TL", kiraBaslangic: "01.07.2026", kiraBitis: "1 yıl / 01.07.2027",
    demirbaslar: "Kombi, duşakabin, ankastre set, dolaplar, sayaçlar sağlam teslim edildi.",
  });
}

/* ---------- Giriş / kullanıcılar ---------- */
let currentUser = null;
// Kendi kendine kayıt olan hesap pasif açılır; yönetici "Aktif Et" diyene kadar veri göremez (firestore.rules).
async function ensureUserProfile(user) {
  const { db, fs } = await firebaseDb();
  const ref = fs.doc(db, "kullanicilar", user.uid);
  const snap = await fs.getDoc(ref);
  if (snap.exists()) return { id: user.uid, ...snap.data() };
  const profile = { ad: (user.email || "").split("@")[0], email: user.email, rol: "danisman", aktif: false, onayBekliyor: true, createdAt: new Date().toISOString() };
  await fs.setDoc(ref, profile);
  return { id: user.uid, ...profile };
}
function authErrorMessage(e) {
  const map = {
    "auth/invalid-credential": "E-posta veya şifre hatalı.", "auth/wrong-password": "E-posta veya şifre hatalı.",
    "auth/user-not-found": "Bu e-posta ile kayıtlı kullanıcı bulunamadı.", "auth/too-many-requests": "Çok fazla deneme yapıldı, lütfen biraz sonra tekrar deneyin.",
    "auth/invalid-email": "Geçersiz e-posta adresi.", "auth/user-disabled": "Bu hesap devre dışı bırakılmış.",
    "auth/network-request-failed": "İnternet bağlantısı kurulamadı.",
    "auth/missing-email": "E-posta adresini girin.",
  };
  if (String(e?.code || "").startsWith("auth/requests-from-referer")) return "Bu adresten giriş Firebase ayarlarında engellenmiş. Uygulamanın güncel sürümünü kurun.";
  return map[e?.code] || "Giriş başarısız: " + (e?.message || e?.code || "bilinmeyen hata");
}
function showAuthError(msg) { const b = $("authError"); if (!b) return; b.textContent = msg || ""; b.classList.toggle("hide", !msg); if (msg) showAuthInfo(""); }
function showAuthInfo(msg) { const b = $("authInfo"); if (!b) return; b.textContent = msg || ""; b.classList.toggle("hide", !msg); }
// Firebase'in kendi sıfırlama sayfası (firebaseapp.com) API anahtarı site kısıtlamasına takılabildiği için
// e-postadaki bağlantının kodu burada, izinli adresten kullanılır.
function toggleResetBox(open) {
  $("resetBox").classList.toggle("hide", !open);
  $("authForm").classList.toggle("hide", !!open);
  showAuthError("");
  if (open) setTimeout(() => $("resetLink").focus(), 50);
}
function extractOobCode(text) {
  const m = String(text || "").match(/oobCode(?:=|%3D)([A-Za-z0-9_\-%.]+)/);
  if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
  const t = String(text || "").trim();
  return /^[A-Za-z0-9_\-]{20,}$/.test(t) ? t : "";
}
async function confirmResetFromLink() {
  const code = extractOobCode(val("resetLink"));
  const p1 = val("resetPass"), p2 = val("resetPass2");
  showAuthError("");
  if (!code) { showAuthError("Bağlantı tanınmadı. E-postadaki sıfırlama bağlantısının tamamını yapıştırın."); return; }
  if (p1.length < 6) { showAuthError("Yeni şifre en az 6 karakter olmalı."); return; }
  if (p1 !== p2) { showAuthError("Şifreler aynı değil."); return; }
  await withBusy($("resetSubmit"), async () => {
    try {
      const { auth, authMod } = await firebaseAuth();
      const email = await authMod.verifyPasswordResetCode(auth, code);
      await authMod.confirmPasswordReset(auth, code, p1);
      ["resetLink", "resetPass", "resetPass2"].forEach((id) => setVal(id, ""));
      toggleResetBox(false);
      setVal("authEmail", email);
      showAuthInfo("Şifreniz değiştirildi. Giriş yapılıyor…");
      await authMod.signInWithEmailAndPassword(auth, email, p1);
    } catch (e) {
      const c = e?.code || "";
      showAuthError(c === "auth/invalid-action-code" || c === "auth/expired-action-code"
        ? "Bu bağlantının süresi dolmuş veya kullanılmış. \"Şifremi unuttum\" ile yeni bağlantı isteyin ve en yeni maildekini yapıştırın."
        : c === "auth/weak-password" ? "Şifre çok zayıf; en az 6 karakter kullanın." : authErrorMessage(e));
    }
  });
}
async function forgotPassword() {
  const email = val("authEmail").trim();
  showAuthError("");
  if (!email) { showAuthError("Şifre sıfırlama bağlantısı için önce e-posta adresinizi yazın."); $("authEmail").focus(); return; }
  await withBusy($("forgotBtn"), async () => {
    try {
      const { auth, authMod } = await firebaseAuth();
      auth.languageCode = "tr";
      await authMod.sendPasswordResetEmail(auth, email);
      toggleResetBox(true);
      showAuthInfo(email + " adresine şifre sıfırlama maili gönderildi (gereksiz/spam klasörüne de bakın). Maildeki bağlantıyı kopyalayıp aşağıdaki alana yapıştırın.");
    } catch (e) { showAuthError(authErrorMessage(e)); }
  });
}
async function doLogin(ev) {
  ev?.preventDefault?.();
  const email = val("authEmail").trim(), pass = val("authPass");
  showAuthError("");
  if (!email || !pass) { showAuthError("E-posta ve şifre gerekli."); return; }
  await withBusy($("authSubmit"), async () => {
    try { const { auth, authMod } = await firebaseAuth(); await authMod.signInWithEmailAndPassword(auth, email, pass); }
    catch (e) { showAuthError(authErrorMessage(e)); }
    finally { setVal("authPass", ""); }
  });
}
async function doLogout() {
  try { const { auth, authMod } = await firebaseAuth(); await authMod.signOut(auth); } catch (e) { console.warn("Çıkış yapılamadı", e); }
}
function applyRoleVisibility() {
  const isAdmin = currentUser?.rol === "admin";
  document.querySelectorAll(".adminOnly").forEach((el) => el.classList.toggle("hide", !isAdmin));
  if (!isAdmin && document.body.dataset.view === "admin") activateTab("home");
}
async function initAuthGate() {
  try {
    const { auth, authMod } = await firebaseAuth();
    authMod.onAuthStateChanged(auth, async (user) => {
      if (!user) {
        currentUser = null;
        applyRoleVisibility();
        $("userBar").classList.add("hide"); $("mobileLogout").classList.add("hide");
        $("authOverlay").classList.remove("hide");
        return;
      }
      try {
        const profile = await ensureUserProfile(user);
        if (profile.aktif === false) { showAuthError(profile.onayBekliyor ? "Hesabınız oluşturuldu; yöneticinin onaylaması bekleniyor." : "Hesabınız pasif durumda. Yöneticinizle iletişime geçin."); await doLogout(); return; }
        currentUser = { uid: user.uid, email: user.email, ad: profile.ad || user.email, rol: profile.rol || "danisman" };
        showAuthError("");
        $("authOverlay").classList.add("hide");
        $("userBar").classList.remove("hide"); $("mobileLogout").classList.remove("hide");
        $("userBarName").textContent = currentUser.ad;
        $("userBarRole").textContent = currentUser.rol === "admin" ? "Yönetici" : "Danışman";
        renderHomeSoon();
        $("userAvatar").textContent = (currentUser.ad || "?").trim().charAt(0).toLocaleUpperCase("tr-TR");
        applyRoleVisibility();
        syncFirebaseToLocal(true).then(() => { if (!editingExistingNo) { setVal("sozlesmeNo", nextContractNo(val("contractType"))); render(); } });
        syncCariFirebaseToLocal(true);
        syncCollections(true);
        loadRemoteDanismanlar();
      } catch (e) {
        console.warn("Profil yüklenemedi", e);
        showAuthError("Profil bilgisi alınamadı: " + (e.message || ""));
      }
    });
  } catch (e) {
    console.warn("Giriş sistemi başlatılamadı", e);
    showAuthError("Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edip sayfayı yenileyin.");
  }
}
async function adminCreateUser(ev) {
  if (currentUser?.rol !== "admin") { toast("Bu işlem için yönetici yetkisi gerekir.", "error"); return; }
  const ad = val("newUserAd").trim(), email = val("newUserEmail").trim(), pass = val("newUserPass"), rol = val("newUserRol") || "danisman";
  if (!ad || !email || !pass) { toast("Ad, e-posta ve şifre zorunludur.", "warn"); return; }
  if (pass.length < 6) { toast("Şifre en az 6 karakter olmalı.", "warn"); return; }
  await withBusy(ev?.target?.closest?.("button"), async () => {
    try {
      // REST ile oluşturulur; böylece yöneticinin kendi oturumu kapanmaz.
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_SETTINGS.apiKey}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: pass, returnSecureToken: false }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error.message || "Kullanıcı oluşturulamadı");
      const { db, fs } = await firebaseDb();
      await fs.setDoc(fs.doc(db, "kullanicilar", data.localId), { ad, email, rol, aktif: true, createdAt: new Date().toISOString(), createdBy: currentUser.email });
      $("adminUserStatus").textContent = `${ad} için hesap oluşturuldu. Giriş bilgilerini danışmana iletin.`;
      ["newUserAd", "newUserEmail", "newUserPass"].forEach((id) => setVal(id, ""));
      toast("Kullanıcı oluşturuldu.", "success");
      loadUsersList();
    } catch (e) {
      let msg = e.message || "Bilinmeyen hata";
      if (msg.includes("EMAIL_EXISTS")) msg = "Bu e-posta zaten kayıtlı.";
      if (msg.includes("WEAK_PASSWORD")) msg = "Şifre en az 6 karakter olmalı.";
      if (msg.includes("INVALID_EMAIL")) msg = "Geçersiz e-posta adresi.";
      toast("Kullanıcı oluşturulamadı: " + msg, "error", 6000);
    }
  });
}
async function loadUsersList() {
  if (currentUser?.rol !== "admin") return;
  try {
    const { db, fs } = await firebaseDb();
    const snap = await fs.getDocs(fs.collection(db, "kullanicilar"));
    const arr = [];
    snap.forEach((x) => arr.push({ id: x.id, ...x.data() }));
    arr.sort((a, b) => (a.ad || "").localeCompare(b.ad || "", "tr"));
    $("userList").innerHTML = arr.length ? arr.map((u) => {
      const self = u.id === currentUser.uid;
      const btn = self ? '<span class="muted small">Siz</span>' : `<button class="btn sm ${u.aktif === false ? "ok" : "ghost danger"}" data-act="utoggle" data-id="${esc(u.id)}" data-active="${u.aktif === false ? "1" : "0"}">${u.aktif === false ? (u.onayBekliyor ? "Onayla" : "Aktif Et") : "Pasif Yap"}</button>`;
      return `<div class="rec"><div class="recMain"><div class="avatar">${esc((u.ad || u.email || "?").charAt(0).toLocaleUpperCase("tr-TR"))}</div><div><div class="recTitle">${esc(u.ad || u.email || "-")}</div><div class="recMeta"><span class="pill role ${u.rol === "admin" ? "admin" : ""}">${u.rol === "admin" ? "Yönetici" : "Danışman"}</span>${u.aktif === false ? (u.onayBekliyor ? '<span class="pill warn">Onay bekliyor</span>' : '<span class="pill off">Pasif</span>') : ""}${esc(u.email || "")}</div></div></div><div class="recActions">${btn}</div></div>`;
    }).join("") : '<div class="empty">Henüz kullanıcı yok.</div>';
  } catch (e) { console.warn("Kullanıcı listesi alınamadı", e); $("userList").innerHTML = '<div class="empty">Kullanıcı listesi alınamadı.</div>'; }
}
async function toggleUserActive(uid, makeActive) {
  try {
    const { db, fs } = await firebaseDb();
    await fs.updateDoc(fs.doc(db, "kullanicilar", uid), { aktif: makeActive, onayBekliyor: false });
    toast(makeActive ? "Kullanıcı aktif edildi." : "Kullanıcı pasif yapıldı.", "success");
    loadUsersList();
  } catch (e) { toast("Güncellenemedi: " + e.message, "error"); }
}

/* ---------- Olaylar ---------- */
function bindEvents() {
  document.querySelectorAll("[data-nav]").forEach((b) => b.addEventListener("click", () => activateTab(b.dataset.nav)));
  document.querySelectorAll(".stepTab").forEach((b) => b.addEventListener("click", () => activateTab(b.dataset.tab)));
  document.addEventListener("input", (e) => {
    const id = e.target.id;
    if (id === "archiveSearch") renderSaved();
    else if (id === "quickSearch") renderQuickList();
    else if (id === "musSearch") renderMusteriList();
    else if (QUICK_FIELDS.includes(id)) { clearTimeout(portMatchTimer); portMatchTimer = setTimeout(renderPortMatches, 250); }
    else if (MUS_FIELDS.includes(id)) { clearTimeout(musMatchTimer); musMatchTimer = setTimeout(renderMusMatches, 250); }
    else if (id === "cariSearch") renderCariList();
    else if (e.target.dataset && e.target.dataset.ti !== undefined) {
      const a = getTaksitler(), i = +e.target.dataset.ti, k = e.target.dataset.tk;
      if (k === "tutar" && rowCur(a[i]) === "TL") reformatMoneyInput(e.target);
      if (a[i] && k !== "tur") { a[i][k] = e.target.value; setTaksitler(a); scheduleRender(); }
    }
    else if (CONTRACT_FIELD_SET.has(id) && id !== "contractType") scheduleRender();
  });
  document.addEventListener("change", (e) => {
    const id = e.target.id;
    if (id === "contractType") {
      const nt = e.target.value;
      if (formHasUserData() && !confirm("Belge türü değiştiğinde yeni boş form açılır. Mevcut bilgiler temizlensin mi?\n\n(Bilgileri korumak için önce Kaydet'e basın.)")) { e.target.value = lastType; return; }
      setContract(nt);
    } else if (id === "yetkiKiraImzaDanisman" && e.target.value === "__yeni") addDanismanFromPrompt();
    else if (e.target.dataset && e.target.dataset.ti !== undefined) {
      const a = getTaksitler(), i = +e.target.dataset.ti, k = e.target.dataset.tk;
      if (!a[i]) return;
      if (k === "miktar") e.target.value = isAltinRow(a[i]) ? formatGr(e.target.value) : formatKg(e.target.value);
      if (k === "tutar") e.target.value = formatCur(e.target.value, rowCur(a[i]));
      a[i][k] = e.target.value;
      setTaksitler(a);
      if (k === "tur") { if (isDovizRow(a[i]) || a[i].tur === "TL") a[i].tutar = formatCur(a[i].tutar || "", rowCur(a[i])); setTaksitler(a); renderTaksitEditor(); }
      render();
    }
    else if (id === "tgTur") render();
    else if (id === "alimSatimYerlesik") { renderTaksitEditor(); render(); }
    else if (id === "archiveType") renderSaved();
    else if (id === "musFilter") renderMusteriList();
    else if (id === "portDurumFilter" || id === "portTurFilter") renderQuickList();
    else if (QUICK_FIELDS.includes(id)) renderPortMatches();
    else if (MUS_FIELDS.includes(id)) renderMusMatches();
    else if (id === "cariTypeFilter" || id === "cariAgentFilter") renderCariList();
    else if (id === "importFile") { const f = e.target.files[0]; if (f) importJsonFile(f); e.target.value = ""; }
    else if (CONTRACT_FIELD_SET.has(id)) scheduleRender();
  });
  document.addEventListener("click", (e) => {
    const rf = e.target.closest("[data-rf]");
    if (rf) { remFilter = rf.dataset.rf; renderHome(); return; }
    const td = e.target.closest("[data-tdel]");
    if (td) { removeTaksit(+td.dataset.tdel); return; }
    const fee = e.target.closest("[data-fee-target]");
    if (fee) { setVal(fee.dataset.feeTarget, formatTL(fee.dataset.feeValue) + " + KDV"); render(); return; }
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const { act, no, id } = b.dataset;
    if (act === "open") loadDraft(no);
    else if (act === "ropen") { loadDraft(no); activateTab("details"); }
    else if (act === "rcari") { activateTab("cari"); editCari(id); }
    else if (act === "rdone") toggleRemDone(b.dataset.key);
    else if (act === "rcal") addReminderToCalendar(b.dataset.key);
    else if (act === "hnav") { if (b.dataset.to) activateTab(b.dataset.to); }
    else if (act === "del") deleteDraft(no);
    else if (act === "tahliye") applyTahliyeData(findDraft(no));
    else if (act === "ftype") { setVal("archiveType", b.dataset.type); renderSaved(); }
    else if (act === "qopen") loadQuickInfo(id);
    else if (act === "qapply") { if (loadQuickInfo(id)) applyQuickInfoToContract(); }
    else if (act === "qdel") deleteQuickInfo(id);
    else if (act === "qopenTab") { activateTab("quick"); loadQuickInfo(id); }
    else if (act === "qmatch") { if (loadQuickInfo(id)) setTimeout(() => $("portMatches")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }
    else if (act === "mopen") openMusteri(id);
    else if (act === "mmatch") openMusteri(id, true);
    else if (act === "mdel") deleteMusteri(id);
    else if (act === "yg") startYerGostermeFor(b.dataset.mus, b.dataset.port);
    else if (act === "copen") editCari(id);
    else if (act === "cdel") deleteCari(id);
    else if (act === "utoggle") toggleUserActive(id, b.dataset.active === "1");
  });
  $("authForm").addEventListener("submit", doLogin);
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && document.body.dataset.view === "contract") { e.preventDefault(); saveDraft(); }
    if (e.key === "Escape") togglePreview(false);
  });
  window.addEventListener("beforeprint", render);
}

// Android geri tuşu: true dönerse uygulama içinde işlendi, false ise uygulama kapanır.
window.appBack = function () {
  if (document.body.classList.contains("previewOpen")) { togglePreview(false); return true; }
  const view = document.body.dataset.view;
  if (view === "contract" && document.body.dataset.step !== "form") { activateTab(document.body.dataset.step === "sign" ? "details" : "form"); return true; }
  if (view && view !== "home") { activateTab("home"); return true; }
  return false;
};

function registerServiceWorker() {
  if (!NATIVE && "serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch((e) => console.warn("Service worker kaydedilemedi", e));
  }
}

(function init() {
  try { localStorage.removeItem("emlakFirebaseSettings"); localStorage.removeItem("emlakSozlesmeSonForm"); } catch (e) {}
  // Eski sürümün cihazda bıraktığı giriş bilgilerini temizle.
  try { const d = readJson(DRAFTS_KEY); if (d.some((x) => x && LEAKED_KEYS.some((k) => k in x))) setDrafts(d.map(migrateData)); } catch (e) {}
  initContractFields();
  bindEvents();
  initSignaturePads();
  setupMoneyFields();
  setData(defaultData("kira"));
  setQuickInfo(blankQuick());
  clearCariForm();
  renderSaved();
  renderQuickList();
  clearMusteriForm();
  renderMusteriList();
  activateTab("home");
  initAuthGate();
  registerServiceWorker();
  try {
    const q = new URLSearchParams(location.search);
    if (q.get("mode") === "resetPassword" && q.get("oobCode")) { toggleResetBox(true); setVal("resetLink", location.href); }
  } catch (e) {}
})();
