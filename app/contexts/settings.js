import React from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import md5 from 'md5'
import { useTranslation } from 'react-i18next'

import { localeLang } from '~/i18next/utils'
import logger from '~/utils/logger'
import { CLIENT_NAME, withClientName } from '~/utils/url'

const SettingsContext = React.createContext()
const SetSettingsContext = React.createContext()
const SettingsReadyContext = React.createContext(false)

export const useSettings = () => React.useContext(SettingsContext)
export const useSetSettings = () => React.useContext(SetSettingsContext)
export const useSettingsReady = () => React.useContext(SettingsReadyContext)

export const SettingsProvider = ({ children }) => {
	const [settings, setSettings] = React.useState(defaultSettings)
	const [ready, setReady] = React.useState(false)
	const { i18n } = useTranslation()
	useGlobalSettings(settings)

	React.useEffect(() => {
		getSettings().then((data) => {
			setSettings(data)
			setReady(true)
		})
	}, [])

	const saveSettings = React.useCallback((newSettings) => {
		setSettings(newSettings)
		AsyncStorage.setItem('settings', JSON.stringify(newSettings))
			.catch((error) => {
				logger.error('Save settings', error)
			})
	}, [setSettings])

	React.useEffect(() => {
		const sysLang = localeLang()

		logger.info('i18n', `System language: ${sysLang || 'Not found'}, App language: ${settings.language || 'Not set'}`)
		i18n.changeLanguage(settings.language || sysLang || 'en')
			.catch(err => logger.error('i18n', err))
	}, [settings.language])

	return (
		<SetSettingsContext.Provider value={saveSettings}>
			<SettingsContext.Provider value={settings}>
				<SettingsReadyContext.Provider value={ready}>
					{children}
				</SettingsReadyContext.Provider>
			</SettingsContext.Provider>
		</SetSettingsContext.Provider>
	)
}

export const demoServers = [
	{
		name: 'Demo LMS',
		type: 'lms',
		url: 'https://lms-demo.poupon.dev',
		username: 'demo',
		query: `u=${encodeURI('demo')}&p=${encodeURI('7e5da62f-e4a2-f946-a790-9872352f82ae')}&v=1.16.1&c=${CLIENT_NAME}`
	},
	{
		name: 'Demo Ampache',
		type: 'ampache',
		url: 'https://demo.ampache.dev',
		username: 'demo',
		query: `u=${encodeURI('demo')}&t=${md5('demodemo' + 'aaaaaa')}&s=${'aaaaaa'}&v=1.16.1&c=${CLIENT_NAME}`
	}
]

export const defaultSettings = {
	isDesktop: false,
	servers: [
		{
			name: 'Demo',
			type: 'navidrome',
			url: 'https://demo.navidrome.org',
			username: 'demo',
			query: `u=${encodeURI('demo')}&t=${md5('demo' + 'aaaaaa')}&s=${'aaaaaa'}&v=1.16.1&c=${CLIENT_NAME}`
		},
	],
	tabSwipe: true,
	tabsOrder: [
		{ id: 'HomeStack', enable: true, swipe: true },
		{ id: 'SearchStack', enable: true, swipe: true },
		{ id: 'MixesStack', enable: true, swipe: true },
		{ id: 'PlaylistsStack', enable: true, swipe: true },
		{ id: 'SettingsStack', enable: true, swipe: true },
	],
	homeOrderV2: [
		{ id: 'week-activity', enable: false },
		{ id: 'last-queue', enable: false },
		{ id: 'favorited-artist', enable: true },
		{ id: 'genre', enable: false },
		{ id: 'radio', enable: false },
		{ id: 'pin-playlist', enable: false },
		{ id: 'favorited-album-star', enable: true },
		{ id: 'recently-added', enable: true },
		{ id: 'most-played', enable: true },
		{ id: 'recently-played', enable: true },
		{ id: 'random-album', enable: false },
		{ id: 'highest-album', enable: false },
	],
	listenBrainzUser: '',
	coda: { url: '', token: '' },
	sizeOfList: 15,
	scrollHelper: false,
	theme: 'vici',
	themePlayer: 'default',
	aut0iq: false,
	isSongCaching: false,
	cacheNextSong: 5,
	showCache: true,
	fullScreenPreview: 0,
	fullScreenVisualizer: false,
	saveQueue: false,
	streamFormat: 'raw',
	playOnHeadphonesConnect: false,
	maxBitRate: 0,
	playSeedFirst: false,
	normalizeVolume: true,
	crossfadeSeconds: 0,
	repeatQueue: true,
	reversePlaylist: false,
	orderPlaylist: 'title',
	previewFavorited: 3,
	language: null,
}

export const homeSections = [
	{
		icon: 'bar-chart',
		id: 'week-activity',
		title: 'Week Activity',
		type: 'listenbrainz',
		isShowAll: false,
		path: '',
		query: '',
		getInfo: () => { },
	},
	{
		icon: 'list',
		id: 'last-queue',
		title: 'Last queue',
		type: 'queue',
		isShowAll: false,
		path: 'getPlayQueue',
		query: '',
		getInfo: (json, setList) => setList(json?.playQueue),
	},
	{
		icon: 'user',
		id: 'favorited-artist',
		title: 'Favorited Artist',
		type: 'artist',
		isShowAll: true,
		path: 'getStarred2',
		query: '',
		getInfo: (json, setList) => setList(json?.starred2?.artist),
	},
	{
		icon: 'flask',
		id: 'genre',
		title: 'Genre',
		type: 'genre',
		isShowAll: false,
		path: 'getGenres',
		query: '',
		getInfo: (json, setList) => setList(json?.genres?.genre),
	},
	{
		icon: 'feed',
		id: 'radio',
		title: 'Radio',
		type: 'radio',
		isShowAll: false,
		path: 'getInternetRadioStations',
		query: '',
		getInfo: (json, setList) => setList(json?.internetRadioStations?.internetRadioStation),
	},
	{
		icon: 'book',
		id: 'pin-playlist',
		title: 'Pin Playlist',
		type: 'playlist',
		isShowAll: false,
		path: 'getPlaylists',
		query: '',
		getInfo: (json, setList) => setList(json?.playlists?.playlist?.filter((playlist) => playlist.comment?.includes(`#${global.config.username}-pin`))),
	},
	{
		icon: 'heart',
		id: 'favorited-album-star',
		title: 'Favorited',
		type: 'album_star',
		isShowAll: true,
		path: 'getStarred2',
		query: '',
		getInfo: (json, setList) => setList(json?.starred2?.album),
	},
	{
		id: 'recently-added',
		icon: 'plus',
		title: 'Recently Added',
		type: 'album',
		isShowAll: true,
		path: 'getAlbumList2',
		query: 'type=newest',
		getInfo: (json, setList) => setList(json?.albumList2?.album),
	},
	{
		id: 'most-played',
		icon: 'trophy',
		title: 'Most Played',
		type: 'album',
		isShowAll: true,
		path: 'getAlbumList2',
		query: 'type=frequent',
		getInfo: (json, setList) => setList(json?.albumList2?.album),
	},
	{
		id: 'recently-played',
		icon: 'play',
		title: 'Recently Played',
		type: 'album',
		isShowAll: true,
		path: 'getAlbumList2',
		query: 'type=recent',
		getInfo: (json, setList) => setList(json?.albumList2?.album),
	},
	{
		id: 'random-album',
		icon: 'random',
		title: 'Random',
		type: 'album',
		isShowAll: false,
		path: 'getAlbumList2',
		query: 'type=random',
		getInfo: (json, setList) => setList(json?.albumList2?.album),
	},
	{
		id: 'highest-album',
		icon: 'arrow-up',
		title: 'Highest',
		type: 'album',
		isShowAll: true,
		path: 'getAlbumList2',
		query: 'type=highest',
		getInfo: (json, setList) => setList(json?.albumList2?.album),
	},
]

export const tabSections = [
	{ id: 'HomeStack', label: 'tabs.Home', icon: 'home' },
	{ id: 'SearchStack', label: 'tabs.Search', icon: 'search' },
	{ id: 'MixesStack', label: 'tabs.Mixes', icon: 'magic' },
	{ id: 'PlaylistsStack', label: 'tabs.Playlists', icon: 'list-ul' },
	{ id: 'SettingsStack', label: 'tabs.Settings', icon: 'gear', lockSwipe: true },
]

const getSettings = async () => {
	const rawSettings = await AsyncStorage.getItem('settings')
	if (rawSettings === null) return JSON.parse(JSON.stringify(defaultSettings))
	try {
		const data = JSON.parse(rawSettings)
		if (data.homeOrderV2 && data?.homeOrderV2?.length !== defaultSettings.homeOrderV2.length) {
			defaultSettings.homeOrderV2.forEach((section) => {
				if (!data.homeOrderV2.some((s) => s.id === section.id)) {
					data.homeOrderV2.push({ ...section, enable: false })
				}
			})
		}
		if (Array.isArray(data.tabsOrder)) {
			data.tabsOrder = data.tabsOrder.filter((tab) => tabSections.some((section) => section.id === tab.id))
			tabSections.forEach((section) => {
				if (!data.tabsOrder.some((tab) => tab.id === section.id)) {
					const preset = defaultSettings.tabsOrder.find((tab) => tab.id === section.id)
					data.tabsOrder.push({ ...(preset || { id: section.id, enable: false, swipe: false }) })
				}
			})
			data.tabsOrder.forEach((tab) => {
				if (typeof tab.swipe !== 'boolean') tab.swipe = tab.enable
				if (tabSections.find((section) => section.id === tab.id)?.lockSwipe) tab.swipe = true
			})
		}
		if (Array.isArray(data.servers)) {
			data.servers = data.servers.map((server) => ({ ...server, query: withClientName(server.query) }))
		}
		return {
			...defaultSettings,
			...data,
			homeOrder: undefined,
		}
	} catch {
		return JSON.parse(JSON.stringify(defaultSettings))
	}
}

const useGlobalSettings = (settings) => {
	React.useEffect(() => {
		global.streamFormat = settings.streamFormat
	}, [settings.streamFormat])

	React.useEffect(() => {
		global.maxBitRate = settings.maxBitRate
	}, [settings.maxBitRate])

	React.useEffect(() => {
		global.cacheNextSong = settings.cacheNextSong
	}, [settings.cacheNextSong])

	React.useEffect(() => {
		global.isSongCaching = settings.isSongCaching
	}, [settings.isSongCaching])

	React.useEffect(() => {
		global.saveQueue = settings.saveQueue
	}, [settings.saveQueue])

	React.useEffect(() => {
		global.normalizeVolume = settings.normalizeVolume
	}, [settings.normalizeVolume])

	React.useEffect(() => {
		global.crossfadeSeconds = settings.crossfadeSeconds
	}, [settings.crossfadeSeconds])

	React.useEffect(() => {
		global.repeatQueue = settings.repeatQueue
	}, [settings.repeatQueue])
}