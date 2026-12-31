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
	const device = { mounted, exists, inCall: false }
	const player = {
		isCallActive: async () => device.inCall,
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
		const module = { exports: {} }
		new Function('module', 'exports', 'require', 'global', code)(module, module.exports, key => {
			assert.ok(modules[key], key)
			return modules[key]
		}, globals)
		return module.exports
	}
	modules['~/utils/loudness'] = load('loudness.js')
	modules['~/utils/crossfade'] = load('crossfade.js')
	modules['~/utils/url'] = load('url.js')
	const cache = modules['~/utils/cache'] = load('cache.native.js')
	await cache.initCacheSong()
	const native = modules['~/utils/player/playerLocal'] = load('player/playerLocal.native.js')
	const { default: local, recoverLocalTrack, refreshCrossfade, acceptCrossfade } = native
	return { loads, seeks, plays, transitions, cache, player, globals, local, device, recoverLocalTrack, refreshCrossfade, acceptCrossfade,
		modules, load,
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

const setupService = async () => {
	const fixture = await setup()
	const { modules, player, load } = fixture
	const handlers = {}
	const volumes = []
	Object.assign(player, {
		addEventListener: (event, handler) => { handlers[event] = handler },
		getPlaybackState: async () => ({ state: 'Playing' }),
		getVolume: async () => 0.8,
		setVolume: async value => volumes.push(value),
	})
	Object.assign(modules['react-native-track-player'], {
		Event: new Proxy({}, { get: (_, name) => name }),
		State: { Playing: 'Playing' },
	})
	Object.assign(modules, {
		'~/utils/player/playerCast': {},
		'~/utils/player/playerUpnp': {},
		'~/utils/skipLoad': { loadNow: fn => fn(), loadSettled: fn => fn() },
		'~/utils/tools': { saveQueue() {} },
		'~/contexts/song': {},
		'~/services/scrobbler': {},
		'~/../modules/audio-route': {},
	})
	const controls = modules['~/utils/player'] = load('player.native.js')
	const headphones = modules['~/services/headphones'] = load('../services/headphones.native.js')
	await load('../services/servicePlayback.js')()
	return { ...fixture, controls, headphones, handlers, volumes }
}

test('call blocks play, queue changes, headset buttons and Bluetooth autoplay until manual resume', async () => {
	const { device, handlers, controls, headphones, globals, plays, loads } = await setupService()
	const queue = [track, { id: 'song-2' }]
	globals.song = { queue, index: 0, isInit: true, isSongLoad: true }
	device.inCall = true
	await handlers.RemoteDuck({ paused: true, phoneCall: true })
	await handlers.RemotePlay()
	await controls.resumeSong()
	await controls.playSong(config, assert.fail, queue, 1)
	await controls.setIndex(config, assert.fail, queue, 1)
	await headphones.resumeOnConnect('bluetooth')
	assert.equal(globals.song.index, 0)
	assert.equal(loads.length, 0)
	device.inCall = false
	await handlers.RemoteDuck({ paused: false })
	assert.deepEqual(plays, [])
	await controls.resumeSong()
	assert.deepEqual(plays, [true])
})

test('call cancels pending duck and restores volume without auto-resume', async () => {
	const { handlers, volumes, plays } = await setupService()
	await handlers.RemoteDuck({ paused: true })
	await handlers.RemoteDuck({ paused: true, phoneCall: true })
	await handlers.RemoteDuck({ paused: false })
	assert.deepEqual(volumes, [0.4, 0.8])
	assert.equal(plays.length, 0)
})

test('a late audio focus callback cannot override the call pause', async () => {
	const { handlers, player, volumes, plays } = await setupService()
	const gate = Promise.withResolvers()
	player.getPlaybackState = () => gate.promise
	const interrupted = handlers.RemoteDuck({ paused: true })
	await handlers.RemoteDuck({ paused: true, phoneCall: true })
	gate.resolve({ state: 'Playing' })
	await interrupted
	await handlers.RemoteDuck({ paused: false })
	assert.deepEqual(volumes, [])
	assert.deepEqual(plays, [])
})

test('a call revokes pending playback even when loading finishes after hangup', async () => {
	const { handlers, start, plays, player } = await setupService()
	const gate = Promise.withResolvers()
	const loading = Promise.withResolvers()
	player.load = () => {
		loading.resolve()
		return gate.promise
	}
	const playback = start()
	await loading.promise
	await handlers.RemoteDuck({ paused: true, phoneCall: true })
	gate.resolve()
	await playback
	assert.deepEqual(plays, [])
})

test('ordinary short audio interruptions still resume playback', async () => {
	const { handlers, volumes, plays } = await setupService()
	await handlers.RemoteDuck({ paused: true })
	await handlers.RemoteDuck({ paused: false })
	await new Promise(resolve => setImmediate(resolve))
	assert.deepEqual(volumes, [0.4, 0.8])
	assert.equal(plays.length, 1)
})

test('only the call end with a suitable audio route resumes an interrupted track, once in place', async () => {
	const { start, handlers, plays, loads, seeks, device, headphones, globals } = await setupService()
	await start()
	globals.song = { queue: [track], index: 0, isInit: true, isSongLoad: true }
	device.inCall = true
	await handlers.RemoteDuck({ paused: true, phoneCall: true, interruptedPlayback: true })
	await handlers.RemoteDuck({ paused: true, phoneCall: true, interruptedPlayback: false })
	await handlers.RemotePlay()
	await handlers.RemoteDuck({ paused: false, callResumeReady: true })
	device.inCall = false
	await handlers.RemoteDuck({ paused: false })
	await headphones.resumeOnConnect('bluetooth')
	assert.equal(plays.length, 1)
	await handlers.RemoteDuck({ paused: false, callResumeReady: true })
	await handlers.RemoteDuck({ paused: false, callResumeReady: true })
	assert.equal(plays.length, 2)
	assert.equal(loads.length, 1)
	assert.deepEqual(seeks, [])
})

test('paused music, manual pause, stop or a new load cannot be resumed by a late call event', async () => {
	for (const action of ['paused', 'pause', 'stop', 'load']) {
		const { start, handlers, plays } = await setupService()
		if (action !== 'paused') await start()
		await handlers.RemoteDuck({ paused: true, phoneCall: true, interruptedPlayback: action !== 'paused' })
		if (action === 'pause') await handlers.RemotePause()
		if (action === 'stop') await handlers.RemoteStop()
		if (action === 'load') await start()
		const before = plays.length
		await handlers.RemoteDuck({ paused: false, callResumeReady: true })
		assert.equal(plays.length, before, action)
	}
})

test('pause during the final call check wins over a delayed resume', async () => {
	const { start, handlers, plays, player } = await setupService()
	await start()
	await handlers.RemoteDuck({ paused: true, phoneCall: true, interruptedPlayback: true })
	let answer
	player.isCallActive = () => new Promise(resolve => { answer = resolve })
	const pending = handlers.RemoteDuck({ paused: false, callResumeReady: true })
	await handlers.RemotePause()
	answer(false)
	await pending
	assert.equal(plays.length, 1)
})

test('native track level follows the deck across crossfade, downloads and SD recovery', async () => {
	const { local, loads, transitions, globals, recoverLocalTrack, refreshCrossfade } = await setup()
	const queue = [{ ...track, replayGain: { trackGain: -6 } }, { id: 'song-2', replayGain: { trackGain: -12 } }]
	globals.song = { index: 0, queue, actionEndOfSong: 'next', songInfo: queue[0] }
	await local.loadSong(config, queue, 0)
	await refreshCrossfade(3)
	assert.equal(loads[0].url, uri)
	assert.equal(loads[0].viciGain, 10 ** (-6 / 20))
	assert.equal(loads[0].viciDynamic, false)
	assert.equal(transitions[0].item.viciGain, 10 ** (-12 / 20))
	assert.equal(await recoverLocalTrack(), true)
	assert.equal(loads[1].viciGain, loads[0].viciGain)
	assert.match(loads[1].url, /^https:/)
	await local.loadSong(config, [track], 0)
	assert.equal(loads.at(-1).viciDynamic, true)
})

test('temporary audio focus loss never unmutes a muted player', async () => {
	const { player, handlers, volumes } = await setupService()
	player.getVolume = async () => 0
	await handlers.RemoteDuck({ paused: true })
	await handlers.RemoteDuck({ paused: false })
	assert.deepEqual(volumes, [0, 0])
})
