import React from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as serviceWorkerRegistration from '~/services/serviceWorkerRegistration'

import { urlStream, urlCover } from './url'
import { nextRandomIndex, prevRandomIndex, queueWithout, remainingTracks, saveQueue } from '~/utils/tools'
import { loadNow, loadSettled } from '~/utils/skipLoad'
import { onTrackStart, onPlayingChange, onTrackEnd } from '~/services/scrobbler'
import reportState from '~/utils/reportState'
import State from '~/utils/playerState'
import logger from '~/utils/logger'

import { audioElements, getGraph, resumeGraph } from '~/utils/audioGraph'
import { useSettings } from '~/contexts/settings'
import { trackLevel, sampledGain } from '~/utils/loudness'
import { crossfadeTarget } from '~/utils/crossfade'

let active = null
let activeId = null
let prepared = null
let fading = null
let timer = null
let normalizeVolume = true

// The normalization gain sits before each fade envelope, separate from the user's volume.
const configureLevel = (element, track, smooth = false) => {
	const graph = getGraph(normalizeVolume)
	const level = graph?.levels.get(element)
	if (!level) return
	const { context } = graph
	level.track = track
	const { gain, dynamic } = trackLevel(track)
	level.dynamic = normalizeVolume && dynamic
	if (level.dynamic && !level.meter && context.createAnalyser) {
		level.meter = context.createAnalyser()
		level.meter.fftSize = 4096
		level.samples = new Float32Array(level.meter.fftSize)
		level.input.connect(level.meter)
	}
	level.scale = normalizeVolume ? gain : 1
	level.param.cancelScheduledValues(0)
	if (smooth) level.param.setTargetAtTime(level.scale, context.currentTime, 0.06)
	else level.param.setValueAtTime(level.scale, context.currentTime)
}

const sampleLevel = element => {
	const graph = getGraph(false)
	const level = graph?.levels.get(element)
	if (!level?.dynamic || !level.meter || element.paused || element.seeking || !element.volume) return
	level.meter.getFloatTimeDomainData(level.samples)
	const next = sampledGain(level.samples, element.volume, level.scale)
	if (next === level.scale) return
	level.scale = next
	level.param.setTargetAtTime(next, graph.context.currentTime, 0.3)
}

const audio = () => active || audioElements()[0]

const release = element => {
	element.pause()
	element.removeAttribute('src')
	element.load()
}

const cancelTransition = () => {
	clearTimeout(timer)
	if (prepared) {
		const { context, gains } = getGraph()
		gains.get(prepared.element).setValueAtTime(1, context.currentTime)
		release(prepared.element)
	}
	prepared = null
	if (!fading) return
	const { context, gains } = getGraph()
	release(fading)
	fading = null
	for (const gain of gains.values()) {
		gain.cancelScheduledValues(0)
		gain.setValueAtTime(1, context.currentTime)
	}
}

const fadeIn = Float32Array.from({ length: 65 }, (_, i) => Math.sin(i * Math.PI / 128))
const fadeOut = fadeIn.slice().reverse()

const targetNow = () => {
	const song = global.song
	if (!activeId || song?.queue?.[song.index]?.id !== activeId) return null
	return crossfadeTarget(song, global.crossfadeSeconds, global.repeatQueue)
}

const transition = async (item, dispatch) => {
	const old = audio()
	const next = item.element
	const { context, gains } = getGraph()
	item.starting = true
	gains.get(next).setValueAtTime(0, context.currentTime)
	next.volume = old.volume
	try {
		await next.play()
	} catch {
		if (prepared === item) cancelTransition()
		return
	}
	if (prepared !== item) return
	const target = targetNow()
	const duration = old.duration - old.currentTime
	if (old.paused || !Number.isFinite(duration) || duration <= 0 || target?.track.id !== item.id || target.seconds !== item.seconds) {
		cancelTransition()
		return
	}
	active = next
	activeId = item.id
	prepared = null
	fading = old
	const start = context.currentTime
	gains.get(old).setValueCurveAtTime(fadeOut, start, duration)
	gains.get(next).setValueCurveAtTime(fadeIn, start, duration)
	clearTimeout(timer)
	timer = setTimeout(cancelTransition, duration * 1000 + 50)
	onTrackEnd()
	global.song = { ...global.song, index: target.index, songInfo: target.track }
	dispatch({ type: 'setIndex', index: target.index })
	setMetadata(global.config, target.track)
	onTrackStart(item.id, target.track.duration)
	downloadNextSong(global.config, global.song.queue, target.index)
}

const checkTransition = dispatch => {
	const sound = audio()
	if (fading || sound.paused || sound.seeking) return
	const remaining = sound.duration - sound.currentTime
	const target = remaining > 0 && remaining <= 8 && targetNow()
	if (!target || remaining > target.seconds + 3) {
		if (prepared) cancelTransition()
		return
	}
	const graph = getGraph()
	if (!graph) return
	if (graph.context.state !== 'running') {
		resumeGraph()
		return
	}
	if (prepared && (prepared.id !== target.track.id || prepared.seconds !== target.seconds)) cancelTransition()
	if (!prepared) {
		const element = audioElements().find(item => item !== sound)
		prepared = { element, id: target.track.id, seconds: target.seconds }
		configureLevel(element, target.track)
		element.preload = 'auto'
		element.src = urlStream(global.config, target.track.id, global.streamFormat, global.maxBitRate)
	}
	const next = prepared.element
	const windowSize = Math.min(target.seconds, sound.duration / 2, (next.duration || Infinity) / 2)
	if (prepared.starting) return
	clearTimeout(timer)
	if (remaining > windowSize) {
		timer = setTimeout(() => checkTransition(dispatch), (remaining - windowSize) * 1000)
	} else if (next.readyState >= 3) {
		transition(prepared, dispatch)
	}
}

export const initService = async () => {
	serviceWorkerRegistration.register()
}

export const initPlayer = async (songDispatch) => {
	const song = await AsyncStorage.getItem('song')
		.then((song) => song ? JSON.parse(song) : null)
	const savedVolume = await AsyncStorage.getItem('volume')
		.then((value) => parseFloat(value))
		.catch(() => NaN)
	const sound = audio()
	global.isVolumeSupported = false
	songDispatch({ type: 'init' })
	if (song) songDispatch({ type: 'restore', song, isSongLoad: false })

	for (const element of audioElements()) {
		const on = (name, handler) => element.addEventListener(name, () => {
			if (element === audio()) handler()
		})
		element.addEventListener('ended', () => {
			if (element === fading) cancelTransition()
		})
		element.addEventListener('canplay', () => {
			if (element === prepared?.element) checkTransition(songDispatch)
		})
		on('timeupdate', () => {
			sampleLevel(element)
			checkTransition(songDispatch)
		})
		on('error', () => {
			cancelTransition()
			reportState(songDispatch, State.Error)
		})
		on('loadstart', () => {
			reportState(songDispatch, State.Loading, true)
		})
		on('waiting', () => {
			reportState(songDispatch, State.Loading, true)
		})
		on('playing', () => {
			navigator.mediaSession.playbackState = 'playing'
			reportState(songDispatch, State.Playing)
			onPlayingChange(true)
		})
		on('play', () => {
			navigator.mediaSession.playbackState = 'playing'
			reportState(songDispatch, State.Playing)
			onPlayingChange(true)
		})
		on('pause', () => {
			cancelTransition()
			navigator.mediaSession.playbackState = 'paused'
			reportState(songDispatch, State.Paused)
			onPlayingChange(false)
		})
		on('volumechange', () => {
			global.isVolumeSupported = true
			AsyncStorage.setItem('volume', String(element.volume)).catch(() => { })
		})
		on('ended', () => {
			cancelTransition()
			if (!global.song?.queue?.length) return
			onTrackEnd(global.song.actionEndOfSong === 'repeat')
			if (global.song.actionEndOfSong === 'repeat') {
				if (audio().duration < 1) {
					reload()
					return
				} else {
					setPosition(0)
					resumeSong()
				}
			} else if (global.repeatQueue || remainingTracks(global.song) > 0) {
				nextSong(global.config, global.song, songDispatch)
			}
		})
		on('canplaythrough', () => {
			downloadNextSong(global.config, global.song.queue, global.song.index)
		})
	}
	sound.volume = 0.99
	sound.volume = savedVolume >= 0 && savedVolume <= 1 ? savedVolume : 1

	navigator.mediaSession.setActionHandler("pause", () => {
		pauseSong()
	})
	navigator.mediaSession.setActionHandler("play", () => {
		resumeSong()
	})
	navigator.mediaSession.setActionHandler("seekto", (details) => {
		setPosition(details.seekTime)
	})
	navigator.mediaSession.setActionHandler("previoustrack", () => {
		previousSong(global.config, global.song, songDispatch)
	})
	navigator.mediaSession.setActionHandler("nexttrack", () => {
		nextSong(global.config, global.song, songDispatch)
	})
	navigator.mediaSession.setActionHandler("seekbackward", () => {
		previousSong(global.config, global.song, songDispatch)
	})
	navigator.mediaSession.setActionHandler("seekforward", () => {
		nextSong(global.config, global.song, songDispatch)
	})

	addEventListener('keydown', (e) => {
		if (e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA' || e.target?.isContentEditable) return
		if (e.key === ' ') {
			if (global.song.state === State.Playing) pauseSong()
			else resumeSong()
			e.preventDefault()
		} else if (e.key === 'ArrowRight') {
			nextSong(global.config, global.song, songDispatch)
			e.preventDefault()
		}
		else if (e.key === 'ArrowLeft') {
			previousSong(global.config, global.song, songDispatch)
			e.preventDefault()
		}
		else if (e.key === 'ArrowUp') {
			setVolume(getVolume() + 0.1)
			e.preventDefault()
		}
		else if (e.key === 'ArrowDown') {
			setVolume(getVolume() - 0.1)
			e.preventDefault()
		} else if (e.key === 'm') {
			setVolume(getVolume() ? 0 : 1)
			e.preventDefault()
		}
	})
}

export const useEvent = () => {
	const settings = useSettings()
	React.useEffect(() => {
		normalizeVolume = settings.normalizeVolume !== false
		if (!activeId) return
		for (const [element, level] of getGraph(normalizeVolume)?.levels || []) {
			const track = level.track || (audio() === element ? global.song?.songInfo : null)
			if (track) configureLevel(element, track, true)
		}
		resumeGraph()
	}, [settings.normalizeVolume])
}

const useTime = () => {
	const [time, setTime] = React.useState({
		position: audio().currentTime,
		duration: audio().duration,
	})

	React.useEffect(() => {
		const timeUpdateHandler = () => {
			setTime({
				position: audio().currentTime,
				duration: audio().duration,
			})
		}

		const elements = audioElements()
		for (const element of elements) {
			element.addEventListener('timeupdate', timeUpdateHandler)
			element.addEventListener('durationchange', timeUpdateHandler)
		}
		return () => {
			for (const element of elements) {
				element.removeEventListener('timeupdate', timeUpdateHandler)
				element.removeEventListener('durationchange', timeUpdateHandler)
			}
		}
	}, [])

	return time
}

export const downloadSong = async (url, _id) => {
	return fetch(url)
}

const downloadNextSong = async (config, queue, currentIndex) => {
	if (!global.isSongCaching || global.offlineMode) return
	const maxIndex = Math.min(global.cacheNextSong, queue.length)

	for (let i = -1; i < maxIndex; i++) {
		const index = (currentIndex + queue.length + i) % queue.length
		if (!queue[index].isDownloaded && queue[index].id.match(/^[a-zA-Z0-9-]*$/)) {
			await fetch(urlStream(config, queue[index].id, global.streamFormat, global.maxBitRate))
				.then(() => { queue[index].isDownloaded = true })
				.catch(() => { })
		}
	}
}

export const unloadSong = async () => { }

const loadSong = async (config, queue, index) => {
	cancelTransition()
	if (global.crossfadeSeconds) getGraph()
	const song = queue[index]
	activeId = song.id
	const sound = audio()
	configureLevel(sound, song)
	resumeGraph()

	sound.src = urlStream(config, song.id, global.streamFormat, global.maxBitRate)
	sound.play()
		.then(() => {
			onTrackStart(song.id, song.duration)
		})
		.catch((error) => {
			if (error?.name !== 'AbortError') logger.error('loadSong', error)
		})
	setMetadata(config, song)
}

const setMetadata = (config, song) => {
	navigator.mediaSession.metadata = new MediaMetadata({
		title: song.title,
		artist: song.artist,
		album: song.album,
		artwork: [{ src: urlCover(config, song) }],
	})
}

export const playSong = async (config, songDispatch, queue, index, endless = null) => {
	await loadNow(() => loadSong(config, queue, index))
	songDispatch({ type: 'setQueue', queue, index, endless })
	setRepeat(songDispatch, 'next')
	saveQueue(config, queue, index)
}

export const setIndex = async (config, songDispatch, queue, index) => {
	if (queue && index >= 0 && index < queue.length) {
		cancelTransition()
		activeId = null
		if (global.song) global.song = { ...global.song, index, songInfo: queue[index] }
		songDispatch({ type: 'setIndex', index })
		loadSettled(() => loadSong(config, queue, index))
	}
}

const latest = (song) => (global.song?.queue ? global.song : song)

export const nextSong = async (config, staleSong, songDispatch) => {
	const song = latest(staleSong)
	if (song.queue) {
		if (song.actionEndOfSong === 'random') await setIndex(config, songDispatch, song.queue, nextRandomIndex())
		else {
			if (!global.repeatQueue && song.index === song.queue.length - 1) return
			await setIndex(config, songDispatch, song.queue, (song.index + 1) % song.queue.length)
		}
		if (song.actionEndOfSong === 'repeat') await setRepeat(songDispatch, 'next')
	}
}

export const previousSong = async (config, staleSong, songDispatch) => {
	const song = latest(staleSong)
	if (song.queue) {
		if (song.actionEndOfSong === 'random') await setIndex(config, songDispatch, song.queue, prevRandomIndex())
		else {
			if (!global.repeatQueue && song.index === 0) return
			await setIndex(config, songDispatch, song.queue, (song.queue.length + song.index - 1) % song.queue.length)
		}
		if (song.actionEndOfSong === 'repeat') await setRepeat(songDispatch, 'next')
	}
}

export const reload = async () => {
	cancelTransition()
	audio().load()
	resumeSong()
}

export const pauseSong = async () => {
	cancelTransition()
	audio().pause()
}

export const resumeSong = async () => {
	resumeGraph()
	audio().play()
}

export const stopSong = pauseSong

export const setPosition = async (position) => {
	if (position === Infinity) return
	cancelTransition()
	const sound = audio()

	if (position < 0) position = 0
	if (position > sound.duration) position = sound.duration
	if (!sound.duration || position < 0) position = 0
	sound.currentTime = position
}

export const setVolume = async (volume) => {
	if (volume > 1) volume = 1
	if (volume < 0) volume = 0
	audio().volume = volume
	if (fading) fading.volume = volume
}

export const getVolume = () => {
	return audio().volume
}

const useVolume = () => {
	const [volume, setVol] = React.useState(getVolume())

	React.useEffect(() => {
		const volumeChangeHandler = () => {
			setVol(getVolume())
		}

		const elements = audioElements()
		for (const element of elements) element.addEventListener('volumechange', volumeChangeHandler)
		return () => {
			for (const element of elements) element.removeEventListener('volumechange', volumeChangeHandler)
		}
	}, [])

	return volume
}

export const secondToTime = (second) => {
	if (!second) return '00:00'
	if (second === Infinity) return '∞:∞'
	return `${String((second - second % 60) / 60).padStart(2, '0')}:${String((second - second % 1) % 60).padStart(2, '0')}`
}

export const setRepeat = async (songdispatch, action) => {
	await songdispatch({ type: 'setActionEndOfSong', action })
}

export const isVolumeSupported = () => {
	return global.isVolumeSupported
}

export const resetAudio = (songDispatch) => {
	cancelTransition()
	activeId = null
	songDispatch({ type: 'reset' })
	const sound = audio()
	sound.src = ''
	sound.load()
	sound.pause()
	sound.currentTime = 0
}

export const removeFromQueue = async (config, song, songDispatch, index) => {
	if (!song.queue || song.queue.length <= 1 || index >= song.queue.length) return
	songDispatch({ type: 'removeFromQueue', index })
	if (index !== song.index) return
	const next = queueWithout(song, index)
	await loadNow(() => loadSong(config, next.queue, next.index))
	saveQueue(config, next.queue, next.index)
}

export const addToQueue = (songDispatch, track, index = null) => {
	songDispatch({ type: 'addToQueue', track, index })
}

export default {
	initService,
	initPlayer,
	useEvent,
	updateTime: useTime,
	playSong,
	nextSong,
	previousSong,
	pauseSong,
	resumeSong,
	stopSong,
	setPosition,
	setVolume,
	getVolume,
	isVolumeSupported,
	updateVolume: useVolume,
	secondToTime,
	setRepeat,
	reload,
	resetAudio,
	addToQueue,
	removeFromQueue,
	setIndex,
	State,
}