import React from 'react'
import { View, Modal, FlatList, Pressable, ActivityIndicator, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import Icon from 'react-native-vector-icons/FontAwesome'

import { useTheme } from '~/contexts/theme'
import { useCoda, codaError } from '~/contexts/coda'
import { codaAlbum, codaArtists, codaReleases } from '~/utils/coda'
import { release, selectedKeys } from '~/utils/codaSelection'
import Text from '~/components/Text'
import ImageError from '~/components/ImageError'
import { Action, Check, PickRow, SelectionBar, SelectReleases } from './CodaControls'

const TrackPicker = ({ album }) => {
	const theme = useTheme()
	const { t } = useTranslation()
	const { list, save, send, back, progress, busy } = useCoda()
	const [keys, setKeys] = React.useState(() => selectedKeys(album, list))
	const disabled = !!progress || busy(`album:${album.id}`)
	const multi = album.tracks.some(track => track.disc > 1)
	const toggle = key => setKeys(prev => {
		const next = new Set(prev)
		if (next.has(key)) next.delete(key)
		else next.add(key)
		return next
	})
	const choose = rows => setKeys(new Set(rows.map(row => row.key)))
	const renderTrack = ({ item }) => {
		const why = item.state === 'dupe' ? [t(item.where ? 'Already in library' : 'Duplicate'), item.where].filter(Boolean).join(' · ')
			: item.state === 'live' ? t('Live version') : ''
		return (
			<View style={styles.row}>
				<Pressable disabled={disabled} onPress={() => toggle(item.key)} style={styles.body}>
					<Text style={{ color: theme.secondaryText, minWidth: 26 }}>{multi ? `${item.disc}.${item.nn}` : item.nn}</Text>
					<View style={{ flex: 1 }}>
						<Text style={{ fontSize: 16, color: keys.has(item.key) ? theme.primaryText : theme.secondaryText }}>{item.title}</Text>
						{!!why && <Text style={{ color: theme.secondaryText, fontSize: 13 }}>{why}</Text>}
					</View>
				</Pressable>
				<Check label={item.title} checked={keys.has(item.key)} disabled={disabled} onPress={() => toggle(item.key)} />
			</View>
		)
	}
	return <>
		<View style={styles.actions}>
			<Action label={t('All tracks')} disabled={disabled} onPress={() => choose(album.tracks)} />
			<Action label={t('Missing tracks')} disabled={disabled || album.plan.unknown} onPress={() => choose(album.tracks.filter(row => row.state === 'keep'))} />
			<Action label={t('Deselect all')} disabled={disabled} onPress={() => choose([])} />
		</View>
		{album.plan.unknown && <Text style={[styles.note, { color: theme.secondaryText }]}>{t('Could not check the library. Review the selection.')}</Text>}
		<FlatList data={album.tracks} renderItem={renderTrack} keyExtractor={row => row.key}
			ListEmptyComponent={<Text style={[styles.note, { color: theme.secondaryText }]}>{t('No results')}</Text>} />
		<View style={[styles.actions, { justifyContent: 'space-between' }]}>
			<Action label={keys.size ? t('Save selection') : t('Clear album selection')} disabled={disabled} onPress={() => { save(album, keys); back() }} />
			<Action primary icon="cloud-download" disabled={disabled || !keys.size}
				label={progress || `${t('Download')} · ${keys.size}`}
				onPress={() => {
					save(album, keys)
					send([release(album, [...keys])])
				}} />
		</View>
	</>
}

const Discography = ({ albums }) => {
	const { t } = useTranslation()
	const { add, progress } = useCoda()
	return <>
		<View style={styles.actions}>
			<SelectReleases albums={albums} />
			<Action label={t('Add new releases')} disabled={!!progress}
				onPress={() => add(albums.filter(a => !a.owned || a.progress?.done < a.progress?.raw).map(a => release(a)))} />
		</View>
		<FlatList data={albums} keyExtractor={album => String(album.id)} renderItem={({ item }) => {
			const p = item.progress
			const status = p && p.done < p.raw ? `${p.done} / ${p.raw}` : item.owned ? t('Already in library') : ''
			const details = [item.year, item.type, item.total ? `${t('Songs')}: ${item.total}` : null, status].filter(Boolean).join(' · ')
			return <PickRow entry={release(item)} details={details} />
		}} />
		<SelectionBar />
	</>
}

const Browser = ({ page }) => {
	const { t } = useTranslation()
	const theme = useTheme()
	const { coda, open, list } = useCoda()
	const [result, setResult] = React.useState(null)
	const [error, setError] = React.useState(null)
	const [attempt, retry] = React.useReducer(n => n + 1, 0)
	const { type, item } = page

	React.useEffect(() => {
		if (type === 'selection') return
		let closed = false
		async function load() {
			if (type === 'album') return { album: await codaAlbum(coda, item.id) }
			if (type === 'artist') return { albums: await codaReleases(coda, item) }
			const artists = await codaArtists(coda, item)
			const matches = artists.filter(a => a.name.trim().toLowerCase() === item.trim().toLowerCase())
			if (matches.length === 1) return { albums: await codaReleases(coda, matches[0]) }
			return { artists }
		}
		setError(null)
		load().then(data => { if (!closed) setResult(data) })
			.catch(err => { if (!closed) setError(codaError(err)) })
		return () => { closed = true }
	}, [coda, type, item, attempt])

	const empty = <Text style={[styles.note, { color: theme.secondaryText }]}>{t('No results')}</Text>
	if (type === 'selection') return <>
		<FlatList data={[...list.values()]} keyExtractor={entry => entry.key}
			ListEmptyComponent={empty} renderItem={({ item }) => <PickRow entry={item} review />} />
		<SelectionBar review />
	</>
	if (error) return <View style={styles.note}>
		<Text style={{ color: theme.secondaryText }}>{t(error)}</Text>
		<Action label={t('Try again')} onPress={retry} />
	</View>
	if (!result) return <ActivityIndicator style={styles.note} color={theme.primaryTouch} />
	if (result.album) return <TrackPicker album={result.album} />
	if (result.albums) return result.albums.length ? <Discography albums={result.albums} /> : empty
	return <FlatList data={result.artists} keyExtractor={artist => String(artist.id)}
		ListEmptyComponent={empty} renderItem={({ item }) => (
			<Pressable style={styles.row} onPress={() => open('artist', item)}>
				<ImageError style={{ width: 52, height: 52, borderRadius: 26 }} source={{ uri: item.picture }} />
				<Text style={{ flex: 1, color: theme.primaryText, fontSize: 16 }}>{item.name}</Text>
				<Icon name="angle-right" color={theme.primaryTouch} size={22} />
			</Pressable>
		)} />
}

const CodaPicker = () => {
	const theme = useTheme()
	const insets = useSafeAreaInsets()
	const { t } = useTranslation()
	const { enabled, pages, back, close, list } = useCoda()
	const page = pages[pages.length - 1]
	if (!enabled || !page) return null
	const { type, item } = page
	const title = type === 'selection' ? `${t('Selected')}: ${list.size}`
		: type === 'artists' ? item : item.title || item.name
	return (
		<Modal visible animationType="slide" onRequestClose={back} statusBarTranslucent>
			<View style={{ flex: 1, backgroundColor: theme.primaryBack, paddingTop: insets.top,
				paddingBottom: Math.max(insets.bottom, 12), paddingLeft: insets.left, paddingRight: insets.right }}>
				<View style={styles.header}>
					<Pressable style={styles.icon} onPress={back} accessibilityLabel={t('Back')}>
						<Icon name="angle-left" size={30} color={theme.primaryTouch} />
					</Pressable>
					<View style={{ flex: 1 }}>
						<Text style={{ color: theme.secondaryText, fontSize: 13 }}>{['Coda', item?.artist].filter(Boolean).join(' · ')}</Text>
						<Text numberOfLines={2} style={{ color: theme.primaryText, fontWeight: 'bold', fontSize: 20 }}>{title}</Text>
					</View>
					<Pressable style={styles.icon} onPress={close} accessibilityLabel={t('Close')}>
						<Icon name="times" size={22} color={theme.primaryTouch} />
					</Pressable>
				</View>
				{pages.map((current, index) => (
					<View key={index} style={{ flex: 1, display: current === page ? 'flex' : 'none' }}>
						<Browser page={current} />
					</View>
				))}
			</View>
		</Modal>
	)
}

const styles = StyleSheet.create({
	header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 12 },
	icon: { width: 46, height: 46, justifyContent: 'center', alignItems: 'center' },
	note: { margin: 20, gap: 12, textAlign: 'center' },
	row: { marginLeft: 20, marginRight: 10, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: 12 },
	body: { flexDirection: 'row', flex: 1, gap: 10, alignItems: 'center', minHeight: 46 },
	actions: { paddingVertical: 12, paddingHorizontal: 16, flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
})

export default CodaPicker
