const clean = value => typeof value === 'string' ? value.trim() : ''
const keyOf = value => value.toLowerCase().replace(/\s+/g, ' ')
const buckets = count => Array(count).fill(0)
const top = map => Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, 10)
const increment = (map, name, subtitle = '', key = keyOf(name), count = 1) => {
	if (!name) return
	const entry = map.get(key)
	if (entry) entry.count += count
	else map.set(key, { name, subtitle, count })
}

const serverTime = value => {
	if (!value) return NaN
	if (!Number.isFinite(Number(value))) return Date.parse(value)
	return Number(value) * (Number(value) < 1e11 ? 1000 : 1)
}

export const fromServer = song => ({
	at: serverTime(song.played || song.playDate),
	id: song.id,
	title: clean(song.title),
	artist: clean(song.artist),
	album: clean(song.album),
	albumArtist: clean(song.albumArtist),
	duration: Number(song.duration),
	genres: song.genres?.length ? song.genres.map(item => clean(item.name || item)) : [clean(song.genre)],
	release: Number(song.year),
	format: clean(song.suffix).toUpperCase(),
	starred: Boolean(song.starred),
	lifetime: Number(song.playCount) || 0,
})

export const fromListen = listen => {
	const meta = listen.track_metadata || {}
	const info = meta.additional_info || {}
	return {
		at: Number(listen.listened_at) * 1000,
		title: clean(meta.track_name),
		artist: clean(meta.artist_name),
		album: clean(meta.release_name),
		duration: Number(info.duration_ms) / 1000 || Number(info.duration),
		genres: Array.isArray(info.tags) ? info.tags.map(clean) : [],
		release: Number(info.release_year),
		client: clean(info.media_player) || clean(info.submission_client),
	}
}

// Keep counters, not the full listening history. Calendar boundaries use the device timezone.
export const createReview = (year, server) => {
	const counts = { tracks: new Map(), artists: new Map(), albums: new Map(), genres: new Map(),
		decades: new Map(), formats: new Map(), clients: new Map(), lifetime: new Map() }
	const days = new Map()
	// Both history APIs return events newest first. Only the current day's track counts are needed.
	const daily = new Map()
	let currentDay, mostInOneDay
	const unnamed = new Map()
	const months = Array.from({ length: 12 }, () => ({ count: 0, artists: new Map() }))
	const hours = buckets(24)
	const weekdays = buckets(7)
	let total = 0, duration = 0, timed = 0, favorites = 0, undated = 0
	let first, last, longest
	const add = item => {
		const { at, artist, title, album } = item
		if (!Number.isFinite(at)) {
			if (item.lifetime > 0) undated++
			return
		}
		const date = new Date(at)
		if (date.getFullYear() !== year) return
		const id = item.id || keyOf(artist + '\0' + title)
		const track = { name: title, subtitle: artist, at, duration: item.duration }
		if (!first || at < first.at) first = track
		if (!last || at > last.at) last = track
		total++
		const day = Date.UTC(year, date.getMonth(), date.getDate()) / 86400000
		days.set(day, (days.get(day) || 0) + 1)
		hours[date.getHours()]++
		weekdays[(date.getDay() + 6) % 7]++
		const month = months[date.getMonth()]
		month.count++
		increment(month.artists, artist)
		if (!title && item.id) increment(unnamed, item.id)
		else increment(counts.tracks, title, artist, id)
		increment(counts.artists, artist)
		if (!server && title) {
			if (currentDay !== day) {
				daily.clear()
				currentDay = day
			}
			const count = (daily.get(id) || 0) + 1
			daily.set(id, count)
			if (count > (mostInOneDay?.count || 1)) mostInOneDay = { ...track, count }
		}
		const credit = item.albumArtist || artist
		increment(counts.albums, album, credit, keyOf(credit + '\0' + album))
		for (const [key, genre] of new Map(item.genres.map(value => [keyOf(value), value]))) increment(counts.genres, genre, '', key)
		if (item.release >= 1000 && item.release <= year) increment(counts.decades, String(Math.floor(item.release / 10) * 10))
		if (item.format) increment(counts.formats, item.format)
		if (item.client) increment(counts.clients, item.client)
		if (item.starred) favorites++
		if (item.lifetime > 0) increment(counts.lifetime, title, artist, id, item.lifetime)
		if (item.duration > 0 && Number.isFinite(item.duration)) {
			timed++
			duration += item.duration
			if (!longest || longest.duration < item.duration) longest = track
		}
	}

	const finish = () => {
		let previous, streak = 0, bestStreak = 0, recordDay, record = 0, repeats = 0
		for (const day of Array.from(days.keys()).sort((a, b) => a - b)) {
			streak = day === previous + 1 ? streak + 1 : 1
			previous = day
			bestStreak = Math.max(bestStreak, streak)
			if (days.get(day) > record) {
				record = days.get(day)
				recordDay = day * 86400000
			}
		}
		let singles = 0
		for (const track of [...counts.tracks.values(), ...unnamed.values()]) {
			repeats += track.count - 1
			if (track.count === 1) singles++
		}
		const artistMonths = new Map()
		for (const month of months) {
			for (const artist of month.artists.values()) increment(artistMonths, artist.name)
		}
		const constant = top(artistMonths)[0]
		const rankings = {}
		for (const [category, map] of Object.entries(counts)) {
			if (server && category === 'tracks') continue
			if (map.size) rankings[category] = top(map)
		}
		return {
			year, server, total, duration, timed, favorites, undated, first, last, longest,
			tracks: counts.tracks.size + unnamed.size, artists: counts.artists.size, albums: counts.albums.size,
			genres: counts.genres.size, repeats, rankings, hours, weekdays, active: days.size,
			bestStreak, recordDay, record, singles, mostInOneDay, constant,
			months: months.map(month => ({ count: month.count, artist: top(month.artists)[0] })),
		}
	}
	return { add, finish }
}
