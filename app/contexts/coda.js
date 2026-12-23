import React from 'react'
import { Alert, Platform, ToastAndroid } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useSettings } from '~/contexts/settings'
import { useOfflineMode } from '~/contexts/config'
import { codaEnqueue, codaStatus, isCodaReady, isCodaJobFinished } from '~/utils/coda'
import { addEntry, replaceAlbum } from '~/utils/codaSelection'

const CodaContext = React.createContext(null)
export const useCoda = () => React.useContext(CodaContext)

export const codaError = (failure) => ({
	auth: 'The Coda token no longer works. Connect Coda again in the settings.',
	locked: 'Too many attempts, try again in a few minutes',
	network: 'Could not reach the Coda server',
	outdated: 'Update Coda to 0.1.3 or later to choose songs',
}[failure.code] || failure.message)

export const CodaProvider = ({ children }) => {
	const { t } = useTranslation()
	const { coda } = useSettings()
	const offline = useOfflineMode()
	const enabled = Platform.OS !== 'web' && !offline && isCodaReady(coda)
	const [list, setList] = React.useState(new Map())
	const [jobs, setJobs] = React.useState({})
	const [progress, setProgress] = React.useState(null)
	const [pages, setPages] = React.useState([])
	const [revision, refresh] = React.useReducer(n => n + 1, 0)
	const session = React.useRef(null)
	const sending = React.useRef(false)

	React.useEffect(() => {
		const current = {}
		session.current = current
		sending.current = false
		setProgress(null)
		setList(new Map())
		setJobs({})
		setPages([])
		return () => { session.current = null }
	}, [enabled, coda?.url, coda?.token])

	// Один запрос на всю очередь. Не опрашиваем каждый выбранный трек отдельно.
	const watching = Object.values(jobs).some(job => job.id && !isCodaJobFinished(job))
	React.useEffect(() => {
		if (!enabled || !watching) return
		let closed = false, timer, historyRev = -1
		let history = []
		const poll = async () => {
			try {
				const status = await codaStatus(coda, historyRev)
				if (closed) return
				if (status.history) history = status.history
				const byId = new Map([status.active, ...status.pending, ...history]
					.filter(Boolean).map(job => [job.id, job]))
				historyRev = status.history_rev
				setJobs(previous => {
					const next = { ...previous }
					for (const [key, job] of Object.entries(previous)) {
						if (!job.id || isCodaJobFinished(job)) continue
						const updated = byId.get(job.id)
						if (updated) next[key] = { ...job, ...updated, missing: false }
						// Отмена до старта не меняет историю. Один снимок мог опередить отправку.
						else next[key] = job.missing ? { status: 'cancelled' } : { ...job, missing: true }
					}
					return next
				})
			} catch { /* Повторяем при восстановлении связи. */ }
			if (!closed) timer = setTimeout(poll, 3000)
		}
		timer = setTimeout(poll, 1500)
		return () => { closed = true; clearTimeout(timer) }
	}, [enabled, watching, coda])

	const completed = Object.values(jobs).filter(j => j.status === 'done' || j.status === 'partial').length
	React.useEffect(() => {
		if (!completed) return
		const timers = [4000, 15000].map(delay => setTimeout(refresh, delay))
		return () => timers.forEach(clearTimeout)
	}, [completed])

	const busy = key => jobs[key] && !isCodaJobFinished(jobs[key])
	const change = fn => {
		if (!sending.current) setList(fn)
	}
	const remove = key => change(previous => {
		const next = new Map(previous)
		next.delete(key)
		return next
	})
	const add = entries => change(previous => entries.reduce((result, entry) =>
		busy(entry.key) ? result : addEntry(result, entry), previous))
	const toggle = entry => list.has(entry.key) ? remove(entry.key) : add([entry])
	const save = (album, keys) => change(previous => replaceAlbum(previous, album, keys))

	const send = async (entries = [...list.values()]) => {
		if (!enabled || sending.current || !entries.length) return
		const current = session.current
		sending.current = true
		let failed = null, count = 0
		for (const [index, entry] of entries.entries()) {
			if (session.current !== current) return
			const { key, target } = entry
			if (busy(key)) continue
			setProgress(`${index + 1} / ${entries.length}`)
			try {
				const result = await codaEnqueue(coda, target)
				if (session.current !== current) return
				if (!result?.job) throw new Error('Could not download')
				count++
				setJobs(previous => ({ ...previous, [key]: {
					id: result.job, status: 'queued', subset: target.selection?.length < entry.item.total,
				} }))
				setList(previous => {
					const next = new Map(previous)
					next.delete(key)
					return next
				})
			} catch (error) {
				if (session.current !== current) return
				failed = error
				if (['auth', 'network', 'locked', 'outdated'].includes(error.code)) break
			}
		}
		sending.current = false
		setProgress(null)
		if (failed) Alert.alert('Coda', `${t('Sent to Coda')}: ${count} / ${entries.length}\n${t(codaError(failed))}`)
		else if (count) {
			setPages([])
			if (Platform.OS === 'android') ToastAndroid.show(`${t('Sent to Coda')}: ${count}`, ToastAndroid.SHORT)
		}
	}

	const value = {
		enabled, coda, list, jobs, progress, revision, busy, add, toggle, save, send,
		clear: () => change(() => new Map()),
		pages,
		open: (type, item) => setPages(prev => [...prev, { type, item }]),
		back: () => setPages(prev => prev.slice(0, -1)),
		close: () => setPages([]),
	}
	return <CodaContext.Provider value={value}>{children}</CodaContext.Provider>
}
