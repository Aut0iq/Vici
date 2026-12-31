import TrackPlayer, { AppKilledPlaybackBehavior, Capability, RepeatMode, State, useProgress, Event, useTrackPlayerEvents } from 'react-native-track-player'
import { useEffect } from 'react'
import { AppState, NativeModules } from 'react-native'
import * as FileSystem from 'expo-file-system'
import AsyncStorage from '@react-native-async-storage/async-storage'

import { urlCover, urlStream } from '~/utils/url'
import { getPathSong, getTempPath, playablePath, storeSong } from '~/utils/cache'
import MyState from '~/utils/playerState'
import logger from '~/utils/logger'
import reportState from '~/utils/reportState'
import { useSettings } from '~/contexts/settings'
import { useOfflineMode } from '~/contexts/config'
import { trackLevel } from '~/utils/loudness'
import { crossfadeTarget } from '~/utils/crossfade'
import { neighborTracks } from '~/utils/tools'

let isConnected = true

const initService = async () => {
	TrackPlayer.registerPlaybackService(() => require('~/services/servicePlayback'))
}

const convertState = (state) => {
	if (state === State.Playing) return MyState.Playing
	else if (state === State.Paused) return MyState.Paused
	else if (state === State.Stopped || state === State.None) return MyState.Stopped
	else if (state === State.Buffering) return MyState.Loading
	else if (state === State.Ready) return MyState.Paused
	else if (state === State.Error) return MyState.Error
	else return MyState.Stopped
}

const TRANSIENT_STATES = [State.Loading, State.Buffering, State.Ready]

const setNormalization = enabled => {
	const bridge = NativeModules?.TrackPlayerModule
	if (bridge?.setNormalization) return bridge.setNormalization(enabled !== false).catch(() => {})
}

const initPlayer = async (songDispatch) => {
	global.songDispatch = songDispatch
	const song = await AsyncStorage.getItem('song')
		.then((song) => song ? JSON.parse(song) : null)
	try {
		await TrackPlayer.setupPlayer({
			minBuffer: 25,
			maxBuffer: 60,
			playBuffer: 0.7,
			backBuffer: 0,
		})
	} catch (error) {
		if (error?.code === 'android_cannot_setup_player_in_background') {
			logger.info('Player', 'Cannot setup player in background, waiting for the app to become active')
			return new Promise((resolve) => {
				const subscription = AppState.addEventListener('change', (state) => {
					if (state !== 'active') return
					subscription.remove()
					resolve(initPlayer(songDispatch))
				})
			})
		}
		if (error?.code !== 'player_already_initialized') logger.error('Player', error)
	}
	songDispatch({ type: 'init' })
	await TrackPlayer.updateOptions({
		android: {
			appKilledPlaybackBehavior: AppKilledPlaybackBehavior.StopPlaybackAndRemoveNotification,
			alwaysPauseOnInterruption: true,
		},
		capabilities: [
			Capability.Play,
			Capability.Pause,
			Capability.SkipToNext,
			Capability.SkipToPrevious,
			Capability.SeekTo
		],
		notificationCapabilities: [
			Capability.Play,
			Capability.Pause,
			Capability.SkipToNext,
			Capability.SkipToPrevious,
			Capability.SeekTo
		],
		progressUpdateEventInterval: 5,
		icon: require('~/../assets/icon.png')
	})
	await setNormalization(global.normalizeVolume)
	const activeTrack = await TrackPlayer.getActiveTrack()
	if (activeTrack && !activeId && global.config) rememberSource(activeTrack, global.config, loadToken)
	if (song) songDispatch({ type: 'restore', song: song, isSongLoad: activeTrack != null })
	TrackPlayer.setRepeatMode(RepeatMode.Off)
	const state = (await TrackPlayer.getPlaybackState()).state
	songDispatch({ type: 'setState', state: convertState(state) })
}

const useEvent = (song, songDispatch, _nextSong) => {
	const { crossfadeSeconds, repeatQueue, normalizeVolume } = useSettings()
	useEffect(() => {
		setNormalization(normalizeVolume)
	}, [normalizeVolume])
	const offline = useOfflineMode()
	useEffect(() => {
		refreshCrossfade(crossfadeSeconds, repeatQueue)
	}, [song.index, song.queue, song.actionEndOfSong, song.randomIndex, crossfadeSeconds, repeatQueue, offline])

	useTrackPlayerEvents(
		[
			Event.PlaybackState,
			Event.PlaybackActiveTrackChanged,
		],
		async (event) => {
			if (!isConnected) return
			if (event.type === Event.PlaybackState) {
				reportState(songDispatch, convertState(event.state), TRANSIENT_STATES.includes(event.state))
			} else if (event.type === Event.PlaybackActiveTrackChanged) {
				if (global.song.index != undefined && song.index != global.song.index) {
					songDispatch({ type: 'setIndex', index: global.song.index })
				}
			}
		})
}

const reload = async () => {
	if (!await recoverLocalTrack()) await TrackPlayer.retry()
}

export const isCallActive = async () => {
	const bridge = NativeModules?.TrackPlayerModule
	return bridge?.isCallActive ? bridge.isCallActive() : false
}

// A native call pause also revokes play requests waiting on storage or recovery.
let interruptedLoad = null

export const onCallPause = interrupted => {
	if (interrupted && isConnected) interruptedLoad = loadToken
	wantsPlayback = false
}

export const hasPendingCallResume = () => interruptedLoad !== null

export const resumeAfterCall = async () => {
	if (!isConnected || interruptedLoad !== loadToken) return
	const token = interruptedLoad
	if (await isCallActive() || interruptedLoad !== token || token !== loadToken || !isConnected) return
	interruptedLoad = null
	wantsPlayback = true
	await TrackPlayer.play()
}

const pauseSong = async () => {
	interruptedLoad = null
	wantsPlayback = false
	await TrackPlayer.pause()
}

const resumeSong = async () => {
	const token = loadToken
	wantsPlayback = true
	if (await isCallActive()) {
		if (token === loadToken) wantsPlayback = false
		return
	}
	if (wantsPlayback && token === loadToken) {
		interruptedLoad = null
		await TrackPlayer.play()
	}
}

const stopSong = async () => {
	invalidateLoad()
	await TrackPlayer.stop()
}

const getHeader = (headers, key) => {
	if (!headers || !key) return null
	const header = Object.keys(headers).find(h => h.toLowerCase() === key.toLowerCase())
	return header ? headers[header] : null
}

const releaseDownload = (id) => {
	global.songsDownloading = global.songsDownloading.filter(songId => songId !== id)
}

const returnFail = async (partUri, urlStream, id) => {
	releaseDownload(id)
	await FileSystem.deleteAsync(partUri, { idempotent: true }).catch(() => { })
	return urlStream
}

const downloadSong = async (urlStream, id) => {
	if (global.songsDownloading.indexOf(id) >= 0) return urlStream
	const local = await playablePath(id, global.streamFormat)
	if (local) return local
	if (global.offlineMode || global.songsDownloading.includes(id)) return urlStream
	const partUri = getTempPath(id, global.streamFormat)
	global.songsDownloading.push(id)

	try {
		const res = await FileSystem.downloadAsync(urlStream, partUri)
		const contentType = getHeader(res?.headers, 'content-type')
		const contentLength = parseInt(getHeader(res?.headers, 'content-length'), 10)
		const realSize = await FileSystem.getInfoAsync(partUri).then(info => info.size)

		if (res?.status !== 200) {
			logger.error('downloadSong', `Error downloading song, status not 200 (${res?.status})`)
			return await returnFail(partUri, urlStream, id)
		} else if (!contentType?.includes('audio')) {
			logger.error('downloadSong', `Error downloading song, content-type not audio (${contentType})`)
			return await returnFail(partUri, urlStream, id)
		} else if ((!isNaN(contentLength) && realSize !== contentLength) || realSize === 0) {
			logger.error('downloadSong', `Error downloading song, size mismatch (real: ${realSize} / content-length: ${contentLength})`)
			return await returnFail(partUri, urlStream, id)
		} else {
			const fileUri = await storeSong(partUri, id, global.streamFormat)
			releaseDownload(id)
			return fileUri
		}
	} catch (error) {
		logger.error('downloadSong', error)
		return await returnFail(partUri, urlStream, id)
	}
}

const downloadNextSong = async (queue, currentIndex) => {
	if (!global.isSongCaching || global.offlineMode) return
	if (!Array.isArray(queue) || !queue.length || currentIndex === undefined || currentIndex === null) return
	const song = { ...global.song, queue, index: currentIndex }
	const ahead = Math.max(1, Math.min(global.cacheNextSong, queue.length) - 1)
	for (const track of [...neighborTracks(song, ahead, 0), ...neighborTracks(song, 0, 1)]) {
		if (!track.isLiveStream && track.id.match(/^[a-zA-Z0-9-]*$/)) {
			await downloadSong(urlStream(global.config, track.id, global.streamFormat, global.maxBitRate), track.id)
		}
	}
}

const convertToTrack = async (track, config) => {
	const local = await playablePath(track.id, global.streamFormat)
	const { gain, dynamic } = trackLevel(track)
	const offline = global.offlineMode || config.offline
	return {
		...track,
		viciGain: gain,
		viciDynamic: dynamic,
		id: track.id,
		url: local || (offline ? getPathSong(track.id, global.streamFormat)
			: urlStream(config, track.id, global.streamFormat, global.maxBitRate)),
		artwork: urlCover(config, track),
		artist: track.artist,
		title: track.title,
		album: track.album,
		description: '',
		date: '',
		genre: '',
		rating: false,
		duration: track.duration,
		type: 'default',
		isLiveStream: track.type === 'radio',
	}
}

let loadToken = 0
let localTrack = null
let wantsPlayback = false

let activeId = null
let staged = null
let sequence = 0

const invalidateLoad = () => {
	interruptedLoad = null
	staged = null
	activeId = null
	localTrack = null
	return ++loadToken
}

const rememberSource = (track, config, token) => {
	activeId = track.id
	localTrack = /^(content|file):\/\//.test(track.url) && !track.isLiveStream &&
		/^[a-zA-Z0-9-]+$/.test(track.id) && config.url && config.query && !config.offline
		? { track, config, token } : null
}

// The native player owns the clock, including while the JS thread is asleep.
export const refreshCrossfade = (seconds = global.crossfadeSeconds, repeat = global.repeatQueue) => {
	const bridge = NativeModules?.TrackPlayerModule
	if ((!seconds && !staged) || !bridge?.prepareCrossfade) return
	const song = global.song
	const target = isConnected && activeId && song?.queue?.[song.index]?.id === activeId
		? crossfadeTarget(song, seconds, repeat) : null
	const config = global.config
	const offline = global.offlineMode
	if (staged && target && staged.index === target.index && staged.id === target.track.id &&
		staged.seconds === seconds && staged.offline === offline && staged.config === config) return
	if (staged) {
		staged = null
		bridge.prepareCrossfade(null, 0).catch(error => logger.warn('Crossfade', error))
	}
	if (!target || !config) return

	const pending = { index: target.index, id: target.track.id, config, offline, seconds, key: ++sequence }
	staged = pending
	return convertToTrack(target.track, config).then(track => {
		if (pending !== staged) return
		if (!track.url) {
			staged = null
			return
		}
		return bridge.prepareCrossfade({ ...track, viciTransition: pending.key }, seconds)
	}).catch(error => {
		if (pending === staged) staged = null
		logger.warn('Crossfade', error)
	})
}

export const acceptCrossfade = (track, dispatch) => {
	if (!track?.viciTransition || track.viciTransition !== staged?.key) return false
	const { index, config } = staged
	if (global.song?.queue?.[index]?.id !== track.id) return false
	const token = invalidateLoad()
	rememberSource(track, config, token)
	global.song = { ...global.song, index, songInfo: global.song.queue[index] }
	dispatch({ type: 'setIndex', index })
	return true
}

// A card can disappear after the file check. Replace only this load, once.
export const recoverLocalTrack = async () => {
	const current = localTrack
	if (!current || !isConnected || global.offlineMode || current.token !== loadToken) return false
	const { track, config, token } = current
	const active = await TrackPlayer.getActiveTrack()
	if (active?.id !== track.id || active.url !== track.url) return false
	const { position } = await TrackPlayer.getProgress().catch(() => ({ position: 0 }))
	if (current !== localTrack || token !== loadToken || global.offlineMode || !isConnected) return false
	localTrack = null
	logger.warn('Playback', 'Local audio is unreadable, switching to the server')
	staged = null
	await TrackPlayer.load({ ...track, viciTransition: null, url: urlStream(config, track.id, global.streamFormat, global.maxBitRate) })
	if (token === loadToken && position > 0) await TrackPlayer.seekTo(position)
	if (token === loadToken && wantsPlayback && !global.offlineMode && isConnected) await TrackPlayer.play()
	return true
}

const loadSong = async (config, queue, index, position = 0) => {
	const token = invalidateLoad()
	wantsPlayback = true
	const track = await convertToTrack(queue[index], config)
	if (token !== loadToken) return
	if (!track.url) {
		await TrackPlayer.stop()
		if (token === loadToken) global.songDispatch?.({ type: 'setState', state: MyState.Error })
		return
	}
	rememberSource(track, config, token)
	await TrackPlayer.load(track)
	if (token !== loadToken) return
	if (position > 0) await TrackPlayer.seekTo(position)
	if (token === loadToken && wantsPlayback) await TrackPlayer.play()
}

const setPosition = async (position) => {
	if (position < 0 || !position) position = 0
	if (position === Infinity) return

	await TrackPlayer.seekTo(position)
}

const setVolume = async (volume) => {
	if (volume > 1) volume = 1
	if (volume < 0) volume = 0
	await TrackPlayer.setVolume(volume)
}

const getVolume = () => {
	return TrackPlayer.getVolume()
}

const unloadSong = async () => { }
const updateVolume = () => { }
const useTime = () => {
	return useProgress(500)
}

const isVolumeSupported = () => {
	return false
}

const resetAudio = (songDispatch) => {
	invalidateLoad()
	songDispatch({ type: 'reset' })
	TrackPlayer.reset()
}

const saveState = async () => {
	const progress = await TrackPlayer.getProgress()
	const state = await TrackPlayer.getPlaybackState()
	return {
		position: progress.position || 0,
		isPlaying: state.state === State.Playing
	}
}

const connect = async (_device) => {
	isConnected = true
}

const disconnect = async (_device) => {
	await stopSong()
	isConnected = false
}

export default {
	initService,
	isCallActive,
	initPlayer,
	pauseSong,
	resumeSong,
	stopSong,
	setPosition,
	setVolume,
	getVolume,
	unloadSong,
	loadSong,
	updateVolume,
	updateTime: useTime,
	isVolumeSupported,
	reload,
	useEvent,
	resetAudio,
	saveState,
	downloadNextSong,
	downloadSong,
	connect,
	disconnect,
}
