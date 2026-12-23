import React from 'react'
import { View, ScrollView, Pressable, Alert, StyleSheet, ActivityIndicator } from 'react-native'
import { useTranslation } from 'react-i18next'

import Text from '~/components/Text'
import { useTheme } from '~/contexts/theme'
import { useCoda, codaError } from '~/contexts/coda'
import { codaAlbum, codaArtists, codaSearch } from '~/utils/coda'
import { release, song } from '~/utils/codaSelection'
import ImageError from '~/components/ImageError'
import SectionTitle from '~/components/SectionTitle'
import { Action, Check, PickRow, SelectReleases, jobLabel } from './CodaControls'
import { secondToTime } from '~/utils/player'
import size from '~/styles/size'

const AlbumCard = ({ album }) => {
	const theme = useTheme()
	const { t } = useTranslation()
	const { list, busy, jobs, toggle, open, progress } = useCoda()
	const entry = release(album)
	const picked = list.get(entry.key)
	const blocked = busy(entry.key) || !!progress
	const count = picked?.target.selection?.length
	const status = jobLabel(t, jobs[entry.key]) || (count ? `${t('Selected')}: ${count}` : album.owned ? t('Partly downloaded') : '')
	return (
		<View style={{ width: size.image.large }}>
			<Pressable disabled={blocked} onPress={() => open('album', album)}>
				<ImageError style={[styles.cover, { backgroundColor: theme.secondaryBack }]} source={{ uri: album.cover }} />
				<Text numberOfLines={1} style={{ color: theme.primaryText, fontSize: 14 }}>{album.title}</Text>
				<Text numberOfLines={1} style={{ color: theme.secondaryText, fontSize: 14 }}>{album.artist}</Text>
			</Pressable>
			<View style={[styles.check, { backgroundColor: theme.primaryBack }]}>
				<Check label={album.title} disabled={blocked} checked={!!picked} onPress={() => toggle(entry)} />
			</View>
			{!!status && <Text numberOfLines={1} style={[styles.badge, { color: theme.primaryTouch, backgroundColor: theme.primaryBack }]}>
				{status}
			</Text>}
		</View>
	)
}

const CodaResults = ({ query }) => {
	const { t } = useTranslation()
	const theme = useTheme()
	const { enabled, coda, revision, open, send, add, progress } = useCoda()
	const [found, setFound] = React.useState(null)
	const [artists, setArtists] = React.useState([])
	const [error, setError] = React.useState(null)
	const search = query.trim()

	React.useEffect(() => {
		setArtists([])
		setFound(null)
	}, [enabled, search, coda])

	React.useEffect(() => {
		setError(null)
		if (!enabled || search.length < 2) return
		let closed = false
		async function find() {
			const results = await codaSearch(coda, search)
			if (closed) return
			const tracks = results.tracks.filter(track => !track.owned)
			// /find помечает весь альбом даже при совпадении одной песни или названия.
			const candidates = results.albums.filter(a => a.owned)
			const visible = new Map(results.albums.filter(a => !a.owned).map(a => [a.id, a]))
			const publish = checking => setFound({ checking, tracks, albums: results.albums.map(a => visible.get(a.id)).filter(Boolean) })
			publish(!!candidates.length)
			const check = async () => {
				while (!closed && candidates.length) {
					const album = candidates.shift()
					try {
						const { tracks, plan } = await codaAlbum(coda, album.id)
						if (!plan.unknown && tracks.length && tracks.every(row => row.state === 'dupe')) continue
						visible.set(album.id, { ...album, owned: !plan.unknown && tracks.some(row => row.state === 'dupe') })
					} catch {
						visible.set(album.id, { ...album, owned: false })
					}
					if (!closed) publish(true)
				}
			}
			if (candidates.length) {
				await Promise.all([check(), check()])
				if (!closed) publish(false)
			}
		}
		const timer = setTimeout(() => {
			codaArtists(coda, search).then(rows => { if (!closed) setArtists(rows) }).catch(() => {})
			find().catch(failure => { if (!closed) setError(codaError(failure)) })
		}, 700)
		return () => { closed = true; clearTimeout(timer) }
	}, [enabled, search, coda, revision])

	if (!enabled || search.length < 2) return null
	const albums = found?.albums || []
	const tracks = found?.tracks || []
	if (found && !found.checking && !albums.length && !tracks.length && !artists.length) return null

	const pressTrack = track => {
		const entry = song(track)
		Alert.alert(track.title, [track.artist, track.album].filter(Boolean).join(' · '), [
			{ text: t('Cancel'), style: 'cancel' },
			...(track.album_id ? [{ text: t('Choose album tracks'), onPress: () => open('album', {
				id: track.album_id, title: track.album, cover: track.cover, artist: track.artist,
			}) }] : []),
			{ text: t('Only this song'), onPress: () => send([entry]) },
		])
	}

	return <>
		<SectionTitle title={t('Not on the server yet')} />
		{!!artists.length && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
			{artists.map(artist => <Action key={artist.id} icon="music"
				label={`${artist.name} · ${t('Discography')}`} onPress={() => open('artist', artist)} />)}
		</ScrollView>}
		{error ? <Text style={{ color: theme.secondaryText, marginHorizontal: 20 }}>{`Coda: ${t(error)}`}</Text>
			: (!found || found.checking) && <View style={styles.actions}>
				<ActivityIndicator color={theme.primaryTouch} />
				<Text style={{ color: theme.secondaryText }}>{t('Searching in Coda…')}</Text>
			</View>}
		{!!(albums.length || tracks.length) && <View style={styles.actions}>
			{!!albums.length && !found.checking && <SelectReleases albums={albums} />}
			{!!tracks.length && <Action label={t('Select songs')} disabled={!!progress} onPress={() => add(tracks.map(song))} />}
		</View>}
		{!!albums.length && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
			{albums.map(album => <AlbumCard key={album.id} album={album} />)}
		</ScrollView>}
		{tracks.map(track => <PickRow key={track.id} entry={song(track)}
			details={[track.artist, secondToTime(track.duration)].filter(Boolean).join(' · ')}
			onPress={() => pressTrack(track)} />)}
	</>
}

const styles = StyleSheet.create({
	strip: { paddingHorizontal: 20, gap: 10 },
	actions: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 20, gap: 8, flexWrap: 'wrap' },
	cover: { width: size.image.large, height: size.image.large, marginBottom: 6, borderRadius: 18 },
	check: { position: 'absolute', top: 5, right: 5, borderRadius: 14, opacity: .94 },
	badge: { position: 'absolute', bottom: 52, left: 6, maxWidth: size.image.large - 12,
		paddingHorizontal: 7, paddingVertical: 3, borderRadius: 9, fontSize: 11 },
})

export default CodaResults
