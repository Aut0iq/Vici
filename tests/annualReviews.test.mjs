import test from 'node:test'
import assert from 'node:assert/strict'
import { loadNavidromeReview } from '../app/utils/yearSources.js'
import { collectClosedYears, readArchive, reviewScope, reviewYear, saveArchive } from '../app/utils/reviewArchive.js'

const config = { url: 'https://music.invalid/nd/', username: 'music' }
const opts = () => ({ config, password: 'pass', year: 2025, signal: new AbortController().signal })
const first = new Date(2025, 0, 1).getTime() / 1000
const last = new Date(2026, 0, 1).getTime() / 1000 - 1
const event = (id, mediaFileId, submissionTime) => ({ id, mediaFileId, submissionTime })
const auth = { body: { token: 'test-token', username: 'Music' } }

test('Navidrome native API uses a separate login, inclusive year bounds and per-event IDs', async () => {
	const requests = []
	const pages = [
		auth,
		{ total: '4', body: [event(1, 'a', last), event(2, 'a', last)] },
		{ total: '4', body: [event(3, 'b', last), event(4, 'a', first)] },
		{ body: [{ id: 'a', title: 'A', artist: 'Band', playCount: 950, duration: 123 }, { id: 'b', title: 'B', artist: 'Band' }] },
	]
	const result = await loadNavidromeReview({ ...opts(), read: async (url, signal, lb, init) => {
		requests.push(new URL(url))
		assert.equal(lb, false)
		assert.equal(url.includes('pass'), false)
		if (requests.length === 1) {
			assert.equal(init.method, 'POST')
			assert.deepEqual(JSON.parse(init.body), { username: 'music', password: 'pass' })
		} else assert.equal(init.headers['X-ND-Authorization'], 'Bearer test-token')
		return pages.shift()
	} })
	assert.equal(requests[0].pathname, '/nd/auth/login')
	assert.equal(requests[1].pathname, '/nd/api/scrobble')
	assert.equal(+requests[1].searchParams.get('from'), first)
	assert.equal(+requests[1].searchParams.get('to'), last)
	assert.equal(+requests[2].searchParams.get('_start'), 2)
	assert.deepEqual(requests[3].searchParams.getAll('id'), ['a', 'b'])
	assert.equal(result.total, 4)
	assert.equal(result.tracks, 2)
	assert.equal(result.repeats, 2)
	assert.equal(result.rankings.tracks[0].count, 3)
	assert.equal(result.rankings.artists[0].count, 4)
	assert.equal(result.rankings.lifetime, undefined)
	assert.equal(result.mostInOneDay.count, 2)
	assert.equal(result.duration, 369)
	assert.equal(result.missing, 0)
	assert.equal(result.source, 'navidrome')
	assert.equal(JSON.stringify(result).includes('test-token'), false)
})

test('missing metadata still counts, including repeats, without making up titles', async () => {
	const pages = [auth, { body: [event(1, 'a', last), event(2, 'a', first)] }, { body: [] }, { body: [] }]
	const data = await loadNavidromeReview({ ...opts(), read: async () => pages.shift() })
	assert.equal(data.total, 2)
	assert.equal(data.tracks, 1)
	assert.equal(data.missing, 2)
	assert.equal(data.repeats, 1)
	assert.equal(data.timed, 0)
	assert.equal(data.rankings.tracks, undefined)
})

test('unavailable, partial and duplicate event pages never become successful snapshots', async () => {
	for (const [responses, error] of [
		[[{ body: { username: 'somebody else', token: 'test' } }], /loginFailed/],
		[[auth, { body: {} }], /historyUnsupported/],
		[[auth, { body: [event(1, 'a', last + 1)] }], /historyUnsupported/],
		[[auth, { body: [], total: '1' }], /historyChanged/],
		[[auth, { body: [event(1, 'a', first)] }, { body: [event(1, 'a', first)] }], /historyChanged/],
	]) {
		await assert.rejects(loadNavidromeReview({ ...opts(), read: async () => responses.shift() }), error)
	}
})

const scope = reviewScope(config)
const job = () => {
	const db = new Map([[scope + '.next', '2025']])
	const storage = { getItem: async key => db.get(key), setItem: async (key, value) => db.set(key, value) }
	return { storage, scope, signal: new AbortController().signal, now: new Date(2026, 0, 1) }
}

test('January opens last year and replaces preview exactly once, with separate archives per account', async () => {
	const options = job()
	const { storage, now } = options
	const december = new Date(2025, 11, 31)
	assert.equal(reviewYear(december), 2025)
	assert.equal(reviewYear(now), 2025)
	assert.equal(reviewYear(new Date(2026, 1, 1)), 2026)
	await saveArchive(storage, scope, { year: 2025, total: 14 }, december)
	assert.equal((await readArchive(storage, scope, 2025)).complete, false)
	const collect = async year => ({ year, total: 17 })
	await collectClosedYears({ ...options, collect })
	await collectClosedYears({ ...options, collect: assert.fail })
	const saved = await readArchive(storage, scope, 2025)
	assert.equal(saved.total, 17)
	assert.equal(saved.complete, true)
	for (const other of [reviewScope(null, 'music'), reviewScope({ ...config, username: 'someone' }), reviewScope({ ...config, url: 'https://other.invalid' })])
		assert.equal(await readArchive(storage, other, 2025), null)
})

test('catch up missed years, retry a failed year and never publish a cancelled or empty replacement', async () => {
	const options = job()
	const { storage } = options
	options.now = new Date(2028, 1, 15)
	await saveArchive(storage, scope, { year: 2025, total: 2 }, new Date(2025, 10, 1))
	await assert.rejects(collectClosedYears({ ...options, collect: async year => ({ year, total: 0 }) }), /historyChanged/)
	assert.equal((await readArchive(storage, scope, 2025)).total, 2)
	const controller = new AbortController()
	await collectClosedYears({ ...options, signal: controller.signal, collect: async year => {
		controller.abort()
		return { year, total: 4 }
	} })
	assert.equal((await readArchive(storage, scope, 2025)).complete, false)
	const years = []
	await assert.rejects(collectClosedYears({ ...options, collect: async year => {
		years.push(year)
		if (year === 2026) throw new Error('offline')
		return { year, total: 3 }
	} }), /offline/)
	await collectClosedYears({ ...options, collect: async year => {
		years.push(year)
		return { year, total: 7 }
	} })
	assert.deepEqual(years, [2025, 2026, 2026, 2027])
	assert.equal(await readArchive(storage, scope, 2028), null)
})
