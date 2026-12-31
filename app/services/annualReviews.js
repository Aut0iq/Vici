import React from 'react'
import { AppState, Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'

import { useConfig } from '~/contexts/config'
import { useSettings, useSettingsReady } from '~/contexts/settings'
import { loadNavidromeReview, loadReview } from '~/utils/yearSources'
import { reviewScope, reviewYear, collectClosedYears, readArchive, saveArchive } from '~/utils/reviewArchive'
import logger from '~/utils/logger'

const listeners = new Set()
const jobs = new Map()
const notify = (scope, data) => listeners.forEach(fn => fn(scope, data))
export const subscribeReviews = fn => {
	listeners.add(fn)
	return () => listeners.delete(fn)
}

export const getReview = (scope, year) => readArchive(AsyncStorage, scope, year)
export const saveReview = async (scope, data, started) => {
	const saved = await saveArchive(AsyncStorage, scope, data, started)
	notify(scope, saved)
	return saved
}

export const isAnnual = async scope => Boolean(await AsyncStorage.getItem(scope + '.next'))
export const readPassword = async scope => {
	if (Platform.OS === 'web' || !await isAnnual(scope)) return null
	return SecureStore.getItemAsync(scope)
}

export const enableAnnual = async (scope, password) => {
	const enabled = await isAnnual(scope)
	if (password) await SecureStore.setItemAsync(scope, password, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY })
	if (enabled) return
	try {
		await AsyncStorage.setItem(scope + '.next', String(reviewYear()))
	} catch (error) {
		if (password) await SecureStore.deleteItemAsync(scope)
		throw error
	}
}

export const disableAnnual = async scope => {
	jobs.get(scope)?.abort()
	await AsyncStorage.removeItem(scope + '.next')
	if (Platform.OS !== 'web') await SecureStore.deleteItemAsync(scope)
}

const runAnnual = async (scope, config, user) => {
	if (jobs.has(scope)) return
	const job = new AbortController()
	jobs.set(scope, job)
	const { signal } = job
	try {
		if (!config) await enableAnnual(scope)
		await collectClosedYears({
			storage: AsyncStorage, scope, signal,
			collect: async year => {
				if (!config) return loadReview({ user, year, signal, progress: () => {} })
				const password = await readPassword(scope)
				if (!password) throw new Error('loginFailed')
				return loadNavidromeReview({ year, config, password, signal })
			},
			onSaved: data => notify(scope, data),
		})
	} catch (error) {
		if (signal.aborted) return
		if (error.message === 'loginFailed') await disableAnnual(scope)
		logger.warn('YearReview', 'Annual review unavailable. Open Year in music to refresh.')
	} finally {
		if (jobs.get(scope) === job) jobs.delete(scope)
	}
}

// Run once per foreground session, including after an offline launch or a midnight rollover.
export const AnnualReviews = () => {
	const { url, username, offline, query } = useConfig()
	const { listenBrainzUser } = useSettings()
	const ready = useSettingsReady()
	React.useEffect(() => {
		if (!ready || offline || query === undefined) return
		const config = url && username && query ? { url, username } : null
		const user = listenBrainzUser?.trim()
		const scopes = []
		if (config && Platform.OS !== 'web') scopes.push([reviewScope(config), config])
		if (user) scopes.push([reviewScope(null, user), null])
		if (!scopes.length) return
		let timer
		const check = () => {
			clearTimeout(timer)
			if (AppState.currentState && AppState.currentState !== 'active') return
			for (const [scope, server] of scopes) {
				runAnnual(scope, server, user).catch(() => logger.warn('YearReview', 'Cannot access annual review storage'))
			}
			const next = new Date(new Date().getFullYear() + 1, 0, 1)
			timer = setTimeout(check, Math.min(86400000, Math.max(1000, next.getTime() - Date.now() + 1000)))
		}
		check()
		const subscription = AppState.addEventListener('change', check)
		return () => {
			clearTimeout(timer)
			subscription.remove()
			for (const [scope] of scopes) {
				jobs.get(scope)?.abort()
				jobs.delete(scope)
			}
		}
	}, [url, username, query, offline, listenBrainzUser, ready])
	return null
}
