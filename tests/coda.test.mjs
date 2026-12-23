import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addEntry, release, replaceAlbum, selectedKeys, song } from '../app/utils/codaSelection.js'
import { codaAlbum, codaEnqueue, codaReleases } from '../app/utils/coda.js'

const coda = { url: 'https://coda.test', token: 'test' }
const album = {
	id: '7',
	tracks: [
		{ key: '10:1', state: 'keep' },
		{ key: '11:1', state: 'dupe' },
		{ key: '12:1', state: 'live' },
		{ key: '10:2', state: 'keep' },
	],
}
const single = song({ id: '10', album_id: '7' })
const full = release(album)
const subset = release(album, ['10:2'])
const select = (...entries) => entries.reduce(addEntry, new Map())

test('defaults use the server filters and preserve repeated tracks', () => {
	for (const list of [new Map(), select(full)]) {
		assert.deepEqual([...selectedKeys(album, list)], ['10:1', '10:2'])
	}
	assert.deepEqual([...selectedKeys(album, select(single))], ['10:1'])
})

test('an unknown library state does not silently select every song', () => {
	const unknown = { ...album, plan: { unknown: true } }
	assert.equal(selectedKeys(unknown, new Map()).size, 0)
	assert.deepEqual([...selectedKeys(unknown, select(subset))], ['10:2'])
})

test('overlapping songs and albums are sent once, regardless of order', () => {
	for (const entry of [full, subset]) {
		for (const list of [select(single, entry), select(entry, single)]) {
			assert.deepEqual([...list.values()], [entry])
		}
	}
	assert.deepEqual([...select(subset, full).values()], [subset])
})

test('editing merges individual songs and preserves choices on other albums', () => {
	const extra = song({ id: '11', album_id: 7 })
	const other = song({ id: '12', album_id: '8' })
	const list = select(extra, subset, other)
	assert.deepEqual(selectedKeys(album, list), new Set(['10:2', '11:1']))
	const saved = replaceAlbum(list, album, new Set(['10:2', '11:1']))
	assert.deepEqual(saved.get(full.key).target, { album_id: '7', selection: ['11:1', '10:2'] })
	assert.deepEqual([...replaceAlbum(saved, album, new Set()).values()], [other])
	assert.equal(list.size, 3)
})

test('stale keys cannot turn into an empty or whole album request', () => {
	const stale = new Set(['99:1'])
	assert.equal(selectedKeys(album, select(release(album, [...stale]))).size, 0)
	assert.equal(replaceAlbum(select(full), album, stale).size, 0)
})

const respond = data => ({ ok: true, json: async () => data })

test('discography includes partial and previously downloaded releases', async t => {
	const data = {
		albums: [{ id: '7', tracks: 4 }, { id: '8', tracks: 2 }],
		owned: ['7', '8'], progress: { 7: { done: 1, raw: 4 } },
	}
	const request = t.mock.method(globalThis, 'fetch', async () => respond(data))
	const rows = await codaReleases(coda, { id: '123', name: 'Artist' })
	assert.equal(request.mock.calls[0].arguments[0], coda.url + '/api/artist/123/albums')
	assert.equal(rows.length, 2)
	assert.equal(rows[0].total, 4)
	assert.equal(rows[0].progress.done, 1)
	assert.equal(rows[1].owned, true)
})

test('plan keys and disc numbers stay aligned through enqueue', async t => {
	const detail = {
		id: '7', discs: [1, 1, 1, 2], track_keys: album.tracks.map(row => row.key),
		plan: { tracks: album.tracks.map(({ state }) => ({ state })) },
	}
	const request = t.mock.method(globalThis, 'fetch', async (_, opts) =>
		respond(opts.method === 'POST' ? { job: '1' } : detail))
	const loaded = await codaAlbum(coda, '7')
	assert.equal(loaded.tracks[3].disc, 2)
	const list = replaceAlbum(new Map(), loaded, new Set([loaded.tracks[3].key]))
	await codaEnqueue(coda, list.get(full.key).target)
	const [get, post] = request.mock.calls.map(call => call.arguments)
	assert.equal(get[0], coda.url + '/api/album/7?plan=1')
	assert.equal(post[0], coda.url + '/api/enqueue')
	assert.equal(post[1].headers.Authorization, 'Bearer test')
	assert.deepEqual(JSON.parse(post[1].body), { album_id: '7', selection: ['10:2'] })
})

test('rejects outdated servers and mismatched or duplicate track keys', async t => {
	const data = { plan: { tracks: [{}, {}] } }
	t.mock.method(globalThis, 'fetch', async () => respond(data))
	await assert.rejects(codaAlbum(coda, '7'), { code: 'outdated' })
	for (const keys of [['1:1'], ['1:1', '1:1'], ['1:1', null]]) {
		data.track_keys = keys
		await assert.rejects(codaAlbum(coda, '7'), { code: 'invalid' })
	}
})
