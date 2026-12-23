// В одном списке храним либо релиз (возможно, с выбором треков), либо отдельные песни.
export const release = (album, selection) => ({
	key: `album:${album.id}`,
	item: album,
	target: selection ? { album_id: album.id, selection } : { album_id: album.id },
})

export const song = (track) => ({
	key: `track:${track.id}`,
	item: track,
	target: { track_id: track.id },
})

export const includesSong = (entry, track) =>
	entry?.target.album_id && String(entry.target.album_id) === String(track.album_id) &&
	(!entry.target.selection || entry.target.selection.some(key => key.split(':')[0] === String(track.id)))

export const addEntry = (list, entry) => {
	if (list.has(entry.key)) return list
	if (entry.target.track_id && includesSong(list.get(`album:${entry.item.album_id}`), entry.item)) return list
	const next = new Map(list)
	if (entry.target.album_id) {
		for (const [key, other] of next) {
			if (other.target.track_id && includesSong(entry, other.item)) next.delete(key)
		}
	}
	next.set(entry.key, entry)
	return next
}

// Одиночная песня соответствует одному вхождению даже на многодисковом релизе.
const individualKeys = (album, list) => {
	const keys = new Map()
	for (const row of album.tracks) {
		const id = `track:${row.key.split(':')[0]}`
		const entry = list.get(id)
		if (entry && String(entry.item.album_id) === String(album.id) && !keys.has(id)) keys.set(id, row.key)
	}
	return keys
}

export const selectedKeys = (album, list) => {
	const entry = list.get(`album:${album.id}`)
	const individual = individualKeys(album, list)
	const saved = entry?.target.selection && new Set(entry.target.selection)
	const selected = new Set(individual.values())
	for (const row of album.tracks) {
		if (saved ? saved.has(row.key) : !album.plan?.unknown && (entry || !individual.size) && row.state === 'keep') selected.add(row.key)
	}
	return selected
}

export const replaceAlbum = (list, album, keys) => {
	const next = new Map(list)
	next.delete(`album:${album.id}`)
	for (const id of individualKeys(album, list).keys()) next.delete(id)
	const selection = album.tracks.map(row => row.key).filter(key => keys.has(key))
	if (selection.length) {
		const entry = release(album, selection)
		next.set(entry.key, entry)
	}
	return next
}
