"use strict";
const $ = id => document.getElementById(id);
const VAKJES = 28, NAAM = { mama: "Mama", ellen: "Ellen" };
const DAGEN = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"];
const MAAND = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

// ---- datums en uren (altijd lokale tijd) ----
const twee = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${twee(d.getMonth() + 1)}-${twee(d.getDate())}`;
const datum = s => { const [j, m, d] = s.split("-").map(Number); return new Date(j, m - 1, d); };
const plus = (s, n) => { const d = datum(s); d.setDate(d.getDate() + n); return iso(d); };
const weekdag = s => (datum(s).getDay() + 6) % 7;
const maandag = s => plus(s, -weekdag(s));
const vandaag = () => iso(new Date());
const uur = v => `${8 + (v >> 1)}:${v % 2 ? "30" : "00"}`;
const hoofd = s => s[0].toUpperCase() + s.slice(1);
const langeDag = s => `${hoofd(DAGEN[weekdag(s)])} ${datum(s).getDate()} ${MAAND[datum(s).getMonth()]}`;

// ---- toestand ----
let sleutel = "", ik = null, week = maandag(vandaag()), dagZicht = null;
let maandZicht = null;            // eerste dag van de getoonde maand
let blokken = {};               // "mama|2026-12-02" -> [{van, tot, notitie}]
let wachtrij = Promise.resolve(), bezig = 0, versie = 0;
let veeg = null, kaart = null, verborgenSinds = 0;
const lijst = (wie, dag) => blokken[wie + "|" + dag] || [];

const bewaar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const haal = k => { try { return localStorage.getItem(k); } catch { return null; } };

// ---- databank ----
async function roep(functie, gegevens) {
  const stop = new AbortController(), klok = setTimeout(() => stop.abort(), 12000);
  try {
    const r = await fetch(`${AGENDA.url}/rest/v1/rpc/${functie}`, {
      method: "POST", signal: stop.signal, cache: "no-store",
      headers: { "Content-Type": "application/json", apikey: AGENDA.key },
      body: JSON.stringify({ sleutel, ...gegevens }),
    });
    const tekst = await r.text();
    if (!r.ok) {
      const fout = new Error(tekst);
      fout.sleutel = tekst.includes("ongeldige sleutel");
      throw fout;
    }
    return tekst ? JSON.parse(tekst) : null;
  } finally { clearTimeout(klok); }
}

function zet(van, gegevens) {
  for (let i = 0; i < 7; i++) for (const w in NAAM) delete blokken[w + "|" + plus(van, i)];
  for (const b of gegevens.blokken) (blokken[b.wie + "|" + b.dag] ||= []).push({ van: b.van, tot: b.tot, notitie: b.notitie });
}

async function laad() {
  if (!sleutel || veeg || bezig) return;
  const van = week, v = versie;
  try {
    const g = await roep("agenda_lees", { van_dag: van, tot_dag: plus(van, 6) });
    if (v !== versie || veeg) return;     // ondertussen zelf iets gewijzigd
    ik = g.wie; zet(van, g);
    bewaar("week", JSON.stringify({ sleutel, van, g }));
    if ($("melding").dataset.soort === "net") meld();
    teken();
  } catch (e) {
    if (e.sleutel) return welkom("Deze link werkt niet. Plak hier de juiste link:");
    if ($("melding").dataset.soort !== "fout") meld("Geen verbinding. De agenda is misschien niet up-to-date.", "Opnieuw", () => { meld(); laad(); }, "net");
  }
}

// Wijzig één dag in de eigen kolom: meteen tonen, daarna bewaren.
function wijzig(dag, nieuw, melding) {
  const k = ik + "|" + dag, oud = lijst(ik, dag);
  nieuw = nieuw.filter(b => b.van < b.tot).sort((a, b) => a.van - b.van);
  blokken[k] = nieuw; versie++; bezig++; teken();
  if (melding) meld(melding, "Herstel", () => { meld(); wijzig(dag, oud); });
  wachtrij = wachtrij.then(async () => {
    try {
      await roep("agenda_schrijf", { op_dag: dag, nieuwe: nieuw });
      if ($("melding").dataset.soort === "fout") meld();
    }
    catch {
      meld("Niet bewaard. Is er internet?", "Opnieuw", () => { meld(); wijzig(dag, nieuw); }, "fout");
      if (blokken[k] === nieuw) { blokken[k] = oud; teken(); }
    }
    bezig--; versie++;
    if (!bezig) laad();
  });
}

// ---- tekenen ----
function el(tag, klasse, tekst) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (tekst != null) e.textContent = tekst;
  return e;
}
const plaats = (e, van, tot) => { e.style.top = van / VAKJES * 100 + "%"; e.style.height = (tot - van) / VAKJES * 100 + "%"; return e; };

function tekenMaand() {
  const nu = vandaag(), d = datum(maandZicht), begin = maandag(maandZicht), r = $("rooster");
  r.className = "maand";
  r.replaceChildren(...DAGEN.map(n => el("span", "", n.slice(0, 2))), ...Array.from({ length: 42 }, (_, i) => {
    const dag = plus(begin, i);
    const k = el("button", (datum(dag).getMonth() === d.getMonth() ? "" : "buiten") + (dag === nu ? " nu" : ""), datum(dag).getDate());
    k.setAttribute("aria-label", langeDag(dag));
    k.onclick = () => { maandZicht = null; dagZicht = dag; week = maandag(dag); versie++; teken(); laad(); };
    return k;
  }));
  $("titel").replaceChildren(hoofd(MAAND[d.getMonth()]), el("small", "", d.getFullYear()));
  $("uitleg").textContent = "Tik op een dag.";
  $("maand").hidden = $("herinner").hidden = true;
  $("terug").hidden = false; $("terug").textContent = "Terug";
}

function teken() {
  if (!ik || veeg) return;
  if (maandZicht) return tekenMaand();
  $("maand").hidden = false;
  const nu = vandaag(), r = $("rooster"), dagen = dagZicht ? [dagZicht] : DAGEN.map((_, i) => plus(week, i));
  r.className = dagZicht ? "groot" : "";
  const uren = el("div", "uren"), kop = el("div", "kop", "x"), as = el("div", "as");
  kop.append(el("b", "", "x"));
  for (let u = 8; u <= 22; u++) { const i = el("i", "", dagZicht ? u + ":00" : u); i.style.top = (u - 8) / 14 * 100 + "%"; as.append(i); }
  uren.append(kop, el("div", "namen"), as);
  r.replaceChildren(uren, ...dagen.map(dag => {
    const d = el("div", "dag" + (dag === nu ? " vandaag" : ""));
    const k = el("button", "kop", DAGEN[weekdag(dag)].slice(0, 2));
    k.append(el("b", "", datum(dag).getDate()));
    k.setAttribute("aria-label", langeDag(dag) + " groot tonen");
    k.onclick = () => { dagZicht = dag; teken(); };
    const namen = el("div", "namen"), kolommen = el("div", "kolommen");
    for (const wie in NAAM) {
      namen.append(el("span", wie === ik ? "ik" : "", dagZicht ? NAAM[wie] : NAAM[wie][0]));
      const c = el("div", "kolom");
      c.dataset.wie = wie; c.dataset.dag = dag;
      for (const b of lijst(wie, dag)) {
        const e = plaats(el("div", "blok" + (b.notitie ? " notitie" : "")), b.van, b.tot);
        e.append(el("span", "", b.notitie));
        c.append(e);
      }
      kolommen.append(c);
    }
    d.append(k, namen, kolommen);
    return d;
  }));

  const t = $("titel"), a = datum(week), z = datum(plus(week, 6));
  if (dagZicht) t.replaceChildren(langeDag(dagZicht), el("small", "", dagZicht === nu ? "vandaag" : ""));
  else {
    const verschil = Math.round((a - datum(maandag(nu))) / 6048e5);
    const kort = d => `${d.getDate()} ${MAAND[d.getMonth()].slice(0, 3)}`;
    t.replaceChildren(verschil === 0 ? "Deze week" : verschil === 1 ? "Volgende week" : verschil === -1 ? "Vorige week" : `${kort(a)} – ${kort(z)}`,
      el("small", "", Math.abs(verschil) < 2 ? `${kort(a)} – ${kort(z)}` : String(z.getFullYear())));
  }
  const u = $("uitleg");
  if (dagZicht) u.replaceChildren("Veeg in de kolom ", el("b", "", NAAM[ik]), ".");
  else u.replaceChildren(el("b", "", "M"), " = Mama", el("br"), el("b", "", "E"), " = Ellen");
  const terug = $("terug");
  terug.hidden = !dagZicht && week === maandag(nu);
  $("herinner").hidden = !terug.hidden || haal("herinnering") === "ja";
  terug.textContent = dagZicht ? "Hele week" : "Deze week";
}

// ---- vegen en tikken ----
const vakje = (kolom, y) => { const r = kolom.getBoundingClientRect(); return Math.max(0, Math.min(VAKJES - 1, Math.floor((y - r.top) / r.height * VAKJES))); };

$("rooster").addEventListener("pointerdown", e => {
  const kolom = e.target.closest(".kolom");
  if (!kolom || veeg || !e.isPrimary || e.button) return;
  const { wie, dag } = kolom.dataset, v = vakje(kolom, e.clientY);
  const blok = lijst(wie, dag).find(b => b.van <= v && v < b.tot);
  veeg = { id: e.pointerId, kolom, wie, dag, start: v, x: e.clientX, y: e.clientY, blok, van: v, tot: v + 1, sleept: false };
  kolom.setPointerCapture(e.pointerId);
  if (wie === ik) toonKeuze();
});

function toonKeuze() {
  const { kolom, blok, van, tot, dag, sleept } = veeg;
  if (blok && !sleept) return;
  veeg.vlak ||= kolom.appendChild(el("div", "keuze" + (blok ? " wis" : "")));
  plaats(veeg.vlak, van, tot);
  $("bel").textContent = `${hoofd(DAGEN[weekdag(dag)].slice(0, 2))} ${uur(van)} – ${uur(tot)}${blok ? " vrij" : ""}`;
  $("bel").hidden = false;
}

$("rooster").addEventListener("pointermove", e => {
  if (!veeg || e.pointerId !== veeg.id || veeg.wie !== ik) return;
  if (!veeg.sleept && Math.abs(e.clientY - veeg.y) < 10) return;
  veeg.sleept = true;
  const v = vakje(veeg.kolom, e.clientY);
  let van = Math.min(v, veeg.start), tot = Math.max(v, veeg.start) + 1;
  if (veeg.blok) { van = Math.max(van, veeg.blok.van); tot = Math.min(tot, veeg.blok.tot); }
  else for (const b of lijst(ik, veeg.dag)) {           // stop aan een blok dat er al staat
    if (b.tot <= veeg.start) van = Math.max(van, b.tot);
    if (b.van > veeg.start) tot = Math.min(tot, b.van);
  }
  veeg.van = van; veeg.tot = tot; toonKeuze();
});

function eindeVeeg(e, telt) {
  if (!veeg || e.pointerId !== veeg.id) return;
  const { wie, dag, blok, van, tot, sleept, vlak, x, y } = veeg;
  veeg = null; vlak?.remove(); $("bel").hidden = true;
  if (!telt) return teken();
  if (wie !== ik) {
    if (Math.hypot(e.clientX - x, e.clientY - y) > 20) return;
    return blok ? open(wie, dag, blok) : meld(`${NAAM[wie]} is dan vrij.`);
  }
  if (blok && !sleept) return open(wie, dag, blok);
  const andere = lijst(ik, dag).filter(b => b !== blok);
  if (blok) return wijzig(dag, [...andere, { ...blok, tot: van }, { ...blok, van: tot }], `${uur(van)} – ${uur(tot)} is weer vrij.`);
  const nieuw = { van, tot, notitie: "" };
  wijzig(dag, [...andere, nieuw]);
  open(ik, dag, nieuw);
}
$("rooster").addEventListener("pointerup", e => eindeVeeg(e, true));
$("rooster").addEventListener("pointercancel", e => eindeVeeg(e, false));
$("rooster").addEventListener("contextmenu", e => e.preventDefault());

// ---- kaart met notitie ----
function open(wie, dag, b) {
  meld();
  const mijn = wie === ik;
  kaart = { mijn, dag, oorsprong: b.van, van: b.van, tot: b.tot, was: JSON.stringify([b.van, b.tot, b.notitie]) };
  $("k-wie").textContent = mijn ? "Bezet" : `${NAAM[wie]} is bezet`;
  $("k-dag").textContent = langeDag(dag);
  $("k-uren").textContent = `${uur(b.van)} – ${uur(b.tot)}`;
  $("k-lees").textContent = b.notitie || "Geen notitie.";
  $("k-notitie").value = b.notitie;
  $("k-uren").hidden = $("k-lees").hidden = mijn;
  $("k-bewerk").hidden = $("k-vrij").hidden = !mijn;
  tekenUren();
  $("kaart").showModal();
  $("k-wie").focus({ preventScroll: true });          // niet meteen het toetsenbord openen
}
const andereBlokken = () => lijst(ik, kaart.dag).filter(b => b.van !== kaart.oorsprong);
function kan(u, d) {
  const n = { van: kaart.van, tot: kaart.tot }; n[u] += d;
  return n.van >= 0 && n.tot <= VAKJES && n.van < n.tot && !andereBlokken().some(b => b.van < n.tot && b.tot > n.van);
}
function tekenUren() {
  $("k-van").textContent = uur(kaart.van); $("k-tot").textContent = uur(kaart.tot);
  if (kaart.mijn) for (const k of document.querySelectorAll(".uur button")) k.disabled = !kan(k.dataset.u, +k.dataset.d);
}
for (const k of document.querySelectorAll(".uur button")) k.onclick = () => {
  if (kan(k.dataset.u, +k.dataset.d)) { kaart[k.dataset.u] += +k.dataset.d; tekenUren(); }
};
function bewaarKaart() {
  if (!kaart?.mijn) return;
  const b = { van: kaart.van, tot: kaart.tot, notitie: $("k-notitie").value.trim() }, nu = JSON.stringify([b.van, b.tot, b.notitie]);
  if (nu === kaart.was) return;
  const rest = andereBlokken();
  kaart.was = nu; kaart.oorsprong = b.van;
  wijzig(kaart.dag, [...rest, b]);
}
$("k-klaar").onclick = () => $("kaart").close();
$("k-vrij").onclick = () => {
  const { dag, van, tot } = kaart, rest = andereBlokken();
  kaart = null; $("kaart").close();
  wijzig(dag, rest, `${uur(van)} – ${uur(tot)} is weer vrij.`);
};
$("kaart").addEventListener("close", () => { bewaarKaart(); kaart = null; });
$("kaart").addEventListener("click", e => { if (e.target === $("kaart")) {   // naast de kaart getikt
  const r = $("kaart").getBoundingClientRect();
  if (e.clientY > r.bottom || e.clientY < r.top || e.clientX < r.left || e.clientX > r.right) $("kaart").close();
} });

// ---- meldingen ----
let meldKlok;
function meld(tekst, knop, doe, soort = "") {
  clearTimeout(meldKlok);
  const m = $("melding"), [s, k] = m.children;
  m.hidden = !tekst; m.dataset.soort = tekst ? soort : "";
  if (!tekst) return;
  s.textContent = tekst; k.hidden = !knop; k.textContent = knop || ""; k.onclick = doe || null;
  if (!soort) meldKlok = setTimeout(() => meld(), knop ? 7000 : 2500);
}

// ---- herinnering: zondag en de 1ste om 19:00, via de agenda van de gsm ----
$("herinner").onclick = () => meld("Staat de herinnering in je gsm-agenda?", "Ja", () => { bewaar("herinnering", "ja"); meld(); teken(); }, "vraag");

// ---- bladeren ----
function blader(n) {
  if (maandZicht) { const d = datum(maandZicht); maandZicht = iso(new Date(d.getFullYear(), d.getMonth() + n, 1)); return teken(); }
  if (dagZicht) { dagZicht = plus(dagZicht, n); if (maandag(dagZicht) === week) return teken(); week = maandag(dagZicht); }
  else week = plus(week, 7 * n);
  versie++; teken(); laad();
}
$("vorige").onclick = () => blader(-1);
$("volgende").onclick = () => blader(1);
$("maand").onclick = () => {
  const nu = vandaag(), dag = dagZicht || (week === maandag(nu) ? nu : week);
  maandZicht = dag.slice(0, 8) + "01"; teken();
};
$("terug").onclick = () => {
  if (maandZicht) { maandZicht = null; return teken(); }
  if (dagZicht) { dagZicht = null; return teken(); }
  week = maandag(vandaag()); versie++; teken(); laad();
};

// ---- starten: de sleutel zit in de link, na het # ----
function welkom(tekst) { if (tekst) $("w-tekst").textContent = tekst; $("welkom").hidden = false; }
$("welkom").querySelector("form").onsubmit = e => {
  e.preventDefault();
  const s = $("w-link").value.trim().split("#").pop();
  if (s) { location.hash = s; start(); }
};
function start() {
  sleutel = location.hash.slice(1) || haal("sleutel") || "";
  if (!sleutel) return welkom();
  bewaar("sleutel", sleutel);
  if (!location.hash) history.replaceState(null, "", "#" + sleutel);   // zo klopt ook "Zet op beginscherm"
  $("welkom").hidden = true; ik = null; blokken = {}; versie++;
  try {                                                                // laatst gekende week meteen tonen
    const o = JSON.parse(haal("week"));
    if (o && o.sleutel === sleutel) { ik = o.g.wie; zet(o.van, o.g); teken(); }
  } catch {}
  laad();
}
addEventListener("hashchange", () => { if (location.hash.slice(1) !== sleutel) start(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { verborgenSinds = Date.now(); return bewaarKaart(); }
  if (Date.now() - verborgenSinds > 36e5 && !kaart) { dagZicht = maandZicht = null; week = maandag(vandaag()); versie++; }
  teken(); laad();
});
setInterval(() => { if (!document.hidden) laad(); }, 15000);
start();
