const { test } = require('node:test')
const assert = require('node:assert/strict')
const { transformFileSync } = require('@babel/core')
const path = require('node:path')

class AudioStub extends EventTarget {
	volume = 1
	paused = true
	duration = 60
	currentTime = 0
	readyState = 4
	play() {
		this.paused = false
		return Promise.resolve()
	}
	pause() { this.paused = true }
	load() { this.currentTime = 0 }
	removeAttribute() { this.src = '' }
	emit(type) { this.dispatchEvent(new Event(type)) }
}

const setup = async seconds => {
	const elements = [new AudioStub(), new AudioStub()]
	const gains = new Map(elements.map(element => [element, {
		setValueAtTime(value) { this.value = value },
		setValueCurveAtTime(curve, start, duration) { Object.assign(this, { curve, start, duration }) },
		cancelScheduledValues() { this.curve = null },
	}]))
	const context = { currentTime: 30, state: 'running' }
	const queue = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
	const globals = { config: {}, crossfadeSeconds: seconds, song: { queue, index: 0 } }
	const actions = []
	const dispatch = action => actions.push(action)
	const modules = {
		'react': {},
		'@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async () => {} },
		'~/services/serviceWorkerRegistration': {},
		'./url': { urlStream: (_, id) => id, urlCover: () => 'cover' },
		'~/utils/tools': { saveQueue() {}, remainingTracks: song => song.queue.length - 1 - song.index },
		'~/utils/skipLoad': { loadNow: fn => fn(), loadSettled: fn => fn() },
		'~/services/scrobbler': { onTrackStart() {}, onTrackEnd() {}, onPlayingChange() {} },
		'~/utils/reportState': () => {},
		'~/utils/playerState': {},
		'~/utils/logger': {},
		'~/utils/audioGraph': { audioElements: () => elements, getGraph: () => ({ context, gains }), resumeGraph() {} },
	}
	const load = name => {
		const { code } = transformFileSync(path.resolve(__dirname, '../app/utils', name), {
			configFile: false, babelrc: false, plugins: ['@babel/plugin-transform-modules-commonjs'],
		})
		const exports = {}
		new Function('exports', 'require', 'global', 'navigator', 'MediaMetadata', 'addEventListener', code)(
			exports, key => modules[key], globals, { mediaSession: { setActionHandler() {} } }, class {}, () => {})
		return exports
	}
	modules['~/utils/crossfade'] = load('crossfade.js')
	const player = load('player.web.js')
	await player.initPlayer(dispatch)
	await player.playSong(globals.config, dispatch, queue, 0)
	await player.setVolume(0.35)
	return { elements, gains, player, globals, actions }
}

for (const seconds of [1, 3, 5]) {
	test('web maintains constant combined power during a ' + seconds + '-second crossfade', async () => {
		const { elements: [old, next], gains, player, globals, actions } = await setup(seconds)
		old.currentTime = 60 - seconds - 2
		old.emit('timeupdate')
		assert.equal(next.src, 'b')
		assert.equal(next.paused, true)
		old.currentTime += 2
		old.emit('timeupdate')
		await Promise.resolve()
		assert.equal(old.paused || next.paused, false)
		assert.equal(globals.song.index, 1)
		const incoming = gains.get(next), outgoing = gains.get(old)
		assert.equal(incoming.start, outgoing.start)
		assert.equal(incoming.duration, seconds)
		assert.equal(outgoing.duration, seconds)
		assert.equal(incoming.curve[0], 0)
		assert.equal(incoming.curve.at(-1), 1)
		assert.deepEqual(incoming.curve, outgoing.curve.slice().reverse())
		incoming.curve.forEach((value, i) => {
			assert.ok(Math.abs(value ** 2 + outgoing.curve[i] ** 2 - 1) < 1e-6)
		})
		old.emit('ended')
		assert.equal(actions.filter(action => action.type === 'setIndex').length, 1)
		assert.equal(player.getVolume(), 0.35)
		assert.equal(incoming.value, 1)
		assert.equal(next.paused, false)
		next.currentTime = 60 - seconds
		next.emit('timeupdate')
		await Promise.resolve()
		assert.equal(globals.song.index, 2)
		await player.pauseSong()
		assert.equal(old.paused && next.paused, true)
		assert.equal(player.getVolume(), 0.35)
	})
}

test('web keeps the current track at full gain if the next is not buffered', async () => {
	const { elements: [old, next], gains, globals, player } = await setup(3)
	next.readyState = 1
	old.currentTime = 57
	old.emit('timeupdate')
	assert.equal(globals.song.index, 0)
	assert.equal(gains.get(old).curve, undefined)
	assert.equal(next.paused, true)
	await player.setPosition(5)
	assert.equal(next.src, '')
	assert.equal(old.currentTime, 5)
})
