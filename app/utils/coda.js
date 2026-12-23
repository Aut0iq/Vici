const TIMEOUT = 30000
const FINAL_STATUSES = ['done', 'partial', 'error', 'cancelled']

export const isCodaReady = (coda) => Boolean(coda?.url && coda?.token)

export const normalizeCodaUrl = (url) => {
	let value = String(url || '').trim().replace(/\/+$/, '')
	if (value && !/^https?:\/\//i.test(value)) value = `https://${value}`
	return value
}

export const parseCodaLink = (link) => {
	const query = String(link || '').split('?')[1]
	if (!query) return null
	const params = {}
	query.split('&').forEach((part) => {
		const [key, value = ''] = part.split('=')
		try {
			params[key] = decodeURIComponent(value)
		} catch {
			params[key] = value
		}
	})
	const url = normalizeCodaUrl(params.url)
	const token = (params.token || '').trim()
	return url && token ? { url, token } : null
}

const failure = (code, message) => Object.assign(new Error(message), { code })

const request = async (coda, path, body = null) => {
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), TIMEOUT)
	let response = null
	try {
		response = await fetch(`${coda.url}${path}`, {
			method: body ? 'POST' : 'GET',
			headers: {
				Authorization: `Bearer ${coda.token}`,
				...(body ? { 'Content-Type': 'application/json' } : {}),
			},
			body: body ? JSON.stringify(body) : undefined,
			signal: controller.signal,
		})
	} catch (error) {
		throw failure('network', error?.message || 'Network error')
	} finally {
		clearTimeout(timer)
	}
	if (response.status === 401) throw failure('auth', 'Wrong token')
	if (response.status === 429) throw failure('locked', 'Too many attempts')
	if (response.status === 404) throw failure('outdated', 'Not found')
	const json = await response.json().catch(() => null)
	if (!response.ok) throw failure('server', json?.error || `HTTP ${response.status}`)
	return json
}

export const codaInfo = (coda) => request(coda, '/api/info')

export const codaSearch = async (coda, query) => {
	const json = await request(coda, `/api/find?q=${encodeURIComponent(query)}`)
	return { tracks: json?.tracks || [], albums: json?.albums || [] }
}

export const codaArtists = async (coda, query) => {
	const json = await request(coda, `/api/search?q=${encodeURIComponent(query)}`)
	return json?.artists || []
}

export const codaReleases = async (coda, artist) => {
	const json = await request(coda, `/api/artist/${encodeURIComponent(artist.id)}/albums`)
	const owned = new Set(json?.owned || [])
	return (json?.albums || []).map(album => ({
		...album, artist: artist.name, total: album.tracks, owned: owned.has(String(album.id)),
		progress: json?.progress?.[album.id],
	}))
}

export const codaStatus = (coda, revision) => request(coda, `/api/status?hrev=${revision}`)

export const codaAlbum = async (coda, id) => {
	const album = await request(coda, `/api/album/${encodeURIComponent(id)}?plan=1`)
	const keys = album?.track_keys
	const rows = album?.plan?.tracks
	// Старый API игнорирует selection и скачивает весь альбом.
	if (!Array.isArray(keys)) throw failure('outdated', 'Update Coda to 0.1.3 or later to choose songs')
	if (!Array.isArray(rows) || keys.length !== rows.length || new Set(keys).size !== keys.length ||
		keys.some((key) => typeof key !== 'string' || !key)) {
		throw failure('invalid', 'Could not load the song list')
	}
	return {
		...album,
		tracks: rows.map((row, i) => ({ ...row, key: keys[i], disc: album.discs?.[i] || 1 })),
	}
}

export const codaEnqueue = (coda, target) => request(coda, '/api/enqueue', target)

export const codaJob = (coda, id) => request(coda, `/api/job/${encodeURIComponent(id)}`)

export const isCodaJobFinished = (job) => FINAL_STATUSES.includes(job?.status)
