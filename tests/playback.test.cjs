const { test } = require('node:test')
const assert = require('node:assert/strict')
const { transformFileSync } = require('@babel/core')
const path = require('node:path')

const tree = 'content://com.android.externalstorage.documents/tree/1234-ABCD%3AMusic/document/'
const uri = tree + '1234-ABCD%3AMusic%2Fsong.m4a'
const track = { id: 'song-1', title: 'Test' }
const config = { url: 'https://test.invalid', query: 'u=test', folderCache: 'test' }

// Run the real cache and player with an in-memory Android storage provider.
const setup = async ({ mounted = true, exists = true } = {}) => {
	const loads = [], seeks = [], plays = [], transitions = []
	const storage = new Map([['downloads.test', JSON.stringify({ [track.id]: { song: track, uri } })]])
	const device = { mounted, exists }
	const player = {
		load: async item => loads.push(item),
		prepareCrossfade: async (item, seconds) => transitions.push({ item, seconds }),
		getActiveTrack: async () => loads.at(-1),
		getProgress: async () => ({ position: 19 }),
		seekTo: async pos => seeks.push(pos),
		play: async () => plays.push(true),
		pause: async () => {},
		stop: async () => {},
	}
	const globals = { config, streamFormat: 'raw', offlineMode: false }
	const modules = {
		'react': {},
		'~/contexts/settings': {},
		'~/contexts/config': {},
		'react-native': { NativeModules: { TrackPlayerModule: player } },
		'react-native-track-player': { __esModule: true, default: player, State: {} },
		'@react-native-async-storage/async-storage': {
			getItem: async key => storage.get(key),
			setItem: async (key, value) => storage.set(key, value),
		},
		'expo-file-system': {
			documentDirectory: 'file:///app/',
			getInfoAsync: async () => ({ exists: false }),
			makeDirectoryAsync: async () => {},
			readDirectoryAsync: async () => [],
		},
		'~/../modules/audio-route/folder': {
			checkUris: async uris => uris.map(item =>
				device.mounted && (item === tree + '1234-ABCD%3AMusic' || (item === uri && device.exists)) ? 'yes' : 'no'),
		},
		'~/utils/logger': { warn() {}, info() {} },
		'~/utils/reportState': {}, '~/utils/tools': {}, '~/utils/playerState': {},
	}
	const load = name => {
		const file = path.resolve(__dirname, '../app/utils', name)
		const { code } = transformFileSync(file, {
			configFile: false, babelrc: false, plugins: ['@babel/plugin-transform-modules-commonjs'],
		})
		const exports = {}
		new Function('exports', 'require', 'global', code)(exports, key => {
			assert.ok(modules[key], key)
			return modules[key]
		}, globals)
		return exports
	}
	modules['~/utils/crossfade'] = load('crossfade.js')
	modules['~/utils/url'] = load('url.js')
	const cache = modules['~/utils/cache'] = load('cache.native.js')
	await cache.initCacheSong()
	const { default: local, recoverLocalTrack, refreshCrossfade, acceptCrossfade } = load('player/playerLocal.native.js')
	return { loads, seeks, plays, transitions, cache, player, globals, local, device, recoverLocalTrack, refreshCrossfade, acceptCrossfade,
		start: () => local.loadSong(config, [track], 0) }
}

test('absent SD card streams from Navidrome and keeps the entry for remount', async () => {
	const { start, loads, device, cache } = await setup({ mounted: false })
	await start()
	assert.equal(loads[0].url, 'https://test.invalid/rest/stream?id=song-1&u=test')
	assert.equal(cache.getDownloadUri(track.id), uri)
	device.mounted = true
	await start()
	assert.equal(loads[1].url, uri)
})

test('a deleted file on an accessible card is still pruned', async () => {
	const { cache } = await setup({ exists: false })
	assert.equal(cache.getDownloadUri(track.id), null)
})

test('missing internal cache falls through to the downloaded file', async () => {
	const { globals, start, loads } = await setup()
	globals.listCacheSong = ['song-1.raw']
	await start()
	assert.equal(loads[0].url, uri)
})

test('losing a local source switches once and preserves the position', async () => {
	const { start, loads, seeks, recoverLocalTrack } = await setup()
	await start()
	assert.equal(loads[0].url, uri)
	await Promise.all([recoverLocalTrack(), recoverLocalTrack()])
	assert.match(loads[1].url, /^https:/)
	assert.deepEqual(seeks, [19])
	assert.equal(await recoverLocalTrack(), false)
	assert.equal(loads.length, 2)
})

test('no streaming while offline, including on error', async () => {
	const { globals, start, loads, recoverLocalTrack } = await setup({ mounted: false })
	globals.offlineMode = true
	await start()
	assert.equal(await recoverLocalTrack(), false)
	assert.ok(loads.every(item => !item.url.startsWith('http')))
})

test('a late error does not replace a newer track', async () => {
	const { start, player, local, loads, recoverLocalTrack } = await setup()
	await start()
	const gate = Promise.withResolvers()
	player.getProgress = () => gate.promise
	const recovery = recoverLocalTrack()
	await local.loadSong(config, [{ id: 'song-2' }], 0)
	gate.resolve({ position: 20 })
	assert.equal(await recovery, false)
	assert.equal(loads.at(-1).id, 'song-2')
	assert.equal(loads.length, 2)
})

const crossfadeSetup = async () => {
	const fixture = await setup()
	const queue = [track, { id: 'song-2' }, { id: 'song-3' }]
	fixture.globals.song = { index: 0, queue, actionEndOfSong: 'next', songInfo: track }
	await fixture.start()
	return fixture
}

test('crossfade only accepts the configured durations and does not reload the incoming track', async () => {
	const { globals, transitions, loads, refreshCrossfade, acceptCrossfade } = await crossfadeSetup()
	const actions = []
	await refreshCrossfade()
	await refreshCrossfade(2)
	assert.equal(transitions.length, 0)
	await refreshCrossfade(3)
	await refreshCrossfade(3)
	assert.equal(transitions.length, 1)
	const { item, seconds } = transitions[0]
	assert.equal(seconds, 3)
	assert.equal(item.id, 'song-2')
	assert.match(item.url, /^https:/)
	assert.ok(acceptCrossfade(item, action => actions.push(action)))
	assert.equal(acceptCrossfade(item, action => actions.push(action)), false)
	assert.deepEqual(actions, [{ type: 'setIndex', index: 1 }])
	assert.equal(globals.song.songInfo.id, 'song-2')
	assert.equal(loads.length, 1)
})

test('crossfade follows shuffle order, respects queue end and keeps SD recovery after wrap', async () => {
	const { globals, transitions, loads, refreshCrossfade, acceptCrossfade, recoverLocalTrack } = await crossfadeSetup()
	Object.assign(globals.song, { actionEndOfSong: 'random', randomIndex: [0, 2, 1] })
	await refreshCrossfade(1)
	assert.equal(transitions[0].item.id, 'song-3')
	acceptCrossfade(transitions[0].item, () => {})
	await refreshCrossfade(1)
	acceptCrossfade(transitions[1].item, () => {})
	await refreshCrossfade(1, false)
	assert.equal(transitions.length, 2)
	await refreshCrossfade(5, true)
	const { item, seconds } = transitions[2]
	assert.equal(seconds, 5)
	assert.equal(item.url, uri)
	loads.push(item)
	assert.ok(acceptCrossfade(item, () => {}))
	assert.ok(await recoverLocalTrack())
	assert.match(loads.at(-1).url, /^https:/)
})

test('radio, repeat-one and a single song never prepare a crossfade', async () => {
	const { globals, transitions, refreshCrossfade } = await crossfadeSetup()
	globals.song.actionEndOfSong = 'repeat'
	await refreshCrossfade(3, true)
	globals.song.actionEndOfSong = 'next'
	globals.song.queue[1].type = 'radio'
	await refreshCrossfade(3, true)
	globals.song.queue = [{ ...track, isLiveStream: true }, { id: 'song-2' }]
	await refreshCrossfade(3)
	globals.song.queue = [track]
	await refreshCrossfade(3, true)
	assert.equal(transitions.length, 0)
})

test('queue edits, disabling and manual skips invalidate stale transitions', async () => {
	const { globals, transitions, refreshCrossfade, acceptCrossfade, local } = await crossfadeSetup()
	const pending = refreshCrossfade(3)
	globals.song.queue.splice(1, 1)
	await refreshCrossfade(5)
	await pending
	assert.deepEqual(transitions.map(t => t.item?.id), [undefined, 'song-3'])
	await refreshCrossfade(0)
	assert.equal(transitions.at(-1).item, null)
	assert.equal(acceptCrossfade(transitions[1].item, assert.fail), false)
	await refreshCrossfade(1)
	await local.loadSong(config, globals.song.queue, 1)
	assert.equal(acceptCrossfade(transitions.at(-1).item, assert.fail), false)
})
