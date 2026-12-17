/* A simulated ncSender for the Tiling window: serves plugin/config.html inside a page shaped
   like an ncSender dialog and answers the HTTP API the window uses. It keeps a file store,
   the loaded program, the plugin's settings and the machine's work offset. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const THEME = `
:root { --color-surface:#1c222d; --color-surface-muted:#222a37; --color-border:#343d4d;
  --color-text-primary:#e6ecf2; --color-text-secondary:#94a3b8; --color-accent:#4090f7;
  --color-success:#43a047; --color-danger:#e53935; }
html,body { margin:0; min-height:100%; background:#090b0f; font-family:-apple-system,'Segoe UI',sans-serif; }
.app-bar { height:44px; background:#1c222d; border-bottom:1px solid #343d4d; color:#94a3b8; display:flex; align-items:center; padding:0 16px; font-size:14px; }
.app-bar b { color:#e6e9ef; margin-right:18px; }
.backdrop { display:flex; align-items:flex-start; justify-content:center; }
.dlg { margin:24px 12px; width:960px; max-width:calc(100vw - 24px); background:var(--color-surface); border:1px solid var(--color-border); border-radius:10px; box-shadow:0 20px 60px rgba(0,0,0,.6); }
.dlg-head { display:flex; justify-content:space-between; align-items:center; padding:12px 18px; border-bottom:1px solid var(--color-border); color:var(--color-text-primary); font-weight:600; }
.dlg-head span.x { color:var(--color-text-secondary); font-size:20px; }`;

class Sender {
  constructor(o) {
    o = o || {};
    this.files = Object.assign({}, o.files);          // path -> text
    this.job = null;                                   // { filename, status, isTemporary, sourceFile }
    this.current = '';
    this.settings = o.settings === undefined ? {} : o.settings;
    this.fw = Object.assign({ 22: '11', 23: '0', 32: '0', 130: '855', 131: '1250', 132: '120' }, o.fw);
    this.status = 'Idle';
    this.mpos = [-600, -900, -20];
    this.wco = [-840, -1240, -60];
    this.commands = []; this.saves = []; this.loads = []; this.puts = [];
    this.update = { hasUpdate: false, currentVersion: '0.1.0', latestVersion: '0.1.0', releaseNotes: '' };
    this.fail = {};                                    // name -> true: that call answers 500
    this.closed = 0;
    this.workspace = 'G54'; this.inch = false;         // what the controller has active now
    this.reply = null;                                 // an answer to the next command in place of success
    this.frozen = false;                               // ncSender does not show a new offset
    this.saveMs = 0;
  }
  loadStored(p) { this.current = this.files[p]; this.job = { filename: path.posix.basename(p), status: null, isTemporary: false, sourceFile: p }; }
  loadTemp(name, text, source) { this.current = text; this.job = { filename: name, status: null, isTemporary: true, sourceFile: source || null }; }
  state() {
    const w = this.mpos.map((v, i) => v - this.wco[i]);
    return { machineState: { status: this.status, MPos: this.mpos.join(','), WCO: this.wco.join(','), WPos: w.join(','), workspace: this.workspace }, jobLoaded: this.job };
  }
  command(cmd) {
    this.commands.push(cmd);
    if (this.reply) return this.reply;                 // ncSender answers 200 for a refused command too
    if (/G21/.test(cmd)) this.inch = false;
    const w = /G5[4-9]/.exec(cmd); if (w) this.workspace = w[0];
    const m = /G10 L20 P(\d) X(-?[\d.]+) Y(-?[\d.]+)$/.exec(cmd);
    const u = this.inch ? 25.4 : 1;
    if (m && !this.frozen && (m[1] === '0' || 53 + Number(m[1]) === Number(this.workspace.slice(1)))) { this.wco[0] = this.mpos[0] - parseFloat(m[2]) * u; this.wco[1] = this.mpos[1] - parseFloat(m[3]) * u; }
    return { status: 'success' };
  }
  page() {
    const html = fs.readFileSync(path.join(ROOT, 'plugin', 'config.html'), 'utf8');
    return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + THEME +
      '</style></head><body><div class="app-bar"><b>ncSender</b> Machine &nbsp;&middot;&nbsp; Plugins</div><div class="backdrop"><div class="dlg"><div class="dlg-head">Tiling <span class="x">&times;</span></div>' +
      html.replace(/__SERVER_PORT__/g, '0') + '</div></div><script>window.__closed=0;window.addEventListener("message",function(e){if(e.data&&e.data.type==="close-plugin-dialog")window.__closed++;});</scr' + 'ipt></body></html>';
  }
  listen() {
    const srv = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      const p = url.pathname;
      const json = (obj, code) => { const b = JSON.stringify(obj); res.writeHead(code || 200, { 'Content-Type': 'application/json' }); res.end(b); };
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let data = {};
        try { data = body ? JSON.parse(body) : {}; } catch (e) { data = {}; }
        if (req.method === 'GET') {
          if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(this.page()); }
          else if (p === '/api/server-state') { this.fail.state ? json({ error: 'down' }, 500) : json(this.state()); }
          else if (p === '/api/firmware') { this.fail.firmware ? json({ error: 'not connected' }, 500) : json({ settings: Object.fromEntries(Object.entries(this.fw).filter((e) => e[1] != null).map(([k, v]) => [k, { value: v }])) }); }
          else if (p.endsWith('/check-update')) json(this.update);
          else if (p.endsWith('/settings') && p.startsWith('/api/plugins/')) json(this.settings);
          else if (p === '/api/gcode-files/current/download') { if (!this.job) { res.writeHead(404); res.end('No file loaded'); } else { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(this.current); } }
          else if (p === '/api/gcode-files/file') { const f = this.files[url.searchParams.get('path')]; f === undefined ? json('File not found', 404) : json({ content: f }); }
          else json({ error: 'not found' }, 404);
        } else if (req.method === 'POST') {
          if (p === '/api/send-command') json(this.command(data.command || ''));
          else if (p === '/api/gcode-files/file/save') {
            if (this.fail.save) return json({ error: 'disk full' }, 500);
            setTimeout(() => { this.files[data.path] = data.content; this.saves.push(data.path); json({ success: true }); }, this.saveMs);
          } else if (p === '/api/gcode-files/load') {
            if (this.files[data.path] === undefined) return json({ error: 'File not found: ' + data.path }, 404);
            this.loads.push(data.path); this.loadStored(data.path); json({ success: true });
          } else if (p.endsWith('/update')) json({ success: true });
          else json({ error: 'not found' }, 404);
        } else if (req.method === 'PUT') {
          this.puts.push(data); this.settings = data; json({ success: true });
        } else json({ error: 'not found' }, 404);
      });
    });
    return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => { this.server = srv; this.url = 'http://127.0.0.1:' + srv.address().port + '/'; resolve(this); }));
  }
  stop() { if (this.server) this.server.close(); }
}
module.exports = { Sender };
