// Gains are decibels, peaks are linear amplitudes. Preserve a valid zero dB tag.
const numeric = value => {
	if (typeof value === 'string') {
		value = value.trim().replace(/\s*db$/i, '')
		if (!value) return
	} else if (typeof value !== 'number') return
	const n = Number(value)
	return Number.isFinite(n) ? n : undefined
}

export const trackLevel = track => {
	if (!track || track.type === 'radio' || track.isLiveStream) return { gain: 1, dynamic: false }
	const tags = track.replayGain || {}
	const song = numeric(tags.trackGain) ?? numeric(track.rgTrackGain)
	const album = numeric(tags.albumGain) ?? numeric(track.rgAlbumGain)
	const db = song ?? album
	// A fixed fallback is used only when the device cannot process untagged audio.
	if (db === undefined) {
		const fallback = numeric(tags.fallbackGain) ?? -7
		return { gain: 10 ** (Math.max(-24, Math.min(0, fallback)) / 20), dynamic: true }
	}
	const trackPeak = numeric(tags.trackPeak) ?? numeric(track.rgTrackPeak)
	const albumPeak = numeric(tags.albumPeak) ?? numeric(track.rgAlbumPeak)
	const peak = trackPeak > 0 ? trackPeak : albumPeak
	// Never boost without a known safe peak. Bound corrupt or implausible tag values.
	const gain = 10 ** (Math.max(-30, Math.min(6, db)) / 20)
	return { gain: Math.min(gain, peak > 0 && peak <= 16 ? 1 / peak : 1), dynamic: false }
}

// For untagged web streams, sample the decoded audio before normalization and fades.
// Ignore silence, reduce loud passages faster than the gain recovers, never amplify noise.
export const sampledGain = (samples, volume, previous) => {
	if (!volume || !samples.length) return previous
	let power = 0
	for (const value of samples) power += value * value
	const rms = Math.sqrt(power / samples.length) / volume
	if (!Number.isFinite(rms) || rms < 0.025) return previous
	const target = Math.min(1, Math.max(0.1, 0.11 / rms))
	return previous + (target - previous) * (target < previous ? 0.45 : 0.06)
}
