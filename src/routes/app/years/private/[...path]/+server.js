// Instructor-only static bundles (e.g. a draft deck and its review page) kept
// in R2 under instructor-private/<random hex>/<bundle>/... The random folder is
// never written in this public repo: it's found by listing the prefix, the same
// rule as $lib/server/archive-members.js. Text files (html/js/css) are served
// from this URL so a bundle's relative paths keep working; media redirects to a
// short-lived signed URL so big files never pass through the function.
//
// A bundle may keep one JSON state file, `<bundle>/_state.json`, read with GET
// and written with PUT on `/app/years/private/<bundle>/_state`, so answers on a
// review page follow the instructor between devices.
import { error, json } from '@sveltejs/kit';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '$env/dynamic/private';
import { getR2Client, listR2Prefix, getR2Text, uploadToR2 } from '$lib/server/r2.js';

const ROOT = 'instructor-private/';
const TEXT = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', md: 'text/markdown' };
const NO_STORE = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' };

let base; // instructor-private/<hex>/, found once per instance
async function findBase() {
	if (base) return base;
	const keys = await listR2Prefix(ROOT);
	const k = keys.find((o) => /^instructor-private\/[0-9a-f]{16,}\//.test(o.key));
	if (!k) return null;
	base = k.key.split('/').slice(0, 2).join('/') + '/';
	return base;
}

async function instructorOnly(locals) {
	const session = await locals.auth();
	if (!session) error(401, 'Not authenticated');
	if (session.user.role !== 'instructor') error(404, 'Not found');
}

function cleanPath(p) {
	const parts = String(p ?? '').split('/').filter(Boolean);
	if (!parts.length || parts.some((s) => s === '..' || s.startsWith('.'))) error(404, 'Not found');
	return parts;
}

export async function GET({ locals, params, url }) {
	await instructorOnly(locals);
	const parts = cleanPath(params.path);
	const root = await findBase();
	if (!root) error(404, 'Not found');

	// SvelteKit strips trailing slashes, so a bare bundle name goes to its
	// index.html, where relative paths resolve inside the bundle.
	if (parts.length === 1) {
		return new Response(null, { status: 307, headers: { ...NO_STORE, location: `${url.pathname}/index.html` } });
	}
	if (parts.at(-1) === '_state' && parts.length === 2) {
		const text = await getR2Text(`${root}${parts[0]}/_state.json`);
		return json(text ? JSON.parse(text) : {}, { headers: NO_STORE });
	}
	const key = root + parts.join('/');
	const ext = parts.at(-1).split('.').pop().toLowerCase();
	if (TEXT[ext]) {
		const text = await getR2Text(key);
		if (text == null) error(404, 'Not found');
		return new Response(text, {
			headers: { ...NO_STORE, 'content-type': `${TEXT[ext]}; charset=utf-8`, 'referrer-policy': 'no-referrer' }
		});
	}
	const signed = await getSignedUrl(getR2Client(), new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: key }), {
		expiresIn: 3600
	});
	return new Response(null, { status: 302, headers: { ...NO_STORE, location: signed } });
}

export async function PUT({ locals, params, request }) {
	await instructorOnly(locals);
	const parts = cleanPath(params.path);
	if (parts.length !== 2 || parts[1] !== '_state') error(405, 'Method not allowed');
	const root = await findBase();
	if (!root) error(404, 'Not found');
	const body = await request.text();
	if (body.length > 500_000) error(413, 'Too large');
	try {
		JSON.parse(body);
	} catch {
		error(400, 'Not JSON');
	}
	await uploadToR2(`${root}${parts[0]}/_state.json`, body, 'application/json');
	return json({ ok: true }, { headers: NO_STORE });
}
