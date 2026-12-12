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
}

export async function poemServerLive(): Promise<PoemServerLive | null> {
	try {
		const { receipts } = await get(`${POEMS}/receipts?format=json`, 'json');
		const out: PoemServerLive = {
			asked: receipts.length,
			delivered: receipts.filter((r: any) => r.delivered).length,
			answered: receipts.filter((r: any) => r.answers?.length).length,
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
	latest?: { gaberil: string; english: string; by: string; at: string };
}

export async function gaberilLive(): Promise<GaberilLive | null> {
	try {
		const h = await get(`${GABERIL}/health`, 'json');
		const out: GaberilLive = { words: h.words, said: h.sentences, entries: h.entries };
		try {
			const log: string = await get(`${GABERIL}/log.jsonl`, 'text');
			const entries = log.split('\n').filter(Boolean).map((l) => JSON.parse(l));
			// An entry marked hidden stays in the record but is not shown here.
			const hidden: string[] = entries.filter((e) => e.type === 'hide').map((e) => String(e.target));
			const isHidden = (hash: string) => hidden.some((t) => hash.startsWith(t) || t.startsWith(hash));
			const last = entries.filter((e) => e.type === 'text' && !isHidden(String(e.hash))).pop();
			if (last) {
				const lines = (s: string) => String(s).split(/\s+\/\s+/).join('\n');
				out.latest = { gaberil: lines(last.gaberil), english: lines(last.english), by: last.by, at: last.at };
			}
		} catch {
			/* the counts still stand */
		}
		return out;
	} catch {
		return null;
	}
}
