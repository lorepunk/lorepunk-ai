// The films on /sabi/why-not-just-type/, sent in byte ranges.
//
// Why this exists: Cloudflare's static-asset layer answers a Range request with
// the whole file and a plain 200 (their docs: Workers > Static Assets > Billing
// and limitations > Range requests), and Safari on an iPhone will not play a
// video from a server that does that. So the page's players and links point
// here, and this hands out the stretch of the file that was asked for, with a
// 206, the way Cloudflare's own docs say to do it.
//
// The files themselves are ordinary static assets in
// public/sabi/why-not-just-type/files/. Their sizes are read when the site is
// built (astro.config.mjs) and arrive here as __SABI_FILM_BYTES__, because the
// asset layer does not tell a Worker how long a file is. Swap a film for a new
// copy of the same name and the next build picks its size up; nothing here
// needs editing.
import type { APIRoute } from 'astro';

export const prerender = false;

declare const __SABI_FILM_BYTES__: Record<string, number>;
const FILM_BYTES: Record<string, number> = __SABI_FILM_BYTES__;

const STORE = '/sabi/why-not-just-type/files/';
const STEP = 1024 * 1024; // read the stored file a mebibyte at a time

type Span = { start: number; end: number };

// Cloudflare's runtime (workerd) adds readAtLeast to the standard byte-stream reader:
// "bring back this many bytes in one read".
type SteppedReader = ReadableStreamBYOBReader & {
	readAtLeast?: (least: number, into: Uint8Array) => Promise<{ value?: Uint8Array; done: boolean }>;
};

// One range of the form bytes=a-b, bytes=a- or bytes=-n. Anything else (several
// ranges, another unit, nonsense) is ignored and the whole film is sent, which
// RFC 9110 allows.
function wanted(header: string | null, size: number): Span | 'whole' | 'none' {
	if (!header) return 'whole';
	const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
	if (!m || (m[1] === '' && m[2] === '')) return 'whole';
	if (m[1] === '') {
		const last = Number(m[2]);
		if (last === 0) return 'none';
		return { start: Math.max(size - last, 0), end: size - 1 };
	}
	const start = Number(m[1]);
	if (start >= size) return 'none';
	if (m[2] === '') return { start, end: size - 1 };
	const end = Number(m[2]);
	if (end < start) return 'whole';
	return { start, end: Math.min(end, size - 1) };
}

// Copies bytes start..start+length-1 of the stored file into the response and
// nothing else. It reads in large steps where the runtime allows (workerd's
// readAtLeast), so a jump to the middle of a film costs a handful of reads and
// very little memory; otherwise it takes the stream as it comes.
async function copySpan(body: ReadableStream<Uint8Array>, out: WritableStream<Uint8Array>, start: number, length: number) {
	const writer = out.getWriter();
	let stop: (reason?: unknown) => Promise<void> = async () => {};
	try {
		let next: (most: number) => Promise<Uint8Array | null>;
		let byob: SteppedReader | null = null;
		try {
			byob = body.getReader({ mode: 'byob' });
		} catch {
			byob = null;
		}
		if (byob && typeof byob.readAtLeast === 'function') {
			const reader = byob;
			const readAtLeast = byob.readAtLeast.bind(byob);
			stop = (reason) => reader.cancel(reason);
			next = async (most) => {
				const { value } = await readAtLeast(most, new Uint8Array(new ArrayBuffer(most)));
				return value && value.byteLength > 0 ? value : null;
			};
		} else {
			byob?.releaseLock();
			const reader = body.getReader();
			stop = (reason) => reader.cancel(reason);
			next = async () => {
				const { value, done } = await reader.read();
				return done || !value ? null : value;
			};
		}

		const end = start + length; // one past the last byte wanted
		let at = 0; // how far into the stored file we have read
		while (at < end) {
			const chunk = await next(Math.min((at < start ? start : end) - at, STEP));
			if (!chunk) break;
			const from = Math.max(start - at, 0);
			const to = Math.min(end - at, chunk.byteLength);
			if (to > from) await writer.write(from === 0 && to === chunk.byteLength ? chunk : chunk.subarray(from, to));
			at += chunk.byteLength;
		}
		if (at < end) throw new Error(`the stored film ended at byte ${at}, before byte ${end}`);
		await writer.close();
	} catch (err) {
		// The viewer went away, or the file was shorter than the build said.
		await writer.abort(err).catch(() => {});
	} finally {
		await stop().catch(() => {});
	}
}

function headersFor(stored: Response, extra: Record<string, string>) {
	const headers = new Headers({
		'Content-Type': 'video/mp4',
		'Accept-Ranges': 'bytes',
		'Cache-Control': stored.headers.get('cache-control') ?? 'public, max-age=0, must-revalidate',
		// The page is by link only; this keeps the film files out of search as well.
		'X-Robots-Tag': 'noindex, nofollow',
		...extra,
	});
	const etag = stored.headers.get('etag');
	if (etag) headers.set('ETag', etag);
	return headers;
}

const serve: APIRoute = async ({ params, request, locals }) => {
	const name = `${params.film}.mp4`;
	const size = Object.hasOwn(FILM_BYTES, name) ? FILM_BYTES[name] : undefined;
	if (!size) return new Response(null, { status: 404 });

	const stored = new URL(STORE + name, request.url);
	const range = request.headers.get('range');
	const head = request.method === 'HEAD';

	// `astro dev` has no asset layer: its own server already answers ranges, so pass the request on.
	if (import.meta.env.DEV) {
		return fetch(stored, { method: request.method, headers: range ? { Range: range } : {} });
	}

	const found = await locals.runtime.env.ASSETS.fetch(new Request(stored, { method: head ? 'HEAD' : 'GET' }));
	if (!found.ok) {
		await found.body?.cancel();
		return new Response(null, { status: found.status === 404 ? 404 : 502 });
	}
	const etag = found.headers.get('etag');

	if (etag && request.headers.get('if-none-match') === etag) {
		await found.body?.cancel();
		return new Response(null, { status: 304, headers: headersFor(found, {}) });
	}

	// If-Range: a range only counts if the copy the viewer already holds is this one.
	const ifRange = request.headers.get('if-range');
	const want = ifRange && ifRange !== etag ? 'whole' : wanted(range, size);

	if (want === 'none') {
		await found.body?.cancel();
		return new Response(null, { status: 416, headers: headersFor(found, { 'Content-Range': `bytes */${size}` }) });
	}

	const span = want === 'whole' ? { start: 0, end: size - 1 } : want;
	const length = span.end - span.start + 1;
	const status = want === 'whole' ? 200 : 206;
	const headers = headersFor(found, want === 'whole' ? {} : { 'Content-Range': `bytes ${span.start}-${span.end}/${size}` });

	if (head || !found.body) {
		headers.set('Content-Length', String(length));
		return new Response(null, { status, headers });
	}

	// FixedLengthStream is what lets a streamed answer carry a Content-Length.
	const { readable, writable } = new FixedLengthStream(length);
	const copying = length === size ? found.body.pipeTo(writable).catch(() => {}) : copySpan(found.body, writable, span.start, length);
	locals.runtime.ctx.waitUntil(copying);
	return new Response(readable, { status, headers });
};

export const GET = serve;
export const HEAD = serve;
