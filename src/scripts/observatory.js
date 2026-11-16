// Concept Observatory: one canvas, six arrangements of the same counted data.
// No dependencies. The data file is built by observatory/build_observatory.py in the KB repo.

const HUES = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c', '#9085e9', '#e66767'];
const OTHER = '#8f8a80';
const INK = [245, 240, 232];
const VIEWS = ['sky', 'map', 'arrivals', 'zipf', 'rising', 'list'];
const KIND = {
	coinage: 'his coinage', framework: 'framework', metaphor: 'metaphor', thesis: 'position',
	borrowed: 'term he leans on', person: 'thinker he thinks with',
};
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const hash01 = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10000) / 10000; };

export async function start(url) {
	const app = $('#app'), stage = $('#stage'), cv = $('#sky'), ctx = cv.getContext('2d');
	const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
	let D;
	try {
		[D] = await Promise.all([
			fetch(url).then((r) => r.json()),
			document.fonts.load('700 20px Atkinson'), document.fonts.load('400 20px Atkinson'),
		]);
	} catch (e) {
		$('#loading').textContent = 'The data did not load. Try again in a moment.';
		return;
	}
	$('#loading').remove();

	// ---------- data ----------
	const C = D.concepts, P = D.pages, YEARS = D.meta.years, NY = YEARS.length;
	const byId = new Map(C.map((c) => [c.id, c]));
	const famIds = Object.keys(D.families).sort((a, b) => (D.families[a].order ?? 99) - (D.families[b].order ?? 99));
	const famColor = (f) => { const i = famIds.indexOf(f); return i < 0 || i >= HUES.length ? OTHER : HUES[i]; };
	const famLabel = (f) => D.families[f]?.label ?? 'Other';
	const nMax = Math.max(...C.map((c) => c.n)), nMin = Math.min(...C.map((c) => c.n));
	const maxRank = C.length;
	for (const c of C) {
		c.color = famColor(c.fam);
		c.ai = Math.max(0, YEARS.indexOf(c.arrive));
		let run = 0;
		c.cum = YEARS.map((y, i) => { run += c.years[y] || 0; return i < c.ai ? 0 : run; });
		c.nb = c.nbrs.map(([id, co]) => [byId.get(id), co]).filter(([n]) => n);
		c.jit = hash01(c.id);
		c.x0 = c.sx; c.y0 = c.sy;      // sky position from the build; x,y are the live position
		c.x = c.y = 0; c.a = 0; c.s = 0; c.la = 0; c.lab = null;
	}

	// ---------- state ----------
	const st = { view: 'sky', sel: null, focus: C[0].id, hover: null, yi: NY - 1, fam: null, sort: 'rank', dir: 1 };
	const Z = { k: 1, x: 0, y: 0 };
	let W = 0, H = 0, DPR = 1, phone = false, minF = 12, maxF = 46;
	let anim = null, zanim = null, raf = 0, axisA = 0, playing = null, bg = null, lines = [], capH = 40;

	const nAt = (c) => c.cum[st.yi];
	const tier = (n) => (n <= 0 ? 0 : Math.pow(clamp((Math.log(n) - Math.log(nMin)) / (Math.log(nMax) - Math.log(nMin) || 1), 0, 1), 1.3));
	const fontFor = (c) => { const n = nAt(c); return n <= 0 ? 0 : minF + (maxF - minF) * tier(n); };

	// ---------- geometry ----------
	const box = () => ({ L: phone ? 44 : 70, R: W - (phone ? 16 : 40), T: phone ? 58 : 64, B: H - (phone ? 34 : 44) });
	const yUses = (n) => { const b = box(); return b.B - (Math.log(n) / Math.log(nMax * 1.15)) * (b.B - b.T); };
	const xRank = (r) => { const b = box(); return b.L + (Math.log(r) / Math.log(maxRank)) * (b.R - b.L); };
	const y0 = YEARS[0], y1 = YEARS[NY - 1] + 1;
	const xYear = (y) => { const b = box(); return b.L + ((y - y0) / (y1 - y0)) * (b.R - b.L); };
	const xTrend = (t) => { const b = box(); return b.L + ((clamp(t, -5, 5) + 5) / 10) * (b.R - b.L); };

	function targets(view) {
		const T = new Map();
		lines = [];
		if (view === 'sky' || view === 'list') {
			const px = phone ? 22 : 70, top = capH + (phone ? 22 : 30), bot = phone ? 30 : 40;
			for (const c of C) T.set(c, { x: px + c.x0 * (W - 2 * px - (phone ? 30 : 60)), y: top + c.y0 * (H - top - bot), a: 1 });
		} else if (view === 'map') {
			const f = byId.get(st.focus) || C[0];
			const cx = W / 2, cy = H / 2 + (phone ? 10 : 6);
			const rx1 = W * (phone ? 0.27 : 0.2), ry1 = H * (phone ? 0.25 : 0.27);
			const rx2 = W * (phone ? 0.4 : 0.37), ry2 = H * (phone ? 0.42 : 0.43);
			for (const c of C) T.set(c, { x: cx + (c.x0 - 0.5) * W * 1.6, y: cy + (c.y0 - 0.5) * H * 1.6, a: 0 });
			T.set(f, { x: cx, y: cy, a: 1, ring: 0, ang: 0 });
			const used = new Set([f]);
			const ring1 = f.nb.slice(0, 8).map(([n]) => n);
			ring1.forEach((n) => used.add(n));
			const n1 = ring1.length || 1, per = phone ? 1 : 2;
			ring1.forEach((n, i) => {
				const a = -Math.PI / 2 + (i * 2 * Math.PI) / n1 + (n1 % 2 ? 0 : Math.PI / n1);
				T.set(n, { x: cx + Math.cos(a) * rx1, y: cy + Math.sin(a) * ry1, a: 1, ring: 1, ang: a });
				lines.push([f, n, 0.5, f.nb[i][1]]);
			});
			ring1.forEach((n, i) => {
				const a0 = -Math.PI / 2 + (i * 2 * Math.PI) / n1 + (n1 % 2 ? 0 : Math.PI / n1);
				const kids = n.nb.map(([m]) => m).filter((m) => !used.has(m)).slice(0, per);
				kids.forEach((m, j) => {
					used.add(m);
					const a = a0 + ((j - (kids.length - 1) / 2) * (2 * Math.PI)) / n1 / (per + 0.4);
					T.set(m, { x: cx + Math.cos(a) * rx2, y: cy + Math.sin(a) * ry2, a: 0.85, ring: 2, ang: a });
					lines.push([n, m, 0.22, 1]);
				});
			});
		} else {
			for (const c of C) {
				const y = yUses(c.n);
				const x = view === 'zipf' ? xRank(c.rank) : view === 'arrivals' ? xYear(c.arrive + 0.08 + c.jit * 0.84) : xTrend(c.trend);
				T.set(c, { x, y, a: 1 });
			}
		}
		return T;
	}

	function go(view, instant) {
		const T = targets(view === 'list' ? 'sky' : view);
		const t0 = performance.now(), dur = instant || reduce ? 0 : 950;
		for (const c of C) {
			const t = T.get(c);
			c.fx = c.x; c.fy = c.y; c.tx = t.x; c.ty = t.y; c.ta = t.a; c.ring = t.ring; c.ang = t.ang;
			if (!dur) { c.x = t.x; c.y = t.y; }
		}
		anim = dur ? { t0, dur } : null;
		kick();
	}

	// ---------- drawing ----------
	const measureCache = new Map();
	function fontStr(c, px) { return `${c.kind === 'person' ? 'italic ' : ''}${px >= 19 || c === selNode() ? 700 : 400} ${px}px Atkinson, system-ui, sans-serif`; }
	function measure(c, px) {
		const f = fontStr(c, px), k = c.id + f;
		let w = measureCache.get(k);
		if (w === undefined) { ctx.font = f; w = ctx.measureText(c.label).width; measureCache.set(k, w); }
		return w;
	}
	const selNode = () => (st.sel ? byId.get(st.sel) : null);
	const sx = (c) => c.x * Z.k + Z.x, sy = (c) => c.y * Z.k + Z.y;
	const rad = (c) => 1.6 + 3.4 * tier(nAt(c));

	function emphasis() {
		// who is lit: returns a function c -> 0..1 multiplier, and the set of forced labels
		const s = selNode(), force = new Set();
		let near = null;
		if (st.view === 'map') { for (const c of C) if (c.ta > 0) force.add(c); }
		if (s && st.view !== 'map') { near = new Set([s, ...s.nb.map(([n]) => n)]); near.forEach((n) => force.add(n)); }
		const h = st.hover ? byId.get(st.hover) : null;
		if (h) force.add(h);
		const dim = (c) => {
			let m = 1;
			if (st.fam && c.fam !== st.fam) m *= 0.1;
			if (near && !near.has(c)) m *= 0.28;
			return m;
		};
		return { dim, force, near, s, h };
	}

	function place(em) {
		const rects = [];
		const hit = (r) => { for (const q of rects) if (r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y) return true; return false; };
		const order = C.slice().sort((a, b) => (em.force.has(b) - em.force.has(a)) || (b === em.s) - (a === em.s) || nAt(b) - nAt(a));
		for (const c of order) {
			c.want = null;
			if (c.a < 0.03 || c.s < 1) continue;
			const forced = em.force.has(c);
			if (!forced && em.dim(c) < 0.2) continue;
			const X = sx(c), Y = sy(c);
			if (X < -60 || X > W + 60 || Y < -30 || Y > H + 30) continue;
			let px = Math.round(c.s);
			if (st.view === 'map') px = c.ring === 0 ? (phone ? 27 : 38) : c.ring === 1 ? clamp(px, 15, phone ? 19 : 27) : clamp(px, 13, phone ? 14 : 18);
			else if (forced) px = Math.max(px, 14);
			const w = measure(c, px), h = px * 1.12, r = rad(c), g = 5, pad = phone ? 5 : 3;
			let cand = [
				{ x: X + r + g, y: Y - h / 2 }, { x: X - r - g - w, y: Y - h / 2 },
				{ x: X - w / 2, y: Y - r - 3 - h }, { x: X - w / 2, y: Y + r + 3 },
			];
			if (st.view === 'map' && c.ring) {
				const cs = Math.cos(c.ang), sn = Math.sin(c.ang);
				const pref = cs > 0.35 ? 0 : cs < -0.35 ? 1 : sn < 0 ? 2 : 3;
				cand = [cand[pref], ...cand.filter((_, i) => i !== pref)];
			} else if (st.view === 'map') cand = [cand[2], cand[3], cand[0], cand[1]];
			let chosen = null;
			for (const q of cand) {
				const rct = { x: q.x - pad, y: q.y - pad + 1, w: w + 2 * pad, h: h + 2 * pad - 2 };
				if (rct.x < 2 || rct.x + rct.w > W - 2 || rct.y < capH) { if (!forced) continue; }
				if (!hit(rct)) { chosen = { x: q.x - 2, y: q.y - 1, w: w + 4, h: h + 2, hx: rct }; break; }
			}
			if (!chosen && forced) { const q = cand[0]; chosen = { x: q.x - 2, y: q.y - 1, w: w + 4, h: h + 2 }; }
			if (chosen) {
				chosen.x = clamp(chosen.x, 2, Math.max(2, W - chosen.w - 2));
				chosen.px = px;
				rects.push(chosen.hx || chosen);
				c.want = { ox: chosen.x - X, oy: chosen.y - Y, w: chosen.w, h: chosen.h, px };
			}
		}
		// the star itself also takes a little room, so small labels do not sit on big stars
	}

	function makeBg() {
		bg = document.createElement('canvas');
		bg.width = Math.round(W * DPR); bg.height = Math.round(H * DPR);
		const g = bg.getContext('2d');
		g.scale(DPR, DPR);
		const grad = g.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.45, Math.max(W, H) * 0.75);
		grad.addColorStop(0, '#15151c'); grad.addColorStop(0.55, '#0d0d11'); grad.addColorStop(1, '#08080a');
		g.fillStyle = grad; g.fillRect(0, 0, W, H);
		let seed = 11;
		const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
		const count = Math.round((W * H) / 2600);
		for (let i = 0; i < count; i++) {
			const x = rnd() * W, y = rnd() * H, r = rnd() < 0.92 ? 0.5 + rnd() * 0.5 : 0.9 + rnd() * 0.7;
			g.fillStyle = `rgba(${rnd() < 0.5 ? '201,185,154' : '220,225,240'},${0.1 + rnd() * 0.32})`;
			g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
		}
	}

	function drawAxes(a) {
		if (a < 0.02 || !['arrivals', 'zipf', 'rising'].includes(st.view)) return;
		const b = box();
		ctx.save();
		ctx.font = `${phone ? 12 : 13}px Atkinson, system-ui, sans-serif`;
		ctx.textBaseline = 'middle';
		const grid = `rgba(201,185,154,${0.1 * a})`, txt = `rgba(185,178,164,${0.95 * a})`;
		// y: uses
		ctx.textAlign = 'left';
		for (const n of [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000]) {
			if (n > nMax * 1.15) break;
			const Y = yUses(n) * Z.k + Z.y;
			if (Y < 44 || Y > H - 22) continue;
			ctx.strokeStyle = grid; ctx.beginPath(); ctx.moveTo(0, Y); ctx.lineTo(W, Y); ctx.stroke();
			ctx.fillStyle = txt; ctx.fillText(n + (n === 1 ? ' use' : ''), 8, Y - 9);
		}
		// x
		ctx.textAlign = 'center';
		const xt = [];
		if (st.view === 'zipf') for (const r of [1, 2, 5, 10, 20, 50, 100, 200, 500]) { if (r <= maxRank) xt.push([xRank(r), r === 1 ? 'rank 1' : String(r)]); }
		if (st.view === 'arrivals') for (const y of YEARS) xt.push([xYear(y + 0.5), phone ? "'" + String(y).slice(2) : String(y), xYear(y)]);
		if (st.view === 'rising') for (const [t, l] of [[-5, 'gone quiet'], [-3, '8× less'], [-1.585, '3× less'], [0, 'the same'], [1.585, '3× more'], [3, '8× more'], [5, 'new']]) xt.push([xTrend(t), l]);
		let last = -1e9;
		for (const [wx, label, edge] of xt) {
			const X = wx * Z.k + Z.x;
			if (edge !== undefined) { const E = edge * Z.k + Z.x; ctx.strokeStyle = grid; ctx.beginPath(); ctx.moveTo(E, 44); ctx.lineTo(E, H); ctx.stroke(); }
			else { ctx.strokeStyle = grid; ctx.beginPath(); ctx.moveTo(X, 44); ctx.lineTo(X, H - 22); ctx.stroke(); }
			if (X < 30 || X > W - 20 || X - last < ctx.measureText(label).width + 10) continue;
			last = X;
			ctx.fillStyle = txt; ctx.fillText(label, X, H - 11);
		}
		if (st.view === 'rising') {
			const X = xTrend(0) * Z.k + Z.x;
			ctx.strokeStyle = `rgba(201,185,154,${0.4 * a})`; ctx.setLineDash([3, 5]);
			ctx.beginPath(); ctx.moveTo(X, 44); ctx.lineTo(X, H - 22); ctx.stroke(); ctx.setLineDash([]);
		}
		if (st.view === 'zipf') {
			const z = D.meta.zipf, f = (r) => Math.exp(z.intercept + z.slope * Math.log(r));
			ctx.strokeStyle = `rgba(201,185,154,${0.55 * a})`; ctx.setLineDash([6, 6]); ctx.lineWidth = 1.2;
			ctx.beginPath();
			ctx.moveTo(xRank(1) * Z.k + Z.x, yUses(f(1)) * Z.k + Z.y);
			ctx.lineTo(xRank(maxRank) * Z.k + Z.x, yUses(Math.max(1, f(maxRank))) * Z.k + Z.y);
			ctx.stroke(); ctx.setLineDash([]);
		}
		ctx.restore();
	}

	function draw() {
		const em = emphasis();
		ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
		if (bg) ctx.drawImage(bg, 0, 0, W, H); else { ctx.fillStyle = '#0b0b0d'; ctx.fillRect(0, 0, W, H); }
		drawAxes(axisA);

		// constellation names, very quiet, in the sky only
		if (st.view === 'sky' && !em.near && !phone) {
			ctx.save();
			ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
			ctx.font = `700 ${phone ? 15 : 24}px Atkinson, system-ui, sans-serif`;
			try { ctx.letterSpacing = phone ? '3px' : '6px'; } catch {}
			for (const f of famIds) {
				if (st.fam && st.fam !== f) continue;
				let X = 0, Y = 0, wsum = 0;
				for (const c of C) if (c.fam === f && c.a > 0.5) { const w = 1 + tier(c.n) * 4; X += sx(c) * w; Y += sy(c) * w; wsum += w; }
				if (!wsum) continue;
				ctx.fillStyle = famColor(f); ctx.globalAlpha = 0.2;
				ctx.fillText(famLabel(f).toUpperCase(), X / wsum, Y / wsum);
			}
			ctx.restore();
		}

		// lines
		ctx.lineCap = 'round';
		if (st.view === 'map') {
			for (const [a, b, al, co] of lines) {
				const A = Math.min(a.a, b.a) * al;
				if (A < 0.02) continue;
				ctx.strokeStyle = `rgba(201,185,154,${A})`; ctx.lineWidth = 0.8 + Math.log1p(co) * 0.45;
				ctx.beginPath(); ctx.moveTo(sx(a), sy(a)); ctx.lineTo(sx(b), sy(b)); ctx.stroke();
			}
		} else if (em.s) {
			for (const [n, co] of em.s.nb) {
				if (n.a < 0.05 || nAt(n) <= 0) continue;
				ctx.strokeStyle = `rgba(201,185,154,${0.5 * em.s.a})`; ctx.lineWidth = 0.8 + Math.log1p(co) * 0.45;
				ctx.beginPath(); ctx.moveTo(sx(em.s), sy(em.s)); ctx.lineTo(sx(n), sy(n)); ctx.stroke();
			}
		} else if (st.view === 'sky') {
			ctx.lineWidth = 0.7;
			for (const c of C) {
				if (c.a < 0.3 || nAt(c) <= 0) continue;
				for (const [n] of c.nb.slice(0, 2)) {
					if (nAt(n) <= 0 || c.fam !== n.fam) continue;
					const m = Math.min(em.dim(c), em.dim(n));
					ctx.strokeStyle = `rgba(201,185,154,${0.13 * m * Math.min(c.a, n.a)})`;
					ctx.beginPath(); ctx.moveTo(sx(c), sy(c)); ctx.lineTo(sx(n), sy(n)); ctx.stroke();
				}
			}
		}

		// stars
		for (const c of C) {
			if (c.a < 0.02 || c.s < 1) continue;
			const X = sx(c), Y = sy(c);
			if (X < -20 || X > W + 20 || Y < -20 || Y > H + 20) continue;
			const m = em.dim(c), r = rad(c) * (c === em.s || c === em.h ? 1.5 : 1);
			ctx.globalAlpha = c.a * m * (c.la > 0.5 ? 1 : 0.75);
			ctx.fillStyle = c.color;
			if (r > 3 || c === em.s || c === em.h) { ctx.shadowColor = c.color; ctx.shadowBlur = 12; }
			ctx.beginPath(); ctx.arc(X, Y, r, 0, 7); ctx.fill();
			ctx.shadowBlur = 0;
		}
		ctx.globalAlpha = 1;

		// labels
		ctx.textBaseline = 'top'; ctx.textAlign = 'left';
		for (const c of C) {
			const L = c.lab;
			if (!L || c.la < 0.03 || c.a < 0.03) continue;
			const lx = sx(c) + L.ox, ly = sy(c) + L.oy;
			const m = em.dim(c), t = tier(nAt(c)), lit = c === em.s || c === em.h;
			const alpha = c.a * c.la * m * (lit || st.view === 'map' ? 1 : 0.66 + 0.34 * t);
			ctx.font = fontStr(c, L.px);
			if (lit || L.px >= 26) { ctx.shadowColor = c.color; ctx.shadowBlur = lit ? 16 : 9; }
			// a soft dark halo keeps words readable where lines pass under them
			ctx.lineWidth = 4; ctx.strokeStyle = `rgba(11,11,13,${0.75 * alpha})`; ctx.lineJoin = 'round';
			ctx.strokeText(c.label, lx + 2, ly + 1);
			ctx.fillStyle = lit ? `rgba(255,255,255,${alpha})` : `rgba(${INK[0]},${INK[1]},${INK[2]},${alpha})`;
			ctx.fillText(c.label, lx + 2, ly + 1);
			ctx.shadowBlur = 0;
		}
	}

	function frame(now) {
		raf = 0;
		let busy = false;
		if (anim) {
			const t = clamp((now - anim.t0) / anim.dur, 0, 1), e = ease(t);
			for (const c of C) { c.x = c.fx + (c.tx - c.fx) * e; c.y = c.fy + (c.ty - c.fy) * e; }
			if (t < 1) busy = true; else anim = null;
		}
		if (zanim) {
			const t = clamp((now - zanim.t0) / zanim.dur, 0, 1), e = ease(t);
			Z.k = zanim.k0 + (zanim.k1 - zanim.k0) * e; Z.x = zanim.x0 + (zanim.x1 - zanim.x0) * e; Z.y = zanim.y0 + (zanim.y1 - zanim.y0) * e;
			if (t < 1) busy = true; else zanim = null;
		}
		const r = reduce ? 1 : 0.16;
		const axT = ['arrivals', 'zipf', 'rising'].includes(st.view) ? 1 : 0;
		if (Math.abs(axT - axisA) > 0.01) { axisA += (axT - axisA) * r; busy = true; } else axisA = axT;
		for (const c of C) {
			const ts = fontFor(c), ta = ts > 0 ? c.ta : 0;
			if (Math.abs(ts - c.s) > 0.05) { c.s += (ts - c.s) * r; busy = true; } else c.s = ts;
			if (Math.abs(ta - c.a) > 0.01) { c.a += (ta - c.a) * r; busy = true; } else c.a = ta;
		}
		place(emphasis());
		for (const c of C) {
			if (c.want) c.lab = c.want;
			const tl = c.want ? 1 : 0;
			if (Math.abs(tl - c.la) > 0.02) { c.la += (tl - c.la) * (reduce ? 1 : tl ? 0.2 : 0.4); busy = true; } else c.la = tl;
		}
		draw();
		if (busy) kick();
	}
	function kick() { if (!raf) raf = requestAnimationFrame(frame); }

	// ---------- sizing ----------
	function resize() {
		const r = stage.getBoundingClientRect();
		if (!r.width || !r.height) return;
		W = r.width; H = r.height; DPR = Math.min(window.devicePixelRatio || 1, 2.5);
		phone = W < 620;
		minF = phone ? 13 : 12; maxF = phone ? 30 : clamp(W / 26, 34, 50);
		capH = Math.max(34, cap.offsetHeight + 14);
		cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
		measureCache.clear();
		makeBg();
		go(st.view, true);
	}

	// ---------- zoom / pan / pointer ----------
	function zoomTo(k, cx, cy, smooth) {
		k = clamp(k, 0.7, 14);
		const x = cx - ((cx - Z.x) / Z.k) * k, y = cy - ((cy - Z.y) / Z.k) * k;
		if (smooth && !reduce) zanim = { t0: performance.now(), dur: 380, k0: Z.k, x0: Z.x, y0: Z.y, k1: k, x1: x, y1: y };
		else { Z.k = k; Z.x = x; Z.y = y; }
		kick();
	}
	function resetZoom() { zanim = { t0: performance.now(), dur: reduce ? 1 : 450, k0: Z.k, x0: Z.x, y0: Z.y, k1: 1, x1: 0, y1: 0 }; kick(); }
	$('#zin').onclick = () => zoomTo(Z.k * 1.6, W / 2, H / 2, true);
	$('#zout').onclick = () => zoomTo(Z.k / 1.6, W / 2, H / 2, true);
	$('#zreset').onclick = resetZoom;

	function pick(mx, my) {
		let best = null, bd = 1e9;
		for (const c of C) {
			if (c.a < 0.25 || c.s < 1) continue;
			if (st.fam && c.fam !== st.fam) continue;
			const L = c.lab;
			if (L && c.la > 0.4) { const lx = sx(c) + L.ox, ly = sy(c) + L.oy; if (mx >= lx && mx <= lx + L.w && my >= ly && my <= ly + L.h) return c; }
			const d = Math.hypot(sx(c) - mx, sy(c) - my);
			if (d < Math.max(phone ? 16 : 11, rad(c) + 6) && d < bd) { bd = d; best = c; }
		}
		return best;
	}
	const pts = new Map();
	let moved = false, pinch = null;
	const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
	cv.addEventListener('pointerdown', (e) => {
		cv.setPointerCapture(e.pointerId);
		pts.set(e.pointerId, local(e));
		moved = false;
		if (pts.size === 2) {
			const [a, b] = [...pts.values()];
			pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: Z.k };
		}
	});
	cv.addEventListener('pointermove', (e) => {
		const p = local(e);
		if (pts.has(e.pointerId)) {
			const q = pts.get(e.pointerId);
			if (pts.size === 1) {
				const dx = p[0] - q[0], dy = p[1] - q[1];
				if (moved || Math.hypot(dx, dy) > 4) {
					moved = true; zanim = null; Z.x += dx; Z.y += dy; pts.set(e.pointerId, p);
					cv.classList.add('drag'); tip(null); kick();
				}
			} else if (pts.size === 2 && pinch) {
				pts.set(e.pointerId, p);
				const [a, b] = [...pts.values()];
				const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
				moved = true;
				zoomTo((pinch.k * d) / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
			}
			return;
		}
		if (e.pointerType === 'mouse') {
			const c = pick(p[0], p[1]);
			const id = c ? c.id : null;
			if (id !== st.hover) { st.hover = id; kick(); }
			cv.classList.toggle('point', !!c);
			tip(c, p);
		}
	});
	const up = (e) => {
		const had = pts.has(e.pointerId);
		const p = local(e);
		pts.delete(e.pointerId);
		if (pts.size < 2) pinch = null;
		cv.classList.remove('drag');
		if (had && !moved && pts.size === 0) {
			const c = pick(p[0], p[1]);
			if (c) select(c.id, true); else if (st.sel) select(null);
		}
	};
	cv.addEventListener('pointerup', up);
	cv.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); pinch = null; });
	cv.addEventListener('pointerleave', () => { if (st.hover) { st.hover = null; kick(); } tip(null); });
	cv.addEventListener('wheel', (e) => {
		e.preventDefault();
		const [mx, my] = local(e);
		zoomTo(Z.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0018)), mx, my);
	}, { passive: false });
	cv.addEventListener('dblclick', (e) => { const [mx, my] = local(e); zoomTo(Z.k * 1.8, mx, my, true); });

	const tipEl = $('#tip');
	function tip(c, p) {
		if (!c) { tipEl.hidden = true; return; }
		const n = nAt(c);
		tipEl.innerHTML = `${esc(c.label)}<small>${n.toLocaleString()} ${n === 1 ? 'use' : 'uses'} · since ${c.arrive}</small>`;
		tipEl.hidden = false;
		const w = tipEl.offsetWidth;
		tipEl.style.left = clamp(p[0] + 14, 4, W - w - 4) + 'px';
		tipEl.style.top = clamp(p[1] + 16, 4, H - 40) + 'px';
	}

	// ---------- panel ----------
	const panel = $('#panel');
	function markUp(text, c) {
		const forms = [...new Set([c.label, ...(c.forms || [])])].sort((a, b) => b.length - a.length)
			.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s\\-–]+'));
		const rx = new RegExp(`(?<![\\w])(${forms.join('|')})(?:e?s)?(?![\\w])`, 'gi');
		return esc(text).replace(rx, '<mark>$&</mark>');
	}
	const src = (pi) => {
		const p = P[pi];
		const tail = p.k === 'episode' ? ` · his write-up of a conversation with ${esc(p.g || 'a guest')}` : '';
		return `<a href="${esc(p.u)}" target="_blank" rel="noopener">${esc(p.t)}</a>, ${p.d.slice(0, 4)}${tail}`;
	};
	function renderPanel() {
		const c = selNode();
		if (!c) { panel.hidden = true; app.classList.remove('has-panel'); return; }
		const yw = D.meta.yearWords;
		const rates = YEARS.map((y) => ((c.years[y] || 0) / yw[y]) * 1e4);
		const rmax = Math.max(...rates) || 1;
		const lately = c.trend >= 4.5 ? 'new lately' : c.trend <= -4.5 ? 'quiet lately' : Math.abs(c.trend) < 0.6 ? 'steady' : `${Math.pow(2, Math.abs(c.trend)).toFixed(Math.abs(c.trend) < 2 ? 1 : 0)}× ${c.trend > 0 ? 'more' : 'less'} lately`;
		panel.style.setProperty('--c', c.color);
		panel.innerHTML = `
			<button class="x" aria-label="Close">&times;</button>
			<h2>${esc(c.label)}</h2>
			<div class="kind"><i></i>${esc(famLabel(c.fam))} · ${KIND[c.kind] || c.kind}${c.guest ? ` · from ${esc(c.guest)}` : ''}</div>
			<div class="stats">
				<div><b>${c.n.toLocaleString()}</b><span>uses</span></div>
				<div><b>${c.pages}</b><span>pages</span></div>
				<div><b>#${c.rank}</b><span>of ${C.length}</span></div>
				<div><b>${c.arrive}</b><span>arrived</span></div>
			</div>
			<h3>Over the years</h3>
			<div class="spark" role="img" aria-label="Uses per ten thousand words, by year">${rates.map((r, i) => `<div class="${r ? '' : 'zero'}" style="height:${(r / rmax) * 100}%" title="${YEARS[i]}: ${c.years[YEARS[i]] || 0} uses, ${r.toFixed(1)} per 10,000 words"></div>`).join('')}</div>
			<div class="sparkx">${YEARS.map((y) => `<span>'${String(y).slice(2)}</span>`).join('')}</div>
			<p class="note">Uses per 10,000 words he published that year · ${lately}</p>
			${c.quotes.length ? `<h3>In his words</h3>${c.quotes.map((q) => `<blockquote>${markUp(q.q, c)}<footer>${src(q.p)}</footer></blockquote>`).join('')}` : ''}
			${c.first && c.first.q && !c.quotes.some((q) => q.q === c.first.q) ? `<h3>First light, ${c.arrive}</h3><blockquote>${markUp(c.first.q, c)}<footer>${src(c.first.p)}</footer></blockquote>` : ''}
			${c.nb.length ? `<h3>Sits beside</h3><div class="chips">${c.nb.map(([n, co]) => `<button data-go="${esc(n.id)}" title="In the same paragraph ${co} times">${esc(n.label)}<small>×${co}</small></button>`).join('')}</div>` : ''}
			<h3>Most at home in</h3>
			<ul class="homes">${c.top.map(([pi, n]) => `<li><a href="${esc(P[pi].u)}" target="_blank" rel="noopener">${esc(P[pi].t)}</a><span>${n}× · ${P[pi].d.slice(0, 4)}</span></li>`).join('')}</ul>
			${st.view === 'map' ? '' : '<button class="cta" data-map="1">Put this at the centre of the mind map</button>'}`;
		panel.hidden = false;
		panel.scrollTop = 0;
		app.classList.add('has-panel');
	}
	panel.addEventListener('click', (e) => {
		const t = e.target.closest('button');
		if (!t) return;
		if (t.classList.contains('x')) select(null);
		else if (t.dataset.go) select(t.dataset.go, true);
		else if (t.dataset.map) { st.focus = st.sel; setView('map'); }
	});

	function select(id, fromUser) {
		st.sel = id;
		if (id && st.view === 'map') { st.focus = id; go('map'); setCaption(); }
		if (id && st.view === 'list') { /* stay in the table; the panel opens beside it */ }
		renderPanel();
		writeHash();
		requestAnimationFrame(() => { resize(); });
		kick();
	}

	// ---------- views ----------
	const cap = $('#caption');
	function setCaption() {
		const yr = st.yi < NY - 1 ? ` Showing what he had written by the end of <b>${YEARS[st.yi]}</b>.` : '';
		const z = D.meta.zipf;
		const r = D.meta.recent, rr = r[0] === r[r.length - 1] ? r[0] : `${r[0]}–${String(r[r.length - 1]).slice(2)}`;
		cap.innerHTML = ({
			sky: `<b>Sky.</b> The bigger the word, the more he says it. Concepts sit near the ones he uses them with.`,
			map: `<b>Mind map.</b> ${esc((byId.get(st.focus) || C[0]).label)} and what he most often puts beside it. Tap a word to move it to the centre.`,
			arrivals: `<b>Arrivals.</b> Left to right, the year each concept took hold in his writing. Higher means used more.`,
			zipf: `<b>Zipf.</b> Rank against frequency, both on log scales. The dashed line is the fitted slope, ${z.slope.toFixed(2).replace('-', '−')}.`,
			rising: `<b>Rising.</b> To the right, what he says more in ${rr} than before, for the same amount of writing. To the left, what he says less.`,
			list: '',
		})[st.view] + yr;
	}
	function setView(v, instant) {
		if (!VIEWS.includes(v)) v = 'sky';
		st.view = v;
		app.dataset.view = v;
		document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.view === v));
		const isList = v === 'list';
		$('#list').hidden = !isList; stage.style.visibility = isList ? 'hidden' : 'visible';
		if (isList) renderList();
		if (v === 'map' && st.sel) st.focus = st.sel;
		Z.k = 1; Z.x = 0; Z.y = 0; zanim = null;
		setCaption();
		if (!isList) go(v, instant);
		renderPanel();
		writeHash();
	}
	document.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setView(b.dataset.view); });

	// ---------- list ----------
	function renderList() {
		const rows = C.slice().sort((a, b) => {
			const k = st.sort;
			const va = k === 'label' ? a.label.toLowerCase() : k === 'fam' ? famLabel(a.fam) : a[k];
			const vb = k === 'label' ? b.label.toLowerCase() : k === 'fam' ? famLabel(b.fam) : b[k];
			return (va < vb ? -1 : va > vb ? 1 : 0) * st.dir || a.rank - b.rank;
		});
		$('#rows').innerHTML = rows.filter((c) => !st.fam || c.fam === st.fam).map((c) => {
			const t = c.trend >= 4.5 ? 'new' : c.trend <= -4.5 ? 'quiet' : Math.abs(c.trend) < 0.6 ? 'steady' : `${Math.pow(2, Math.abs(c.trend)).toFixed(1)}× ${c.trend > 0 ? 'more' : 'less'}`;
			return `<tr data-id="${esc(c.id)}"><td>${c.rank}</td><td class="l">${esc(c.label)}</td><td>${c.n.toLocaleString()}</td><td>${c.pages}</td><td>${c.arrive}</td><td>${t}</td><td class="l"><i style="--c:${c.color}"></i>${esc(famLabel(c.fam))}</td></tr>`;
		}).join('');
	}
	$('#list').addEventListener('click', (e) => {
		const th = e.target.closest('th button');
		if (th) {
			const k = th.dataset.sort;
			st.dir = st.sort === k ? -st.dir : ['label', 'fam', 'rank', 'arrive'].includes(k) ? 1 : -1;
			st.sort = k; renderList(); return;
		}
		const tr = e.target.closest('tr[data-id]');
		if (tr) select(tr.dataset.id, true);
	});

	// ---------- legend ----------
	const legend = $('#legend');
	legend.innerHTML = famIds.map((f) => `<button data-fam="${esc(f)}" aria-pressed="false" style="--c:${famColor(f)}"><i></i>${esc(famLabel(f))}</button>`).join('');
	legend.addEventListener('click', (e) => {
		const b = e.target.closest('button'); if (!b) return;
		st.fam = st.fam === b.dataset.fam ? null : b.dataset.fam;
		legend.classList.toggle('some', !!st.fam);
		legend.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x.dataset.fam === st.fam));
		if (st.view === 'list') renderList();
		writeHash(); kick();
	});

	// ---------- years ----------
	const yr = $('#year'), yout = $('#yearOut'), playBtn = $('#play');
	yr.max = NY - 1; yr.value = NY - 1;
	function setYear(i) {
		st.yi = clamp(i, 0, NY - 1); yr.value = st.yi; yout.textContent = YEARS[st.yi];
		setCaption(); writeHash(); kick();
	}
	yr.addEventListener('input', () => { stopPlay(); setYear(+yr.value); });
	function stopPlay() { if (playing) { clearInterval(playing); playing = null; playBtn.innerHTML = '&#9654;'; playBtn.setAttribute('aria-label', 'Play the years'); } }
	playBtn.onclick = () => {
		if (playing) return stopPlay();
		if (st.yi >= NY - 1) setYear(0);
		playBtn.innerHTML = '&#10073;&#10073;'; playBtn.setAttribute('aria-label', 'Pause');
		playing = setInterval(() => { if (st.yi >= NY - 1) stopPlay(); else setYear(st.yi + 1); }, 1150);
	};

	// ---------- search ----------
	const q = $('#q'), sugg = $('#sugg');
	let si = 0, found = [];
	function suggest() {
		const s = q.value.trim().toLowerCase();
		if (!s) { sugg.hidden = true; return; }
		found = C.filter((c) => c.label.toLowerCase().includes(s) || (c.forms || []).some((f) => f.toLowerCase().includes(s)))
			.sort((a, b) => (b.label.toLowerCase().startsWith(s) - a.label.toLowerCase().startsWith(s)) || b.n - a.n).slice(0, 12);
		si = 0;
		sugg.innerHTML = found.map((c, i) => `<li role="option" data-id="${esc(c.id)}" aria-selected="${i === 0}">${esc(c.label)}<span>${c.n.toLocaleString()}</span></li>`).join('') || '<li>Nothing by that name on the map</li>';
		sugg.hidden = false;
	}
	q.addEventListener('input', suggest);
	q.addEventListener('keydown', (e) => {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault(); if (!found.length) return;
			si = (si + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length;
			[...sugg.children].forEach((li, i) => li.setAttribute('aria-selected', i === si));
		} else if (e.key === 'Enter' && found[si]) { choose(found[si].id); }
		else if (e.key === 'Escape') { sugg.hidden = true; q.blur(); }
	});
	sugg.addEventListener('pointerdown', (e) => { const li = e.target.closest('li[data-id]'); if (li) { e.preventDefault(); choose(li.dataset.id); } });
	q.addEventListener('blur', () => setTimeout(() => (sugg.hidden = true), 150));
	function choose(id) {
		sugg.hidden = true; q.value = ''; q.blur();
		const c = byId.get(id);
		if (c.cum[st.yi] <= 0) setYear(NY - 1);
		if (st.fam && c.fam !== st.fam) legend.querySelector(`[data-fam="${st.fam}"]`).click();
		select(id, true);
	}
	addEventListener('keydown', (e) => {
		if (e.key === '/' && document.activeElement !== q) { e.preventDefault(); q.focus(); }
		if (e.key === 'Escape' && st.sel && document.activeElement !== q) select(null);
	});

	// ---------- about ----------
	const about = $('#about');
	$('#aboutCounts').textContent = `${C.length} concepts counted across ${D.meta.pages} pages and ${Math.round(D.meta.words / 1000).toLocaleString()},000 words, ${YEARS[0]} to ${YEARS[NY - 1]}`;
	$('#aboutBuilt').textContent = new Date(D.meta.built + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
	$('#aboutBtn').onclick = () => about.showModal();
	about.addEventListener('click', (e) => { if (e.target === about) about.close(); });

	// ---------- hash ----------
	let hashLock = false;
	function writeHash() {
		if (hashLock) return;
		const p = new URLSearchParams();
		if (st.view !== 'sky') p.set('v', st.view);
		if (st.sel) p.set('c', st.sel);
		if (st.view === 'map' && st.focus && st.focus !== st.sel) p.set('m', st.focus);
		if (st.yi < NY - 1) p.set('y', YEARS[st.yi]);
		if (st.fam) p.set('f', st.fam);
		const h = p.toString();
		history.replaceState(null, '', h ? '#' + h : location.pathname + location.search);
	}
	function readHash() {
		const p = new URLSearchParams(location.hash.slice(1));
		hashLock = true;
		if (p.get('y')) { const i = YEARS.indexOf(+p.get('y')); if (i >= 0) st.yi = i; }
		if (p.get('f') && D.families[p.get('f')]) { st.fam = p.get('f'); legend.classList.add('some'); legend.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x.dataset.fam === st.fam)); }
		if (p.get('c') && byId.has(p.get('c'))) st.sel = p.get('c');
		if (p.get('m') && byId.has(p.get('m'))) st.focus = p.get('m'); else if (st.sel) st.focus = st.sel;
		yr.value = st.yi; yout.textContent = YEARS[st.yi];
		const v = p.get('v') || 'sky';
		hashLock = false;
		return v;
	}

	addEventListener('hashchange', () => {
		// someone followed a link to another concept or view while the page was open
		st.sel = null; st.fam = null; st.yi = NY - 1;
		legend.classList.remove('some');
		legend.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', 'false'));
		setView(readHash());
	});

	// ---------- go ----------
	const v0 = readHash();
	new ResizeObserver(() => resize()).observe(stage);
	resize();
	// arrive from scattered dust on first load
	if (!reduce) for (const c of C) { c.x = W / 2 + (c.x0 - 0.5) * W * 2.2; c.y = H / 2 + (c.y0 - 0.5) * H * 2.2; c.a = 0; }
	setView(v0, false);
	frame(performance.now());      // draw once now, so there is a picture even before the first animation frame
	window.__obs = { st, C, select, setView, setYear, Z };
}
