import test from 'node:test'
import assert from 'node:assert/strict'
import { trackLevel, sampledGain } from '../app/utils/loudness.js'

const gain = replayGain => trackLevel({ replayGain }).gain

test('ReplayGain prefers track over album, preserves zero and supports native and dB string tags', () => {
	assert.equal(gain({ trackGain: 0, albumGain: -10 }), 1)
	assert.equal(gain({ trackGain: '-6 dB', albumGain: -15 }), 10 ** (-6 / 20))
	assert.equal(gain({ trackGain: null, albumGain: -4 }), 10 ** (-4 / 20))
	assert.equal(trackLevel({ rgTrackGain: -9 }).gain, 10 ** (-9 / 20))
	assert.equal(gain({ trackGain: -12 }) * 10 ** (6 / 20), gain({ trackGain: -6 }))
})

test('positive corrections respect peak headroom and malformed numbers cannot mute or overload playback', () => {
	assert.equal(gain({ trackGain: 10, trackPeak: 0.8 }), 1.25)
	assert.equal(gain({ trackGain: 3 }), 1)
	assert.equal(gain({ trackGain: 0, trackPeak: 1.25 }), 0.8)
	for (const tag of [null, '', NaN, 'unknown', Infinity, false]) {
		const level = trackLevel({ replayGain: { trackGain: tag, fallbackGain: -8 } })
		assert.equal(level.dynamic, true)
		assert.equal(level.gain, 10 ** (-8 / 20))
	}
	assert.deepEqual(trackLevel({ type: 'radio' }), { gain: 1, dynamic: false })
})

test('web sampling ignores silence, compensates for slider volume and adapts gradually', () => {
	const before = 0.5
	assert.equal(sampledGain([0, 0.001], 1, before), before)
	assert.equal(sampledGain([0.6], 0, before), before)
	const loud = sampledGain([0.5, -0.5], 1, before)
	assert.equal(sampledGain([0.25, -0.25], 0.5, before), loud)
	assert.ok(loud > 0.22 && loud < before)
	const quiet = sampledGain([0.05, -0.05], 1, before)
	assert.ok(quiet > before && quiet < 1)
})
