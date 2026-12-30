import test from 'node:test'
import assert from 'node:assert/strict'
import { loadReview } from '../app/utils/yearSources.js'
import { fromServer, fromListen, createReview } from '../app/utils/yearReview.js'

const year = 2024
const at = (month, day, hour = 0) => new Date(year, month - 1, day, hour).getTime() / 1000
const listen = (time, title = 'A', artist = 'Artist') => ({
	listened_at: time,
	track_metadata: { track_name: title, artist_name: artist, release_name: 'Album',
		additional_info: { duration_ms: 104500, media_player: 'Vici', tags: ['Jazz'] } },
})
const settings = () => ({ year, signal: new AbortController().signal, delay: async () => {}, progress: () => {} })
const page = song => ({ 'subsonic-response': { status: 'ok', searchResult3: { song } } })

test('ListenBrainz walks exclusive cursors, counts repeats and respects local New Year', async () => {
	const urls = [], progress = []
	const pages = [
		[listen(at(13, 1)), listen(at(13, 1) - 1, 'Z'), listen(at(2, 29))],
		[listen(at(2, 28), ' a ', 'ARTIST'), listen(at(1, 1)), listen(at(1, 1) - 1)],
	]
	const result = await loadReview({ ...settings(), user: 'user & 1', progress: n => progress.push(n),
		read: async url => {
			urls.push(new URL(url))
			return { payload: { listens: pages.shift() } }
		},
	})
	assert.equal(urls[0].pathname, '/1/user/user%20%26%201/listens')
	assert.equal(urls[0].searchParams.has('min_ts'), false)
	assert.deepEqual(urls.map(url => +url.searchParams.get('max_ts')), [at(13, 1), at(2, 29)])
	assert.deepEqual(progress, [2, 4])
	assert.equal(result.total, 4)
	assert.equal(result.tracks, 2)
	assert.equal(result.rankings.tracks[0].count, 3)
	assert.equal(result.repeats, 2)
	assert.equal(result.singles, 1)
	assert.equal(result.constant.count, 3)
	assert.equal(result.artists, 1)
	assert.equal(result.albums, 1)
	assert.equal(result.bestStreak, 2)
	assert.equal(result.months[1].artist.count, 2)
	assert.equal(result.first.at, at(1, 1) * 1000)
	assert.equal(result.last.name, 'Z')
	assert.equal(result.hours[23], 1)
	assert.equal(result.duration, 418)
	assert.equal(result.rankings.genres[0].count, 4)
	assert.equal(result.rankings.clients[0].name, 'Vici')
})

test('Navidrome deduplicates paginated tracks and never treats lifetime counts as annual listens', async () => {
	const song = { id: 'a', title: 'A', artist: 'Band', album: 'EP', duration: 222, year: 1997,
		playCount: 950, played: new Date(at(6, 8, 12) * 1000).toISOString(), starred: '2021', genres: [{ name: 'Pop' }] }
	const queries = []
	const pages = [
		page([song, { ...song, id: 'old', played: at(1, 1) - 1 }]),
		page([song, { id: 'missing', playCount: 99 }, { id: 'b', title: 'B', artist: 'Band', playDate: at(6, 8, 11) }]),
		page(undefined),
	]
	const result = await loadReview({ ...settings(), serverUrl: query => queries.push(query), read: async () => pages.shift() })
	assert.deepEqual(queries.map(q => q.songOffset), [0, 2, 5])
	assert.equal(result.total, 2)
	assert.equal(result.timed, 1)
	assert.equal(result.duration, 222)
	assert.equal(result.undated, 1)
	assert.equal(result.active, 1)
	assert.equal(result.weekdays[5], 2)
	assert.equal(result.record, 2)
	assert.equal(result.rankings.artists[0].count, 2)
	assert.equal(result.rankings.tracks, undefined)
	assert.equal(result.rankings.lifetime[0].count, 950)
	assert.equal(result.rankings.decades[0].name, '1990')
	assert.equal(result.favorites, 1)
	assert.equal(result.longest.name, 'A')
})

test('calendar streaks survive DST and missing metadata does not inflate coverage', () => {
	const review = createReview(year, false)
	for (const day of [11, 10, 9]) review.add(fromListen({ listened_at: at(3, day) }))
	const result = review.finish()
	assert.equal(result.bestStreak, 3)
	assert.equal(result.total, 3)
	assert.equal(result.timed, 0)
	assert.equal(result.repeats, 0)
	assert.deepEqual(result.rankings, {})
	assert.equal(fromServer({ played: at(2, 2) * 1000 }).at, at(2, 2) * 1000)
})

test('empty history, API failures and repeated pages are distinct', async () => {
	const opts = { ...settings(), user: 'test' }
	const empty = await loadReview({ ...opts, read: async () => ({ payload: { listens: [] } }) })
	assert.equal(empty.total, 0)
	await assert.rejects(loadReview({ ...opts, read: async () => ({ error: 'failed' }) }), /unavailable/)
	await assert.rejects(loadReview({ ...opts, read: async () => ({ payload: { listens: [listen(at(1, 2))] } }) }), /noProgress/)
	await assert.rejects(loadReview({ ...opts, serverUrl: () => '', read: async () => page([{ id: 'same' }]) }), /noProgress/)
})

test('cancelled request never publishes partial history or requests another page', async () => {
	const controller = new AbortController()
	await assert.rejects(loadReview({ ...settings(), signal: controller.signal, user: 'test',
		progress: assert.fail, read: async () => {
			controller.abort()
			return { payload: { listens: [listen(at(4, 2))] } }
		},
	}), /cancelled/)
})

test('daily repeats span page breaks but reset at local midnight', async () => {
	const pages = [
		[listen(at(1, 2, 1))],
		[listen(at(1, 2)), listen(at(1, 1, 15)), listen(at(1, 1), 'B')],
	]
	const result = await loadReview({ ...settings(), user: 'test',
		read: async () => ({ payload: { listens: pages.shift() } }),
	})
	assert.equal(result.mostInOneDay.count, 2)
	assert.equal(result.mostInOneDay.name, 'A')
	assert.equal(result.singles, 1)
	assert.equal(result.repeats, 2)
})

test('HTTP errors distinguish an unknown user, rate limiting, and server failures', async t => {
	const opts = { ...settings(), user: 'tester' }
	const responses = [
		{ status: 404 },
		{ status: 429, headers: { get: () => '120' } },
		{ status: 500 },
	]
	t.mock.method(globalThis, 'fetch', async () => responses.shift())
	await assert.rejects(loadReview(opts), /unknownUser/)
	await assert.rejects(loadReview(opts), /rateLimit/)
	await assert.rejects(loadReview(opts), /unavailable/)
})
