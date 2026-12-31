// Keys contain no login secrets. Scope archives to the server and account, or the ListenBrainz name.
export const reviewScope = (config, user) => {
	const identity = config ? ['nd', config.url?.replace(/\/+$/, ''), config.username] : ['lb', user.trim()]
	return 'review.' + Array.from(JSON.stringify(identity), c => c.codePointAt(0).toString(16)).join('.')
}

export const reviewYear = (now = new Date()) => now.getFullYear() - (now.getMonth() === 0 ? 1 : 0)

export const archiveKey = (scope, year) => scope + '.year.' + year
export const readArchive = async (storage, scope, year) => {
	const raw = await storage.getItem(archiveKey(scope, year))
	if (!raw) return null
	const data = JSON.parse(raw)
	return data?.year === year && data.savedAt ? data : null
}

export const saveArchive = async (storage, scope, data, now = new Date()) => {
	const saved = { ...data, savedAt: now.getTime(), complete: data.year < now.getFullYear() }
	await storage.setItem(archiveKey(scope, data.year), JSON.stringify(saved))
	return saved
}

// Advance only after a complete year's snapshot is safely written. A December preview is never final.
export const collectClosedYears = async ({ storage, scope, signal, collect, now = new Date(), onSaved }) => {
	const key = scope + '.next'
	const initial = Number(await storage.getItem(key))
	if (!Number.isInteger(initial) || initial < 1970) return
	for (let year = initial; year < now.getFullYear(); year++) {
		if (signal.aborted) return
		const existing = await readArchive(storage, scope, year)
		if (!existing?.complete) {
			const data = await collect(year)
			if (signal.aborted || Number(await storage.getItem(key)) !== year) return
			if (data.year !== year || data.server) throw new Error('incomplete')
			if (!existing?.total || data.total) {
				const saved = await saveArchive(storage, scope, data, now)
				onSaved?.(saved)
			} else throw new Error('historyChanged')
		}
		if (signal.aborted || Number(await storage.getItem(key)) !== year) return
		await storage.setItem(key, String(year + 1))
	}
}
