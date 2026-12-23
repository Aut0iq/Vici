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
	const loads = [], seeks = [], plays = []
	const storage = new Map([['downloads.test', JSON.stringify({ [track.id]: { song: track, uri } })]])
	const device = { mounted, exists }
	const player = {
		load: async item => loads.push(item),
		getActiveTrack: async () => loads.at(-1),
		getProgress: async () => ({ position: 19 }),
		seekTo: async pos => seeks.push(pos),
		play: async () => plays.push(true),
		pause: async () => {},
		stop: async () => {},
	}
	const globals = { config, streamFormat: 'raw', offlineMode: false }
	const modules = {
		'react-native': {},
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
	modules['~/utils/url'] = load('url.js')
	const cache = modules['~/utils/cache'] = load('cache.native.js')
	await cache.initCacheSong()
	const { default: local, recoverLocalTrack } = load('player/playerLocal.native.js')
	return { loads, seeks, plays, cache, player, globals, local, device, recoverLocalTrack,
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
