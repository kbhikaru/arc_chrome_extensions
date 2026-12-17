// Screenshot editor: draw rectangles, arrows, text, mosaic, pen and highlighter
// on a captured image, crop it, then hand the result back.
// Injected together with content.js; exposes window.__arcShotEditor.open().
(() => {
  if (window.__arcShotEditor) return;

  const ACCENT = "#5b4cff";
  const COLORS = ["#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#007aff", "#af52de", "#111111", "#ffffff"];
  // Per size step (small / medium / large), in CSS px of the original page.
  const LINE = [3, 5, 9];
  const FONT = [18, 26, 40];
  const MARKER = [14, 22, 32];
  const BLOCK = [8, 12, 18];
  const FONT_FAMILY = `-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Segoe UI", sans-serif`;

  const TOOLS = [
    { id: "move", key: "v", label: "選択・移動 (V)", icon: '<path d="M5 3l11 6.5-4.8 1.3L9.5 16z"/>' },
    { id: "rect", key: "r", label: "四角 (R)", icon: '<rect x="3.5" y="4.5" width="13" height="11" rx="1.5"/>' },
    { id: "arrow", key: "a", label: "矢印 (A)", icon: '<path d="M4 16L15.5 4.5M8.5 4h7.5v7.5"/>' },
    { id: "text", key: "t", label: "文字 (T)", icon: '<path d="M4.5 6V4h11v2M10 4v12.5M7.5 16.5h5"/>' },
    {
      id: "mosaic",
      key: "m",
      label: "モザイク (M)",
      icon: '<rect x="3.5" y="3.5" width="13" height="13" rx="1.5"/><path d="M3.5 10h13M10 3.5v13"/><path d="M3.5 3.5h6.5v6.5H3.5zM10 10h6.5v6.5H10z" fill="currentColor" stroke="none" opacity=".55"/>',
    },
    { id: "pen", key: "p", label: "ペン (P)", icon: '<path d="M4 16l.8-3.6L13.6 3.6l2.8 2.8-8.8 8.8z"/><path d="M11.6 5.6l2.8 2.8"/>' },
    {
      id: "marker",
      key: "h",
      label: "マーカー (H)",
      icon: '<path d="M6.5 12.5l6.8-8.8 3 3-8.8 6.8z"/><path d="M6.5 12.5l-.8 2.3 1.5 1.5 2.3-.8"/><path d="M3 17.5h6" stroke-width="2.4" opacity=".55"/>',
    },
    { id: "crop", key: "c", label: "切り抜き (C)", icon: '<path d="M6 2.5V14h11.5M2.5 6H14v11.5"/>' },
  ];

  window.__arcShotEditor = { open };

  function open(source, { scale = 1, onDone, onCancel } = {}) {
    const W = source.width;
    const H = source.height;
    const u = scale; // image px per CSS px of the original page

    // ---------- state ----------
    let objs = [];
    let crop = null; // {x, y, w, h} in image px
    let tool = "rect";
    let color = COLORS[0];
    let size = 1;
    let sel = -1;
    let draft = null; // object being drawn
    let cropDraft = null;
    let drag = null; // { kind, start, orig }
    let editing = null; // { index, ta }
    let scrollY = 0;
    let view = null;
    const past = [];
    const future = [];

    // ---------- DOM ----------
    const host = document.createElement("arcshot-editor");
    host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483647;";
    const shadow = host.attachShadow({ mode: "closed" });
    const svg = (inner) =>
      `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        * { box-sizing: border-box; }
        .root {
          position: fixed; inset: 0; display: flex; flex-direction: column;
          background: #141418; color: #fff;
          font: 500 13px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", sans-serif;
          animation: fade .15s ease-out;
        }
        @keyframes fade { from { opacity: 0; } }
        .top { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 14px 16px 10px; flex-wrap: wrap; position: relative; }
        .pill {
          display: flex; align-items: center; gap: 2px; padding: 5px; background: #fff; color: #333;
          border-radius: 999px; box-shadow: 0 6px 24px rgba(0,0,0,.35);
        }
        .pill button {
          width: 34px; height: 34px; display: grid; place-items: center; border: 0; border-radius: 999px;
          background: transparent; color: #444; cursor: pointer; padding: 0;
        }
        .pill button:hover { background: #eeeef3; }
        .pill button.on { background: #1d8bff; color: #fff; }
        .pill button:disabled { opacity: .3; cursor: default; background: transparent; }
        .pill svg { width: 20px; height: 20px; }
        .sep { width: 1px; height: 22px; background: #e2e2e8; margin: 0 4px; }
        .swatch { width: 22px !important; height: 22px !important; border-radius: 50% !important; margin: 0 2px; box-shadow: inset 0 0 0 1px rgba(0,0,0,.18); }
        .swatch.on { outline: 2px solid #1d8bff; outline-offset: 2px; background-clip: padding-box; }
        .dot { display: block; border-radius: 50%; background: currentColor; }
        .actions { position: absolute; right: 16px; top: 14px; display: flex; gap: 8px; }
        .actions button {
          font: inherit; border: 0; border-radius: 999px; padding: 10px 16px; cursor: pointer;
          background: rgba(255,255,255,.12); color: #fff;
        }
        .actions button:hover { background: rgba(255,255,255,.2); }
        .actions button.done { background: ${ACCENT}; }
        .actions button.done:hover { background: #6f62ff; }
        .stage { position: relative; flex: 1; min-height: 0; overflow: hidden; }
        canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; }
        textarea {
          position: absolute; margin: 0; padding: 0 2px; border: 0; outline: 1.5px dashed #1d8bff; outline-offset: 3px;
          background: rgba(255,255,255,.08); resize: none; overflow: hidden; white-space: pre;
          font-weight: 700; line-height: 1.25; min-width: 1.5em; field-sizing: content;
          text-shadow: 0 0 3px #fff, 0 0 3px #fff, 0 0 3px #fff;
        }
        .help { text-align: center; color: #999; font-size: 11px; padding: 8px 16px 12px; }
        kbd { font: inherit; background: rgba(255,255,255,.12); border-radius: 4px; padding: 1px 5px; }
        @media (max-width: 1100px) { .actions { position: static; } }
      </style>
      <div class="root">
        <div class="top">
          <div class="pill tools">
            ${TOOLS.map(
              (t, i) =>
                `${t.id === "crop" ? '<span class="sep"></span>' : ""}<button data-tool="${t.id}" title="${t.label}">${svg(t.icon)}</button>`
            ).join("")}
            <span class="sep"></span>
            <button class="undo" title="取り消し (⌘Z)">${svg('<path d="M7.5 5L4 8.5 7.5 12"/><path d="M4 8.5h8a4 4 0 010 8h-2"/>')}</button>
            <button class="redo" title="やり直し (⌘⇧Z)">${svg('<path d="M12.5 5L16 8.5 12.5 12"/><path d="M16 8.5H8a4 4 0 000 8h2"/>')}</button>
          </div>
          <div class="pill style">
            ${COLORS.map((c) => `<button class="swatch" data-color="${c}" title="色" style="background:${c}"></button>`).join("")}
            <span class="sep"></span>
            ${[0, 1, 2]
              .map((i) => `<button data-size="${i}" title="${["細", "中", "太"][i]}"><span class="dot" style="width:${4 + i * 4}px;height:${4 + i * 4}px"></span></button>`)
              .join("")}
          </div>
          <div class="actions">
            <button class="cancel">キャンセル</button>
            <button class="done">完了してコピー</button>
          </div>
        </div>
        <div class="stage"><canvas></canvas></div>
        <div class="help">
          <kbd>⌘Z</kbd> 取り消し ・ <kbd>Delete</kbd> 選んだ図形を削除 ・ 文字はダブルクリックで再編集 ・ <kbd>Enter</kbd> 完了してコピー ・ <kbd>Esc</kbd> 選択解除
        </div>
      </div>
    `;
    const stage = shadow.querySelector(".stage");
    const canvas = shadow.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    const undoBtn = shadow.querySelector(".undo");
    const redoBtn = shadow.querySelector(".redo");

    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    (document.body || document.documentElement).appendChild(host);

    // ---------- history ----------
    const plain = (o) => {
      const { _cache, ...rest } = o;
      return rest;
    };
    const snapshot = () => JSON.stringify({ objs: objs.map(plain), crop });
    function record() {
      past.push(snapshot());
      future.length = 0;
      syncButtons();
    }
    function restore(json) {
      const s = JSON.parse(json);
      objs = s.objs;
      if (JSON.stringify(s.crop) !== JSON.stringify(crop)) scrollY = 0;
      crop = s.crop;
      if (tool === "crop") cropDraft = crop ? { ...crop } : null;
      sel = -1;
      syncButtons();
      render();
    }
    function undo() {
      if (past.length < 2) return;
      future.push(past.pop());
      restore(past[past.length - 1]);
    }
    function redo() {
      if (!future.length) return;
      const s = future.pop();
      past.push(s);
      restore(s);
    }
    past.push(snapshot());

    // ---------- toolbar ----------
    function syncButtons() {
      for (const b of shadow.querySelectorAll("[data-tool]")) b.classList.toggle("on", b.dataset.tool === tool);
      for (const b of shadow.querySelectorAll("[data-color]")) b.classList.toggle("on", b.dataset.color === color);
      for (const b of shadow.querySelectorAll("[data-size]")) b.classList.toggle("on", Number(b.dataset.size) === size);
      undoBtn.disabled = past.length < 2;
      redoBtn.disabled = !future.length;
    }
    function setTool(t) {
      commitText();
      if (tool === "crop" && t !== "crop") {
        // Leaving crop mode applies the crop box.
        const next = cropDraft && cropDraft.w > 8 && cropDraft.h > 8 ? norm(cropDraft) : crop;
        if (JSON.stringify(next) !== JSON.stringify(crop)) {
          crop = next;
          record();
        }
        cropDraft = null;
      }
      if ((tool === "crop") !== (t === "crop")) scrollY = 0; // the visible area changes
      tool = t;
      if (t === "crop") cropDraft = crop ? { ...crop } : null;
      if (t !== "move") sel = -1;
      canvas.style.cursor = t === "move" ? "default" : t === "text" ? "text" : "crosshair";
      syncButtons();
      render();
    }
    shadow.querySelector(".tools").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.tool) setTool(b.dataset.tool);
      else if (b.classList.contains("undo")) undo();
      else if (b.classList.contains("redo")) redo();
    });
    shadow.querySelector(".style").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.color) color = b.dataset.color;
      if (b.dataset.size) size = Number(b.dataset.size);
      // Restyle the selected shape too.
      const o = editing ? objs[editing.index] : objs[sel];
      if (o) {
        if (b.dataset.color && o.t !== "mosaic") o.c = color;
        if (b.dataset.size) applySize(o);
        if (editing) styleTextarea();
        else record();
      }
      syncButtons();
      render();
    });
    function applySize(o) {
      if (o.t === "text") o.fs = FONT[size] * u;
      else if (o.t === "marker") o.lw = MARKER[size] * u;
      else if (o.t === "mosaic") {
        o.b = BLOCK[size] * u;
        delete o._cache;
      } else o.lw = LINE[size] * u;
    }
    shadow.querySelector(".cancel").addEventListener("click", () => close(false));
    shadow.querySelector(".done").addEventListener("click", () => close(true));

    // ---------- view (fit image into the stage, scroll tall images) ----------
    function region() {
      return tool === "crop" || !crop ? { x: 0, y: 0, w: W, h: H } : crop;
    }
    function layout() {
      const sw = stage.clientWidth;
      const sh = stage.clientHeight;
      const R = region();
      const pad = 24;
      const natural = 1 / u; // show at the page's original size at most
      const fitBoth = Math.min((sw - pad * 2) / R.w, (sh - pad * 2) / R.h, natural);
      const fitWidth = Math.min((sw - pad * 2) / R.w, natural);
      // Very tall shots (full page): fit the width and scroll instead of shrinking to a sliver.
      const k = fitBoth < fitWidth * 0.5 ? fitWidth : fitBoth;
      const contentH = R.h * k;
      const scroll = contentH > sh - pad * 2;
      const maxScroll = Math.max(0, contentH + pad * 2 - sh);
      scrollY = Math.min(Math.max(0, scrollY), maxScroll);
      view = {
        R,
        k,
        ox: (sw - R.w * k) / 2,
        oy: scroll ? pad - scrollY : (sh - contentH) / 2,
        sw,
        sh,
        maxScroll,
      };
    }
    const toImg = (px, py) => ({ x: view.R.x + (px - view.ox) / view.k, y: view.R.y + (py - view.oy) / view.k });
    const toScreen = (x, y) => ({ x: view.ox + (x - view.R.x) * view.k, y: view.oy + (y - view.R.y) * view.k });

    // ---------- drawing ----------
    const measure = document.createElement("canvas").getContext("2d");
    function textLines(o) {
      return String(o.text).split("\n");
    }
    function textBox(o) {
      measure.font = `700 ${o.fs}px ${FONT_FAMILY}`;
      const lines = textLines(o);
      const w = Math.max(...lines.map((l) => measure.measureText(l).width), o.fs * 0.5);
      return { x: o.x, y: o.y, w, h: lines.length * o.fs * 1.25 };
    }
    function drawObj(c, o) {
      c.save();
      c.lineCap = "round";
      c.lineJoin = "round";
      if (o.t === "rect") {
        c.strokeStyle = o.c;
        c.lineWidth = o.lw;
        c.beginPath();
        c.roundRect(o.x, o.y, o.w, o.h, Math.min(o.lw * 1.2, Math.abs(o.w) / 2, Math.abs(o.h) / 2));
        c.stroke();
      } else if (o.t === "arrow") {
        const { x1, y1, x2, y2 } = o;
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const len = Math.hypot(x2 - x1, y2 - y1);
        const head = Math.min(Math.max(o.lw * 3.6, 10 * u), len * 0.6);
        c.strokeStyle = o.c;
        c.fillStyle = o.c;
        c.lineWidth = o.lw;
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(x2 - Math.cos(ang) * head * 0.7, y2 - Math.sin(ang) * head * 0.7);
        c.stroke();
        c.beginPath();
        c.moveTo(x2, y2);
        c.lineTo(x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45));
        c.lineTo(x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45));
        c.closePath();
        c.lineWidth = o.lw * 0.6;
        c.fill();
        c.stroke();
      } else if (o.t === "pen" || o.t === "marker") {
        c.strokeStyle = o.c;
        c.lineWidth = o.lw;
        if (o.t === "marker") {
          c.globalAlpha = 0.4;
          c.globalCompositeOperation = "multiply";
          c.lineCap = "butt";
        }
        c.beginPath();
        o.pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
        if (o.pts.length === 1) c.lineTo(o.pts[0][0] + 0.1, o.pts[0][1]);
        c.stroke();
      } else if (o.t === "mosaic") {
        const r = norm(o);
        if (r.w >= 1 && r.h >= 1) {
          const key = `${r.x},${r.y},${r.w},${r.h},${o.b}`;
          if (!o._cache || o._cache.key !== key) {
            const tw = Math.max(1, Math.ceil(r.w / o.b));
            const th = Math.max(1, Math.ceil(r.h / o.b));
            const tmp = document.createElement("canvas");
            tmp.width = tw;
            tmp.height = th;
            tmp.getContext("2d").drawImage(source, r.x, r.y, r.w, r.h, 0, 0, tw, th);
            o._cache = { key, tmp, tw, th };
          }
          c.imageSmoothingEnabled = false;
          c.drawImage(o._cache.tmp, 0, 0, o._cache.tw, o._cache.th, r.x, r.y, r.w, r.h);
        }
      } else if (o.t === "text") {
        c.font = `700 ${o.fs}px ${FONT_FAMILY}`;
        c.textBaseline = "top";
        const outline = o.c.toLowerCase() === "#ffffff" ? "#111" : "#fff";
        textLines(o).forEach((line, i) => {
          const y = o.y + i * o.fs * 1.25 + o.fs * 0.1;
          c.strokeStyle = outline;
          c.lineWidth = o.fs * 0.2;
          c.strokeText(line, o.x, y);
          c.fillStyle = o.c;
          c.fillText(line, o.x, y);
        });
      }
      c.restore();
    }
    function drawScene(c, { skip = -1 } = {}) {
      c.drawImage(source, 0, 0);
      objs.forEach((o, i) => i !== skip && drawObj(c, o));
    }
    function norm(o) {
      const x = Math.round(Math.max(0, Math.min(o.x, o.x + o.w)));
      const y = Math.round(Math.max(0, Math.min(o.y, o.y + o.h)));
      const x2 = Math.round(Math.min(W, Math.max(o.x, o.x + o.w)));
      const y2 = Math.round(Math.min(H, Math.max(o.y, o.y + o.h)));
      return { x, y, w: x2 - x, h: y2 - y };
    }
    function bbox(o) {
      if (o.t === "rect" || o.t === "mosaic") {
        const x = Math.min(o.x, o.x + o.w);
        const y = Math.min(o.y, o.y + o.h);
        return { x, y, w: Math.abs(o.w), h: Math.abs(o.h) };
      }
      if (o.t === "arrow") {
        return { x: Math.min(o.x1, o.x2), y: Math.min(o.y1, o.y2), w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) };
      }
      if (o.t === "text") return textBox(o);
      const xs = o.pts.map((p) => p[0]);
      const ys = o.pts.map((p) => p[1]);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }

    function render() {
      layout();
      const dpr = window.devicePixelRatio || 1;
      const cw = Math.round(view.sw * dpr);
      const ch = Math.round(view.sh * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const { R, k, ox, oy } = view;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // drop shadow behind the picture
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,.5)";
      ctx.shadowBlur = 24;
      ctx.fillStyle = "#fff";
      ctx.fillRect(ox, oy, R.w * k, R.h * k);
      ctx.restore();

      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(k, k);
      ctx.translate(-R.x, -R.y);
      ctx.beginPath();
      ctx.rect(R.x, R.y, R.w, R.h);
      ctx.clip();
      ctx.imageSmoothingQuality = "high";
      drawScene(ctx, { skip: editing ? editing.index : -1 });
      if (draft) drawObj(ctx, draft);

      // selection frame
      const so = objs[sel];
      if (so && !editing) {
        const b = bbox(so);
        const p = 6 / k;
        ctx.setLineDash([5 / k, 4 / k]);
        ctx.lineWidth = 1.5 / k;
        ctx.strokeStyle = "#1d8bff";
        ctx.strokeRect(b.x - p, b.y - p, b.w + p * 2, b.h + p * 2);
        ctx.setLineDash([]);
        ctx.fillStyle = "#fff";
        const hs = 7 / k;
        for (const [hx, hy] of [
          [b.x - p, b.y - p],
          [b.x + b.w + p, b.y - p],
          [b.x - p, b.y + b.h + p],
          [b.x + b.w + p, b.y + b.h + p],
        ]) {
          ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
          ctx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
        }
      }

      // crop mode: darken everything outside the crop box
      if (tool === "crop") {
        const c = cropDraft && cropDraft.w && cropDraft.h ? norm(cropDraft) : null;
        ctx.fillStyle = "rgba(0,0,0,.55)";
        ctx.beginPath();
        ctx.rect(0, 0, W, H);
        if (c) ctx.rect(c.x, c.y, c.w, c.h);
        ctx.fill("evenodd");
        if (c) {
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 2 / k;
          ctx.strokeRect(c.x, c.y, c.w, c.h);
          ctx.lineWidth = 0.75 / k;
          ctx.strokeStyle = "rgba(255,255,255,.6)";
          ctx.beginPath();
          for (const f of [1 / 3, 2 / 3]) {
            ctx.moveTo(c.x + c.w * f, c.y);
            ctx.lineTo(c.x + c.w * f, c.y + c.h);
            ctx.moveTo(c.x, c.y + c.h * f);
            ctx.lineTo(c.x + c.w, c.y + c.h * f);
          }
          ctx.stroke();
        }
      }
      ctx.restore();

      if (tool === "crop") {
        ctx.fillStyle = "rgba(255,255,255,.9)";
        ctx.font = `500 12px -apple-system, "Hiragino Sans", sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(
          cropDraft ? "ドラッグで範囲を選び直せます ・ 別のツールを選ぶと確定 ・ ダブルクリックで解除" : "残したい範囲をドラッグしてください",
          view.sw / 2,
          16
        );
        ctx.textAlign = "start";
      }
      if (editing) positionTextarea();
    }

    // ---------- hit testing ----------
    function distToSeg(px, py, x1, y1, x2, y2) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2)) : 0;
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }
    function hit(p) {
      const tol = 8 / view.k;
      for (let i = objs.length - 1; i >= 0; i--) {
        const o = objs[i];
        if (o.t === "arrow") {
          if (distToSeg(p.x, p.y, o.x1, o.y1, o.x2, o.y2) <= tol + o.lw / 2) return i;
        } else if (o.t === "pen" || o.t === "marker") {
          for (let j = 0; j < o.pts.length; j++) {
            const a = o.pts[j];
            const b = o.pts[Math.min(j + 1, o.pts.length - 1)];
            if (distToSeg(p.x, p.y, a[0], a[1], b[0], b[1]) <= tol + o.lw / 2) return i;
          }
        } else {
          const b = bbox(o);
          if (p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol) return i;
        }
      }
      return -1;
    }
    function moveObj(o, orig, dx, dy) {
      if (o.t === "rect" || o.t === "mosaic" || o.t === "text") {
        o.x = orig.x + dx;
        o.y = orig.y + dy;
      } else if (o.t === "arrow") {
        o.x1 = orig.x1 + dx;
        o.y1 = orig.y1 + dy;
        o.x2 = orig.x2 + dx;
        o.y2 = orig.y2 + dy;
      } else o.pts = orig.pts.map(([x, y]) => [x + dx, y + dy]);
    }

    // ---------- text editing ----------
    function startText(index) {
      sel = -1;
      const ta = document.createElement("textarea");
      ta.spellcheck = false;
      ta.value = objs[index].text;
      editing = { index, ta };
      stage.appendChild(ta);
      styleTextarea();
      ta.addEventListener("input", () => {
        objs[index].text = ta.value;
        positionTextarea();
      });
      ta.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          commitText();
        } else if (e.key === "Escape") {
          e.preventDefault();
          commitText();
        }
      });
      ta.addEventListener("blur", () =>
        setTimeout(() => {
          if (editing?.ta === ta) commitText();
        }, 0)
      );
      render();
      setTimeout(() => {
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }, 0);
    }
    function styleTextarea() {
      if (!editing) return;
      const o = objs[editing.index];
      const ta = editing.ta;
      ta.style.color = o.c;
      ta.style.caretColor = o.c;
      ta.style.fontFamily = FONT_FAMILY;
      positionTextarea();
    }
    function positionTextarea() {
      if (!editing) return;
      const o = objs[editing.index];
      const p = toScreen(o.x, o.y);
      const ta = editing.ta;
      const fs = o.fs * view.k;
      ta.style.fontSize = fs + "px";
      ta.style.left = p.x - 2 + "px";
      ta.style.top = p.y + "px";
      ta.rows = Math.max(1, ta.value.split("\n").length);
    }
    function commitText() {
      if (!editing) return;
      const { index, ta } = editing;
      editing = null;
      ta.remove();
      const o = objs[index];
      if (!o.text.trim()) {
        objs.splice(index, 1);
        sel = -1;
      } else {
        sel = tool === "move" || tool === "text" ? index : -1;
      }
      if (snapshot() !== past[past.length - 1]) record();
      render();
    }

    // ---------- pointer ----------
    function pointer(e) {
      const r = canvas.getBoundingClientRect();
      return toImg(e.clientX - r.left, e.clientY - r.top);
    }
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      if (editing) {
        commitText();
        if (tool === "text") return; // a click outside just finishes the text
      }
      const p = pointer(e);
      canvas.setPointerCapture(e.pointerId);

      if (tool === "move" || (tool !== "crop" && tool !== "pen" && tool !== "marker" && hit(p) === sel && sel >= 0)) {
        const i = hit(p);
        sel = i;
        if (i >= 0) drag = { kind: "move", start: p, orig: JSON.parse(JSON.stringify(plain(objs[i]))) };
        render();
        return;
      }
      if (tool === "text") {
        const i = hit(p);
        if (i >= 0 && objs[i].t === "text") return startText(i);
        objs.push({ t: "text", x: p.x, y: p.y - FONT[size] * u * 0.6, text: "", c: color, fs: FONT[size] * u });
        return startText(objs.length - 1);
      }
      sel = -1;
      if (tool === "crop") {
        cropDraft = { x: p.x, y: p.y, w: 0, h: 0 };
        drag = { kind: "crop", start: p };
      } else if (tool === "rect") {
        draft = { t: "rect", x: p.x, y: p.y, w: 0, h: 0, c: color, lw: LINE[size] * u };
      } else if (tool === "mosaic") {
        draft = { t: "mosaic", x: p.x, y: p.y, w: 0, h: 0, b: BLOCK[size] * u };
      } else if (tool === "arrow") {
        draft = { t: "arrow", x1: p.x, y1: p.y, x2: p.x, y2: p.y, c: color, lw: LINE[size] * u };
      } else if (tool === "pen") {
        draft = { t: "pen", pts: [[p.x, p.y]], c: color, lw: LINE[size] * u };
      } else if (tool === "marker") {
        draft = { t: "marker", pts: [[p.x, p.y]], c: color === "#ffffff" ? "#ffcc00" : color, lw: MARKER[size] * u };
      }
      drag = drag || { kind: "draw", start: p };
      render();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drag) {
        if (tool === "move" || tool === "text") {
          const i = hit(pointer(e));
          canvas.style.cursor = i >= 0 ? (tool === "text" && objs[i].t === "text" ? "text" : "move") : tool === "text" ? "text" : "default";
        }
        return;
      }
      const p = pointer(e);
      if (drag.kind === "move") {
        moveObj(objs[sel], drag.orig, p.x - drag.start.x, p.y - drag.start.y);
      } else if (drag.kind === "crop") {
        const cx = Math.max(0, Math.min(W, p.x));
        const cy = Math.max(0, Math.min(H, p.y));
        cropDraft = { x: drag.start.x, y: drag.start.y, w: cx - drag.start.x, h: cy - drag.start.y };
      } else if (draft) {
        if (draft.t === "rect" || draft.t === "mosaic") {
          let w = p.x - draft.x;
          let h = p.y - draft.y;
          if (e.shiftKey) {
            // Shift: square
            const m = Math.max(Math.abs(w), Math.abs(h));
            w = Math.sign(w || 1) * m;
            h = Math.sign(h || 1) * m;
          }
          draft.w = w;
          draft.h = h;
        } else if (draft.t === "arrow") {
          draft.x2 = p.x;
          draft.y2 = p.y;
        } else {
          let x = p.x;
          let y = p.y;
          if (draft.t === "marker" && e.shiftKey) y = draft.pts[0][1]; // straight line
          draft.pts.push([x, y]);
        }
      }
      render();
    });
    const endPointer = () => {
      if (!drag) return;
      const kind = drag.kind;
      drag = null;
      if (kind === "move") {
        if (snapshot() !== past[past.length - 1]) record();
      } else if (kind === "crop") {
        const c = cropDraft ? norm(cropDraft) : null;
        if (c && c.w > 8 && c.h > 8) cropDraft = c;
        else cropDraft = crop ? { ...crop } : null;
      } else if (draft) {
        const tiny =
          ((draft.t === "rect" || draft.t === "mosaic") && (Math.abs(draft.w) < 4 * u || Math.abs(draft.h) < 4 * u)) ||
          (draft.t === "arrow" && Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) < 6 * u);
        if (!tiny) {
          if (draft.t === "rect" || draft.t === "mosaic") Object.assign(draft, (({ x, y, w, h }) => ({ x, y, w, h }))(bbox(draft)));
          objs.push(draft);
          sel = draft.t === "pen" || draft.t === "marker" ? -1 : objs.length - 1;
          record();
        }
        draft = null;
      }
      render();
    };
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);
    canvas.addEventListener("dblclick", (e) => {
      const p = pointer(e);
      if (tool === "crop") {
        cropDraft = null;
        crop = null;
        record();
        render();
        return;
      }
      const i = hit(p);
      if (i >= 0 && objs[i].t === "text") startText(i);
    });
    stage.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (!view.maxScroll) return;
        scrollY += e.deltaY;
        render();
      },
      { passive: false }
    );

    // ---------- keyboard ----------
    function onKey(e) {
      if (editing) return; // the textarea handles its own keys
      e.stopPropagation();
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z") {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      } else if (mod && k === "y") {
        e.preventDefault();
        redo();
      } else if (mod && (k === "c" || k === "enter")) {
        e.preventDefault();
        close(true);
      } else if (mod) {
        // leave other browser shortcuts alone
      } else if ((k === "delete" || k === "backspace") && sel >= 0) {
        e.preventDefault();
        objs.splice(sel, 1);
        sel = -1;
        record();
        render();
      } else if (k === "escape") {
        e.preventDefault();
        if (tool === "crop") setTool("move");
        else {
          sel = -1;
          render();
        }
      } else if (k === "enter") {
        e.preventDefault();
        close(true);
      } else if (k.startsWith("arrow") && sel >= 0) {
        e.preventDefault();
        const step = (e.shiftKey ? 10 : 1) * u;
        const o = objs[sel];
        const orig = JSON.parse(JSON.stringify(plain(o)));
        moveObj(o, orig, k === "arrowleft" ? -step : k === "arrowright" ? step : 0, k === "arrowup" ? -step : k === "arrowdown" ? step : 0);
        record();
        render();
      } else {
        const t = TOOLS.find((t) => t.key === k);
        if (t) {
          e.preventDefault();
          setTool(t.id);
        }
      }
    }
    window.addEventListener("keydown", onKey, true);
    const onResize = () => render();
    window.addEventListener("resize", onResize);

    // ---------- finish ----------
    function exportCanvas() {
      const R = crop || { x: 0, y: 0, w: W, h: H };
      const out = document.createElement("canvas");
      out.width = Math.max(1, Math.round(R.w));
      out.height = Math.max(1, Math.round(R.h));
      const c = out.getContext("2d");
      c.translate(-R.x, -R.y);
      drawScene(c);
      return out;
    }
    function close(done) {
      commitText();
      if (tool === "crop") setTool("move"); // apply a pending crop box
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onResize);
      document.documentElement.style.overflow = prevOverflow;
      const result = done ? exportCanvas() : null;
      host.remove();
      if (done) onDone?.(result, past.length > 1);
      else onCancel?.();
    }

    setTool("rect");
    syncButtons();
    requestAnimationFrame(render);
  }
})();
