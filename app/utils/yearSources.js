import { createReview, fromListen, fromServer } from './yearReview.js'

const check = signal => {
	if (signal.aborted) throw new Error('cancelled')
}

const wait = (ms, signal) => new Promise((resolve, reject) => {
	check(signal)
	const abort = () => {
		clearTimeout(timer)
		reject(new Error('cancelled'))
	}
	const timer = setTimeout(() => {
		signal.removeEventListener('abort', abort)
		resolve()
	}, ms)
	signal.addEventListener('abort', abort)
})

const request = async (url, signal, listenBrainz, native) => {
	for (let attempt = 0; ; attempt++) {
		check(signal)
		const controller = new AbortController()
		const abort = () => controller.abort()
		signal.addEventListener('abort', abort)
		const timer = setTimeout(abort, 30000)
		try {
			const headers = listenBrainz && typeof document === 'undefined'
				? { 'User-Agent': 'Vici (https://github.com/Aut0iq/Vici)' } : {}
			const response = await fetch(url, { headers, ...native, signal: controller.signal })
			if (native) {
				if ([401, 403].includes(response.status)) throw new Error('loginFailed')
				if ([404, 405].includes(response.status)) throw new Error('historyUnsupported')
				if (response.ok) {
					const body = await response.json().catch(() => { throw new Error('historyUnsupported') })
					return { body, total: response.headers.get('X-Total-Count') }
				}
			} else if (response.ok) return await response.json()
			if (listenBrainz && response.status === 404) throw new Error('unknownUser')
			if (response.status !== 429) throw new Error('unavailable')
			if (native?.method === 'POST' || attempt >= 2) throw new Error('rateLimit')
			const retry = Number(response.headers.get('Retry-After')) || 3
			if (retry > 60) throw new Error('rateLimit')
			await wait(Math.max(1, retry) * 1000, signal)
		} finally {
			clearTimeout(timer)
			signal.removeEventListener('abort', abort)
		}
	}
}

export const loadReview = async ({ year, user, serverUrl, signal, progress, read = request, delay = wait }) => {
	const review = createReview(year, Boolean(serverUrl))
	if (serverUrl) {
		const seen = new Set()
		let offset = 0
		for (;;) {
			check(signal)
			const page = await read(serverUrl({ query: '', songCount: 500, albumCount: 0, artistCount: 0, songOffset: offset }), signal, false)
			check(signal)
			const result = page?.['subsonic-response']
			if (!result?.searchResult3 || result.error || result.status === 'failed') throw new Error('unavailable')
			const songs = result.searchResult3.song || []
			if (!Array.isArray(songs)) throw new Error('unavailable')
			if (!songs.length) break
			const before = seen.size
			for (const song of songs) {
				if (!song.id || seen.has(song.id)) continue
				seen.add(song.id)
				review.add(fromServer(song))
			}
			if (seen.size === before) throw new Error('noProgress')
			progress(seen.size)
			offset += songs.length
		}
	} else {
		const start = new Date(year, 0, 1).getTime() / 1000
		let cursor = Math.min(new Date(year + 1, 0, 1).getTime() / 1000, Math.floor(Date.now() / 1000) + 1)
		let count = 0
		const base = 'https://api.listenbrainz.org/1/user/' + encodeURIComponent(user.trim()) + '/listens?count=1000&max_ts='
		while (cursor > start) {
			check(signal)
			const page = await read(base + cursor, signal, true)
			check(signal)
			const items = page?.payload?.listens
			if (!Array.isArray(items)) throw new Error('unavailable')
			if (!items.length) break
			let oldest = cursor
			for (const item of items) {
				const time = Number(item.listened_at)
				if (!Number.isFinite(time) || time <= 0 || time >= cursor) continue
				oldest = Math.min(oldest, time)
				if (time < start) continue
				review.add(fromListen(item))
				count++
			}
			if (oldest >= cursor) throw new Error('noProgress')
			progress(count)
			cursor = oldest
			if (cursor > start) await delay(1000, signal)
		}
	}
	return review.finish()
}

// Navidrome's native API uses a separate login. A Subsonic token cannot be exchanged for this session.
export const loadNavidromeReview = async ({ config, password, year, signal, progress = () => {}, read = request }) => {
	const { username, url } = config
	if (!username || !password) throw new Error('loginFailed')
	check(signal)
	const base = url.replace(/\/+$/, '')
	const options = { redirect: 'error', credentials: 'omit', cache: 'no-store' }
	const { body: login } = await read(base + '/auth/login', signal, false, {
		...options, method: 'POST', headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ username, password }),
	})
	check(signal)
	if (!login?.token || login.username?.toLowerCase() !== username.toLowerCase()) throw new Error('loginFailed')
	const get = path => read(base + '/api/' + path, signal, false, {
		...options, headers: { 'X-ND-Authorization': 'Bearer ' + login.token },
	})
	const start = new Date(year, 0, 1).getTime() / 1000
	const end = Math.min(new Date(year + 1, 0, 1).getTime() / 1000 - 1, Math.floor(Date.now() / 1000))
	const events = new Map()
	const tracks = new Map()
	let expected = null
	// Both bounds are inclusive. Same-second submissions have distinct scrobble IDs.
	while (true) {
		check(signal)
		const offset = events.size
		const { body, total } = await get('scrobble?from=' + start + '&to=' + end +
			'&_sort=submission_time&_order=DESC&_start=' + offset + '&_end=' + (offset + 1000))
		check(signal)
		if (!Array.isArray(body)) throw new Error('historyUnsupported')
		if (total != null && total !== '') {
			const count = Number(total)
			if (!Number.isSafeInteger(count) || count < 0 || (expected !== null && expected !== count)) throw new Error('historyChanged')
			expected = count
		}
		if (!body.length) break
		for (const { id, mediaFileId, submissionTime } of body) {
			if (id == null || !mediaFileId || !Number.isInteger(submissionTime) || submissionTime < start || submissionTime > end)
				throw new Error('historyUnsupported')
			events.set(String(id), { at: submissionTime * 1000, id: mediaFileId })
			tracks.set(mediaFileId, null)
		}
		if (events.size - offset !== body.length) throw new Error('historyChanged')
		progress(events.size)
		if (events.size === expected) break
	}
	if (expected !== null && events.size !== expected) throw new Error('historyChanged')

	// Fetch each distinct track once, without scanning unrelated albums or songs.
	const ids = Array.from(tracks.keys())
	for (let i = 0; i < ids.length; i += 80) {
		check(signal)
		const batch = ids.slice(i, i + 80)
		const { body } = await get('song?_start=0&_end=' + batch.length + batch.map(id => '&id=' + encodeURIComponent(id)).join(''))
		check(signal)
		if (!Array.isArray(body)) throw new Error('historyUnsupported')
		for (const song of body) {
			if (!batch.includes(song.id)) throw new Error('historyUnsupported')
			tracks.set(song.id, fromServer({ ...song, playCount: 0 }))
		}
		progress(events.size, Math.min(i + batch.length, ids.length), ids.length)
	}
	const review = createReview(year, false)
	let missing = 0
	for (const event of Array.from(events.values()).sort((a, b) => b.at - a.at)) {
		const track = tracks.get(event.id)
		if (!track) missing++
		review.add({ ...(track || fromServer({})), ...event })
	}
	return { ...review.finish(), source: 'navidrome', missing }
}
