// Lokale testversie: dezelfde app en dezelfde SQL, met een databank in het geheugen.
// npm install && npm start  ->  http://localhost:4173/#test-mama  of  #test-ellen
import { PGlite } from "@electric-sql/pglite";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const pad = p => fileURLToPath(new URL("../" + p, import.meta.url));
const db = new PGlite();
await db.exec("create role anon");
await db.exec(await readFile(pad("supabase/migrations/20261202140000_agenda.sql"), "utf8"));
await db.exec(`insert into prive.sleutels values ('mama', sha256('test-mama')), ('ellen', sha256('test-ellen')); set role anon`);
const types = { html: "text/html; charset=utf-8", css: "text/css", js: "text/javascript", png: "image/png", ics: "text/calendar" };
createServer(async (q, a) => {
  const p = new URL(q.url, "http://x").pathname;
  try {
    if (p.startsWith("/rest/v1/rpc/")) {
      let t = ""; for await (const c of q) t += c;
      const g = JSON.parse(t);
      const r = p.endsWith("agenda_lees")
        ? await db.query("select public.agenda_lees($1,$2,$3) r", [g.sleutel, g.van_dag, g.tot_dag])
        : await db.query("select public.agenda_schrijf($1,$2,$3) r", [g.sleutel, g.op_dag, JSON.stringify(g.nieuwe)]);
      a.setHeader("Content-Type", "application/json");
      return a.end(p.endsWith("agenda_lees") ? JSON.stringify(r.rows[0].r) : "");
    }
    if (p === "/config.js") { a.setHeader("Content-Type", types.js); return a.end('window.AGENDA={url:"",key:"test"}'); }
    const f = { "/": "index.html", "/app.js": "app.js", "/stijl.css": "stijl.css", "/icoon.png": "icoon.png", "/herinnering.ics": "herinnering.ics" }[p];
    if (!f) { a.statusCode = 404; return a.end(); }
    a.setHeader("Content-Type", types[f.split(".").pop()]); a.end(await readFile(pad("docs/" + f)));
  } catch (e) { a.statusCode = 400; a.end(JSON.stringify({ message: e.message })); }
}).listen(4173, "127.0.0.1", () => console.log("http://localhost:4173/#test-mama"));
