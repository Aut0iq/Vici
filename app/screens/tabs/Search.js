import React from 'react'
import { View, ScrollView, Pressable, StyleSheet, ActivityIndicator } from 'react-native'
import Text, { TextInput } from '~/components/Text'
import { useNavigation } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Icon from 'react-native-vector-icons/FontAwesome'

import { useConfig } from '~/contexts/config'
import { getApiNetworkFirst, useCachedAndApi } from '~/utils/api'
import { findPlaylists } from '~/utils/playlists'
import PlaylistItem from '~/components/item/PlaylistItem'
import VerticalPlaylist from '~/components/lists/VerticalPlaylist'
import Header from '~/components/Header'
import { useSettings } from '~/contexts/settings'
import { useTheme } from '~/contexts/theme'
import HorizontalAlbums from '~/components/lists/HorizontalAlbums'
import HorizontalArtists from '~/components/lists/HorizontalArtists'
import mainStyles from '~/styles/main'
import SongsList from '~/components/lists/SongsList'
import HistoryItem from '~/components/item/HistoryItem'
import size from '~/styles/size'
import SectionTitle from '~/components/SectionTitle'
import CodaResults from '~/components/CodaResults'
import { SelectionBar } from '~/components/CodaControls'
import { useCoda } from '~/contexts/coda'
import ScreenBackground from '~/components/ScreenBackground'

const STATES = {
	INIT: 'init',
	TYPING: 'typing',
	LOADING: 'loading',
	LOADED: 'loaded',
	API_ERROR: 'api_error',
	NETWORK_ERROR: 'network_error',
}

const usePlaylistMatches = query => {
	const [playlists, refresh] = useCachedAndApi([], 'getPlaylists', null, (json, setData) => {
		setData(json?.playlists?.playlist || [])
	})
	const matches = React.useMemo(() => findPlaylists(playlists, query), [playlists, query])
	return [matches, refresh]
}

export const PlaylistMatches = ({ route }) => {
	const { t } = useTranslation()
	const [matches, refresh] = usePlaylistMatches(route.params.query)
	return <VerticalPlaylist playlists={matches} onRefresh={refresh}
		header={<Header title={`${t('Playlists')} · ${matches.length}`} marginBottom={8} />} />
}

const SearchResult = ({ state, query, results, history, setHistory, setQuery, addHistory, hasPlaylists }) => {
	const { t } = useTranslation()
	const theme = useTheme()
	const navigation = useNavigation()

	const delItemHistory = async (index) => {
		const hist = [...history]
		hist.splice(index, 1)
		setHistory(hist)
		await AsyncStorage.setItem('search.history', JSON.stringify(hist))
	}

	if (query.length === 0 || state === STATES.INIT) return (
		<>
			<View style={{
				display: 'flex',
				marginHorizontal: 20,
				flexDirection: 'row',
				alignItems: 'center',
				gap: 10,
			}}>
				<Pressable
					style={styles.explorer(theme)}
					onPress={() => {
						navigation.navigate('ArtistExplorer')
					}}>
					<Text numberOfLines={1} style={{
						color: theme.primaryText,
						fontSize: size.text.large,
						fontWeight: 'bold',
					}}>{t('Artists')}</Text>
				</Pressable>
				<Pressable
					style={styles.explorer(theme)}
					onPress={() => {
						navigation.navigate('AlbumExplorer')
					}}>
					<Text numberOfLines={1} style={{
						color: theme.primaryText,
						fontSize: size.text.large,
						fontWeight: 'bold',
					}}>{t('Albums')}</Text>
				</Pressable>
				<Pressable
					style={styles.explorer(theme)}
					onPress={() => {
						navigation.navigate('SongExplorer')
					}}>
					<Text numberOfLines={1} style={{
						color: theme.primaryText,
						fontSize: size.text.large,
						fontWeight: 'bold',
					}}>{t('Songs')}</Text>
				</Pressable>
			</View>
			{
				history.length === 0 ? null : (
					<>
						<Text style={[mainStyles.titleSection(theme), { fontSize: size.text.large, marginTop: 10, marginBottom: 3 }]}>{t('History')}</Text>
						{
							history.map((item, index) => (
								<HistoryItem key={index} itemHist={item} index={index} setQuery={setQuery} delItemHistory={delItemHistory} />
							))
						}
					</>
				)}
		</>
	)
	else if (state === STATES.LOADING) {
		return (
			<ActivityIndicator size={'large'} color={theme.primaryTouch} />
		)
	}
	else if (state === STATES.LOADED) {
		if (!results?.artist?.length && !results?.album?.length && !results?.song?.length) return hasPlaylists ? null : (
			<>
				<Text style={{
					margin: 20,
					color: theme.secondaryText,
					fontSize: size.text.large,
					textAlign: 'center',
				}}>{t('No results')}</Text>
			</>
		)
		else if (results) return (
			<>
				{
					!!results.artist?.length &&
					<>
						<SectionTitle
							title={t('Artists')}
							onPress={() => navigation.navigate('SearchMore', { type: 'artist', query, items: results.artist })}
							button={results.artist.length === 20}
						/>
						<HorizontalArtists artists={results.artist} onPress={(item) => addHistory({ ...item, mediaType: 'artist' })} />
					</>
				}
				{
					!!results.album?.length &&
					<>
						<SectionTitle
							title={t('Albums')}
							onPress={() => navigation.navigate('SearchMore', { type: 'album', query, items: results.album })}
							button={results.album.length === 20}
						/>
						<HorizontalAlbums albums={results.album} onPress={(item) => addHistory({ ...item, mediaType: 'album' })} />
					</>
				}
				{
					!!results.song?.length &&
					<>
						<SectionTitle
							title={t('Songs')}
							onPress={() => navigation.navigate('SearchMore', { type: 'song', query, items: results.song })}
							button={results.song.length === 20}
						/>
						<SongsList songs={results.song} onPress={(item) => {
							addHistory({ ...item, mediaType: 'song' })
							return true
						}} />
					</>
				}
			</>)
	} else if (state === STATES.API_ERROR) return (
		<Text style={{
			margin: 20,
			color: theme.secondaryText,
			fontSize: size.text.large,
			textAlign: 'center',
		}}>{t('API Error')}</Text>
	)
	else if (state === STATES.NETWORK_ERROR) return (
		<Text style={{
			margin: 20,
			color: theme.secondaryText,
			fontSize: size.text.large,
			textAlign: 'center',
		}}>{t('Network Error')}</Text>
	)
	return null
}

const Search = () => {
	const { t } = useTranslation()
	const navigation = useNavigation()
	const insets = useSafeAreaInsets()
	const config = useConfig()
	const settings = useSettings()
	const theme = useTheme()
	const [history, setHistory] = React.useState([])
	const [query, setQuery] = React.useState('')
	const [matches] = usePlaylistMatches(query)
	const [results, setResults] = React.useState()
	const [state, setState] = React.useState(STATES.INIT)
	const loadedQuery = React.useRef(null)
	const { revision } = useCoda()

	React.useEffect(() => {
		AsyncStorage.getItem('search.history')
			.then((hist) => {
				if (hist) setHistory(previous => previous.length ? previous : JSON.parse(hist))
			})
	}, [])

	React.useEffect(() => {
		if (query.length < 2) {
			loadedQuery.current = null
			setState(query ? STATES.TYPING : STATES.INIT)
			return
		}
		let closed = false
		const refreshing = loadedQuery.current === query
		if (!refreshing) {
			loadedQuery.current = null
			setState(STATES.TYPING)
		}
		const timer = setTimeout(() => {
			if (!refreshing) setState(STATES.LOADING)
			getApiNetworkFirst(config, 'search3', { query })
				.then(json => {
					if (closed) return
					loadedQuery.current = query
					setState(STATES.LOADED)
					setResults(json?.searchResult3)
				})
				.catch(err => {
					if (closed || refreshing) return
					setState(err.isApiError ? STATES.API_ERROR : STATES.NETWORK_ERROR)
					setResults(undefined)
				})
		}, refreshing ? 0 : 500)
		return () => { closed = true; clearTimeout(timer) }
	}, [config, query, revision])

	const addHistory = async (query) => {
		let hist = []
		if (typeof query === 'string') {
			if (!query || !query.length || history.includes(query)) return
		} else if (typeof query === 'object') {
			if (!query || history.includes(query)) return
		} else return
		const previous = query.mediaType === 'playlist'
			? history.filter(item => item.mediaType !== 'playlist' || item.id !== query.id)
			: history
		hist = [query, ...previous]
		setHistory(hist)
		await AsyncStorage.setItem('search.history', JSON.stringify(hist))
	}

	return (
		<ScreenBackground>
		<View style={[
			{ flex: 1 },
			mainStyles.contentMainContainer(insets), {
				paddingBottom: 0,
			}]}>
			<Text style={mainStyles.mainTitle(theme)}>{t('Search')}</Text>
			<View style={[mainStyles.stdVerticalMargin, { marginBottom: 20, flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
				<TextInput
					style={{
						flex: 1,
						color: theme.primaryText,
						fontSize: size.text.large,
						textAlign: 'left',
						padding: 8,
						paddingStart: 42,
						borderRadius: 16,
						backgroundColor: theme.glass || theme.secondaryBack,
						borderWidth: theme.glass ? 1 : 0,
						borderColor: theme.glassEdge,
						borderTopColor: theme.glassHighlight,
						outline: 'none',
					}}
					placeholder={t("Search")}
					placeholderTextColor={theme.secondaryText}
					value={query}
					autoCapitalize='none'
					onChangeText={(query) => setQuery(query)}
					autoFocus={settings?.isDesktop}
				/>
				{
					query.length ?
						<Pressable
							onPress={() => { addHistory(query); setQuery(''); setResults(undefined) }}
							style={({ pressed }) => ([mainStyles.opacity({ pressed }), { justifyContent: 'center' }])}>
							<Text size={size.icon.tiny} style={{ color: theme.primaryTouch }}>{t('Clear')}</Text>
						</Pressable> : null
				}
				<Icon name="search" size={size.icon.tiny} color={theme.secondaryText} style={{ position: 'absolute', left: 0, lineHeight: 20, paddingVertical: 11.5, paddingHorizontal: 12 }} />
			</View>
			<SelectionBar />
			<ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} vertical={true} style={{ flex: 1 }} contentContainerStyle={{ flexDirection: 'column', paddingBottom: insets.bottom + 180, gap: 10 }}>
				{!!matches.length && <>
					<SectionTitle title={`${t('Playlists')} · ${matches.length}`} button={matches.length > 3}
						onPress={() => navigation.navigate('PlaylistMatches', { query })} />
					<View style={mainStyles.stdVerticalMargin}>
						{matches.slice(0, 3).map(playlist => (
							<PlaylistItem key={playlist.id} playlist={playlist}
								onPress={item => addHistory({ ...item, mediaType: 'playlist' })} />
						))}
					</View>
				</>}
				<SearchResult
					hasPlaylists={matches.length > 0}
					state={state}
					query={query}
					results={results}
					history={history}
					setHistory={setHistory}
					setQuery={setQuery}
					addHistory={addHistory}
				/>
				<CodaResults query={query} />
			</ScrollView>
		</View>
		</ScreenBackground>
	)
}

const styles = StyleSheet.create({
	explorer: theme => ({
		flex: 1,
		paddingHorizontal: 10,
		paddingVertical: 15,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		borderRadius: 18,
		backgroundColor: theme.glass || theme.secondaryBack,
		borderWidth: theme.glass ? 1 : 0,
		borderColor: theme.glassEdge,
		borderTopColor: theme.glassHighlight,
		maxWidth: 400,
	}),
})

export default Search
