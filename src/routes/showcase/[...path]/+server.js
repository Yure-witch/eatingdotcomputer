// The public student showcase: a slide deck of selected class work, kept in R2
// under showcase/ and served here with no sign-in. The files are built from the
// instructor's private deck, with nobody named beside a project (the rule in
// $lib/archive.js), and are never in this repo.
//
// Pages and code are served from this URL, so the deck's one same-origin demo
// can ask for the camera; pictures and videos redirect to R2's public address,
// so big files never pass through the function. The page sets
// <base href="/showcase/">, because SvelteKit drops the trailing slash.
import { error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { getR2Text } from '$lib/server/r2.js';

const ROOT = 'showcase/';
// the bucket's public address, the same one telegram-emoji-store.js uses
const PUBLIC = 'https://pub-62e59b4ebf1d45d2ad5f669369e907fe.r2.dev';
const TEXT = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
const MEDIA = new Set(['jpg', 'png', 'svg', 'mp4']);
// Short, so a new upload shows within a minute without a deploy.
const CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=600';

export async function GET({ params }) {
	const parts = (params.path || 'index.html').split('/').filter(Boolean);
	if (!parts.length || parts.some((s) => s.startsWith('.'))) error(404, 'Not found');
	const path = parts.join('/');
	const ext = path.split('.').pop().toLowerCase();

	if (MEDIA.has(ext)) {
		const location = `${(env.R2_PUBLIC_BASE_URL || PUBLIC).replace(/\/$/, '')}/${ROOT}${parts.map(encodeURIComponent).join('/')}`;
		return new Response(null, { status: 302, headers: { location, 'cache-control': 'public, max-age=3600' } });
	}
	if (!TEXT[ext]) error(404, 'Not found');
	const text = await getR2Text(ROOT + path);
	if (text == null) error(404, 'Not found');
	return new Response(text, {
		headers: { 'content-type': `${TEXT[ext]}; charset=utf-8`, 'cache-control': CACHE, 'x-content-type-options': 'nosniff' }
	});
}
