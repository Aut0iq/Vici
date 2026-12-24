const searchText = text => (text || '').trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')

export const findPlaylists = (playlists, query) => {
	const term = searchText(query)
	if (!term) return []
	const exact = [], prefix = [], other = []
	for (const playlist of playlists) {
		const name = searchText(playlist.name)
		if (name === term) exact.push(playlist)
		else if (name.startsWith(term)) prefix.push(playlist)
		else if (name.includes(term)) other.push(playlist)
	}
	return [...exact, ...prefix, ...other]
}

const initial = name => {
	// Skip decorative punctuation, but keep numeric names in the # section.
	for (const char of (name || '').trim()) {
		if (/[0-9]/.test(char)) break
		if (char.toLowerCase() !== char.toUpperCase()) return char.toUpperCase()
	}
	return '#'
}

const compareLetters = (a, b) => {
	if (a === b) return 0
	if (a === '★' || b === '#') return -1
	if (b === '★' || a === '#') return 1
	return a.localeCompare(b) || (a < b ? -1 : 1)
}

export const playlistIndex = (playlists, username, order = 'title') => {
	const byTitle = (a, b) => (a.name || '').trim().localeCompare((b.name || '').trim())
	const groups = new Map()
	for (const playlist of playlists) {
		const pinned = playlist.comment?.includes(`#${username}-pin`)
		const key = pinned ? '★' : order === 'title' ? initial(playlist.name) : ''
		if (!groups.has(key)) groups.set(key, [])
		groups.get(key).push(playlist)
	}
	const items = [], offsets = new Map()
	const field = order === 'changed' ? 'changed' : 'created'
	const byDate = (a, b) => (order === 'oldest' ? 1 : -1) *
		(a[field] || '').localeCompare(b[field] || '') || byTitle(a, b)
	for (const letter of [...groups.keys()].sort(compareLetters)) {
		if (order === 'title') offsets.set(letter, items.length)
		items.push(...groups.get(letter).sort(order === 'title' ? byTitle : byDate))
	}
	return { items, offsets }
}
