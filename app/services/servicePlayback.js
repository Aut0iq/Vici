import TrackPlayer, { Event, State } from "react-native-track-player"

import Player from "~/utils/player"
import { downloadNextSong } from "~/utils/player"
import { acceptCrossfade, onCallPause, resumeAfterCall, refreshCrossfade, recoverLocalTrack } from "~/utils/player/playerLocal"
import { songReducer } from "~/contexts/song"
import logger from "~/utils/logger"
import { onTrackStart, onPlayingChange, onTrackEnd } from "~/services/scrobbler"
import { remainingTracks } from "~/utils/tools"
import { savePosition } from "~/services/headphones"

let lockDownload = false
let shouldPlay = false
let pauseTimer = null
let focusGeneration = 0
let ducked = false
let savedVolume = 1
let subscriptions = []

const songDispatch = (action) => {
	if (global.songDispatch) global.songDispatch(action)
	else songReducer(global.song, action)
}

const STATE_NAMES = {
	[State.Paused]: 'paused',
	[State.Stopped]: 'stopped',
	[State.Ended]: 'ended',
	[State.Error]: 'error',
	[State.None]: 'idle',
}

const trackName = () => global.song?.songInfo?.title || global.song?.songInfo?.id || '?'

module.exports = async () => {
	subscriptions.forEach((subscription) => subscription.remove())
	subscriptions = []
	const on = (event, listener) => subscriptions.push(TrackPlayer.addEventListener(event, listener))

	on(Event.RemotePlay, () => Player.resumeSong())
	on(Event.RemotePause, () => {
		logger.info('Playback', `Paused from the notification, lock screen or headset: ${trackName()}`)
		Player.pauseSong()
	})
	on(Event.RemoteStop, () => {
		logger.info('Playback', `Stop from the notification or headset: ${trackName()}`)
		return Player.stopSong()
	})
	on(Event.RemoteNext, () => Player.nextSong(global.config, global.song, songDispatch))
	on(Event.RemotePrevious, () => Player.previousSong(global.config, global.song, songDispatch))
	on(Event.RemoteSeek, (event) => Player.setPosition(event.position))
	on(Event.RemoteDuck, async (event) => {
		const generation = ++focusGeneration
		clearTimeout(pauseTimer)
		pauseTimer = null
		if (event.callResumeReady) {
			await resumeAfterCall().catch(error => logger.warn('Playback', error.message))
			return
		}
		if (event.phoneCall) {
			// A generic focus gain may arrive before the call or route change ends.
			onCallPause(event.interruptedPlayback)
			shouldPlay = false
			if (ducked) {
				ducked = false
				await TrackPlayer.setVolume(savedVolume)
			}
			return
		}
		if (!event.paused) {
			if (!shouldPlay) return
			shouldPlay = false
			ducked = false
			await TrackPlayer.setVolume(savedVolume)
			if (generation === focusGeneration) Player.resumeSong()
			return
		}
		const { state } = await TrackPlayer.getPlaybackState()
		if (generation !== focusGeneration || state !== State.Playing) return
		logger.info('Playback', `Audio focus lost (${event.permanent ? 'permanently' : 'temporarily'}): ${trackName()}`)
		if (event.permanent) {
			shouldPlay = false
			Player.stopSong()
			return
		}
		if (!ducked) {
			const volume = await TrackPlayer.getVolume().catch(() => 1)
			if (generation !== focusGeneration) return
			savedVolume = volume
			ducked = true
		}
		TrackPlayer.setVolume(savedVolume * 0.5)
		shouldPlay = true
		pauseTimer = setTimeout(() => {
			pauseTimer = null
			if (generation !== focusGeneration) return
			logger.info('Playback', 'Paused: audio focus did not come back within 5 s')
			Player.pauseSong()
		}, 5000)
	})
	on(Event.PlaybackQueueEnded, (_event) => {
		if (!global.song?.queue?.length) return
		onTrackEnd(global.song.actionEndOfSong === 'repeat')
		if (global.song.actionEndOfSong === 'repeat') {
			Player.setPosition(0)
			Player.resumeSong()
		} else if (!global.repeatQueue && remainingTracks(global.song) <= 0) {
			logger.info('Playback', 'Stopped: the queue has ended and repeat is off')
			Player.stopSong()
		} else Player.nextSong(global.config, global.song, songDispatch)
	})
	on(Event.PlaybackActiveTrackChanged, async (event) => {
		if (acceptCrossfade(event.track, songDispatch)) onTrackEnd()
		if (!lockDownload && global.song?.queue?.length) {
			lockDownload = true
			downloadNextSong(global.song.queue, global.song.index)
				.then(() => {
					lockDownload = false
				})
				.catch((error) => {
					lockDownload = false
					logger.error('downloadNextSong', error)
				})
		}

		if (event.track) onTrackStart(event.track.id, event.track.duration)
	})
	let lastState = null
	on(Event.PlaybackState, ({ state }) => {
		onPlayingChange(state === State.Playing)
		if (state === State.Playing) refreshCrossfade()
		if (STATE_NAMES[state] && lastState === State.Playing) {
			const id = global.song?.songInfo?.id
			TrackPlayer.getProgress()
				.then(({ position }) => {
					logger.info('Playback', `Player ${STATE_NAMES[state]} at ${Math.round(position)} s: ${trackName()}`)
					if (state === State.Paused) savePosition(id, position)
				})
				.catch(() => logger.info('Playback', `Player ${STATE_NAMES[state]}: ${trackName()}`))
		}
		if (state !== State.Buffering && state !== State.Loading && state !== State.Ready) lastState = state
	})
	on(Event.PlaybackProgressUpdated, ({ position }) => {
		savePosition(global.song?.songInfo?.id, position)
		refreshCrossfade()
	})
	on(Event.PlaybackError, (error) => {
		logger.error('PlaybackError', error.code, error.message)
		recoverLocalTrack().catch(failure => logger.error('Playback', failure.message))
	})
}
