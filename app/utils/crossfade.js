export const CROSSFADE_OPTIONS = [0, 1, 3, 5]

const isMusic = track => track?.id && track.type !== 'radio' && !track.isLiveStream

// Peek without consuming the shuffle order or triggering the normal skip loader.
export const crossfadeTarget = (song, seconds, repeatQueue) => {
	if (!seconds || !CROSSFADE_OPTIONS.includes(seconds)) return null
	const { queue, index, actionEndOfSong, randomIndex } = song || {}
	if (!queue || queue.length < 2 || !isMusic(queue[index]) || actionEndOfSong === 'repeat') return null

	const shuffled = actionEndOfSong === 'random'
	const position = shuffled ? randomIndex?.indexOf(index) : index
	if (position == null || position < 0 || (shuffled && randomIndex.length !== queue.length)) return null
	if (position === queue.length - 1 && !repeatQueue) return null
	const next = (position + 1) % queue.length
	const target = shuffled ? randomIndex[next] : next
	if (!isMusic(queue[target]) || target === index) return null

	return { index: target, track: queue[target], seconds }
}
