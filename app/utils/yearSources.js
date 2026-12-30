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

const request = async (url, signal, listenBrainz) => {
	for (let attempt = 0; ; attempt++) {
		check(signal)
		const controller = new AbortController()
		const abort = () => controller.abort()
		signal.addEventListener('abort', abort)
		const timer = setTimeout(abort, 30000)
		try {
			const headers = listenBrainz && typeof document === 'undefined'
				? { 'User-Agent': 'Vici (https://github.com/Aut0iq/Vici)' } : {}
			const response = await fetch(url, { signal: controller.signal, headers })
			if (response.ok) return await response.json()
			if (listenBrainz && response.status === 404) throw new Error('unknownUser')
			if (response.status !== 429 || attempt >= 2) throw new Error('unavailable')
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
