// What is alive right now, read from the works themselves when the front page loads.
// Everything here fails soft: if a site can't be reached in time, the block is left out.
// Nothing fetched here is ever reworded.

const POEMS = 'https://poems.lorepunk.ai';
const GABERIL = 'https://gaberil.lorepunk.ai';

async function get(url: string, as: 'json' | 'text', ms = 4000): Promise<any> {
	const res = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { accept: as === 'json' ? 'application/json' : 'text/plain' } });
	if (!res.ok) throw new Error(`${url}: ${res.status}`);
	return as === 'json' ? res.json() : res.text();
}

export const day = (iso: string) =>
	new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });

/** The opening of a poem: its first stanza, or its first six lines if the stanza runs longer. */
function opening(text: string): { lines: string; whole: boolean } {
	const firstStanza = text.split(/\n\s*\n/)[0];
	const lines = firstStanza.split('\n');
	const shown = lines.length > 6 ? lines.slice(0, 6).join('\n') : firstStanza;
	return { lines: shown, whole: shown.trim() === text.trim() };
}

/** Someone's words, whole when they're short; otherwise cut at the end of a sentence and marked as cut. */
function quote(words: string, max = 900): { words: string; cut: boolean } {
	const w = words.trim();
	if (w.length <= max) return { words: w, cut: false };
	const head = w.slice(0, max);
	const stop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.\n'), head.lastIndexOf('! '), head.lastIndexOf('? '));
	return { words: (stop > 200 ? head.slice(0, stop + 1) : head).trim(), cut: true };
}

export interface PoemServerLive {
	asked: number;
	delivered: number;
	answered: number;
	poem?: { title: string; url: string; at: string; by: string; opening: string; whole: boolean };
	answer?: { words: string; cut: boolean; from: string; at: string; relayed: boolean; receipt: string; title?: string };
	/** One per commission, for the header drawing: when it was asked, delivered, answered, or closed (ms). */
	spans: Span[];
}

export interface Span { asked: number; delivered?: number; answered?: number; closed?: number; title?: string }

async function readPoemServer(): Promise<PoemServerLive | null> {
	try {
		const { receipts } = await get(`${POEMS}/receipts?format=json`, 'json');
		const out: PoemServerLive = {
			asked: receipts.length,
			delivered: receipts.filter((r: any) => r.delivered).length,
			answered: receipts.filter((r: any) => r.answers?.length).length,
			spans: receipts.map((r: any) => ({
				asked: Date.parse(r.asked_at),
				delivered: r.delivered ? Date.parse(r.delivered.at) : undefined,
				answered: r.answers?.length ? Date.parse(r.answers[0].at) : undefined,
				closed: r.closed && !r.delivered ? Date.parse(r.closed.at) : undefined,
				title: r.delivered?.title,
			})),
		};

		const newest = receipts.filter((r: any) => r.delivered).sort((a: any, b: any) => b.delivered.at.localeCompare(a.delivered.at))[0];
		if (newest) {
			try {
				const p = await get(`${POEMS}/poems/${newest.delivered.poem}?format=json`, 'json', 3000);
				const o = opening(String(p.text));
				out.poem = { title: p.title, url: newest.delivered.poem_url, at: newest.delivered.at, by: newest.from, opening: o.lines, whole: o.whole };
			} catch {
				/* the tally and the answer still stand */
			}
		}

		let best: any = null;
		for (const r of receipts) for (const a of r.answers ?? []) if (!best || a.at > best.a.at) best = { r, a };
		if (best) {
			const q = quote(String(best.a.words));
			out.answer = {
				...q,
				from: best.r.from,
				at: best.a.at,
				relayed: Boolean(best.a.relayed_by),
				receipt: best.r.receipt_url ?? `${POEMS}/commissions/${best.r.id}/receipt`,
				title: best.r.delivered?.title,
			};
		}
		return out;
	} catch {
		return null;
	}
}

export interface GaberilLive {
	words: number;
	said: number;
	entries: number;
	latest?: { gaberil: string; english: string; by: string; at: string; more: boolean };
}

async function readGaberil(): Promise<GaberilLive | null> {
	try {
		const h = await get(`${GABERIL}/health`, 'json');
		const out: GaberilLive = { words: h.words, said: h.sentences, entries: h.entries };
		try {
			const log: string = await get(`${GABERIL}/log.jsonl`, 'text');
			const rows = log.split('\n').filter(Boolean);
			// An entry marked hidden stays in the record but is not shown here.
			const hidden: string[] = rows.filter((l) => l.includes('"type":"hide"')).map((l) => String(JSON.parse(l).target));
			const isHidden = (hash: string) => hidden.some((t) => hash.startsWith(t) || t.startsWith(hash));
			// Walk back from the end, so only the last few lines of a long record are ever parsed.
			for (let i = rows.length - 1; i >= 0; i--) {
				if (!rows[i].includes('"type":"text"')) continue;
				const e = JSON.parse(rows[i]);
				if (e.type !== 'text' || isHidden(String(e.hash))) continue;
				const lines = (s: string) => String(s).split(/\s+\/\s+|\n/);
				const g = lines(e.gaberil);
				const en = lines(e.english);
				const MAX = 10;
				out.latest = { gaberil: g.slice(0, MAX).join('\n'), english: en.slice(0, MAX).join('\n'), by: e.by, at: e.at, more: g.length > MAX || en.length > MAX };
				break;
			}
		} catch {
			/* the counts still stand */
		}
		return out;
	} catch {
		return null;
	}
}

// Both records are read at most once every five minutes per running copy of the site,
// so a busy front page does not lean on the computer the works live on.
// A read that fails is tried once more; if it fails again, the last good copy is shown rather than nothing.
const FRESH = 5 * 60 * 1000;
let kept: { at: number; poems: PoemServerLive | null; gaberil: GaberilLive | null } | null = null;

const twice = async <T>(read: () => Promise<T | null>): Promise<T | null> => (await read()) ?? (await read());

export async function live(): Promise<{ poems: PoemServerLive | null; gaberil: GaberilLive | null }> {
	if (kept && kept.poems && kept.gaberil && Date.now() - kept.at < FRESH) return kept;
	const [poems, gaberil] = await Promise.all([twice(readPoemServer), twice(readGaberil)]);
	const now = { poems: poems ?? kept?.poems ?? null, gaberil: gaberil ?? kept?.gaberil ?? null };
	// Only a whole fresh read resets the clock, so a failed one is tried again by the next visitor.
	kept = { at: poems && gaberil ? Date.now() : 0, ...now };
	return now;
}
