import React from 'react'
import { View, Pressable, StyleSheet, ActivityIndicator } from 'react-native'
import Icon from 'react-native-vector-icons/FontAwesome'
import { useTranslation } from 'react-i18next'

import Text from '~/components/Text'
import ImageError from '~/components/ImageError'
import { useTheme } from '~/contexts/theme'
import { useCoda } from '~/contexts/coda'
import { includesSong, release } from '~/utils/codaSelection'

export const Action = ({ label, onPress, primary, disabled, icon }) => {
	const theme = useTheme()
	const color = primary ? theme.innerTouch : theme.primaryTouch
	return (
		<Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
			style={({ pressed }) => [styles.action, { opacity: disabled ? .45 : pressed ? .7 : 1,
				backgroundColor: primary ? theme.primaryTouch : theme.secondaryBack }]}>
			{icon && <Icon name={icon} color={color} size={15} />}
			<Text style={{ color, fontSize: 14, fontWeight: 'bold', flexShrink: 1 }}>{label}</Text>
		</Pressable>
	)
}

export const Check = ({ checked, label, onPress, disabled }) => {
	const theme = useTheme()
	return (
		<Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked, disabled }}
			onPress={onPress} disabled={disabled} style={styles.check}>
			<Icon name={checked ? 'check-square' : 'square-o'} size={24}
				color={disabled ? theme.secondaryText : theme.primaryTouch} />
		</Pressable>
	)
}

export const jobLabel = (t, job) => {
	if (!job) return null
	if (job.status === 'queued') return t('In queue')
	if (job.status === 'downloading') return job.total ? `${job.done || 0} / ${job.total}` : t('Downloading')
	if (job.status === 'done') return t(job.subset ? 'Selected songs downloaded' : 'Downloaded')
	if (job.status === 'partial') return t('Partly downloaded')
	return t('Failed')
}

export const PickRow = ({ entry, onPress, review = false, details }) => {
	const { t } = useTranslation()
	const theme = useTheme()
	const { list, toggle, busy, jobs, open, progress } = useCoda()
	const { item, key, target } = entry
	const album = Boolean(target.album_id)
	const covered = !album && includesSong(list.get(`album:${item.album_id}`), item)
	const selected = list.get(key)
	const blocked = busy(key) || !!progress
	const edit = () => open('album', album ? item : { id: item.album_id, title: item.album, artist: item.artist, cover: item.cover })
	const rowAction = covered ? edit : onPress || (album ? edit : () => toggle(entry))
	const count = selected?.target.selection?.length
	const status = jobLabel(t, jobs[key]) || (count ? `${t('Selected')}: ${count}` : null)
	const secondary = details || [item.artist, album ? item.year : item.album,
		album && item.total ? `${t('Songs')}: ${item.total}` : null].filter(Boolean).join(' · ')
	return (
		<View style={styles.row}>
			<Pressable disabled={blocked} onPress={rowAction} style={styles.body}>
				<ImageError style={[styles.cover, { backgroundColor: theme.secondaryBack }]} source={{ uri: item.cover }} />
				<View style={{ flex: 1, gap: 2 }}>
					<Text numberOfLines={2} style={{ color: theme.primaryText, fontSize: 16 }}>{item.title}</Text>
					<Text numberOfLines={2} style={{ color: theme.secondaryText, fontSize: 13 }}>{secondary}</Text>
					{status && <Text style={{ color: theme.primaryTouch, fontSize: 12 }}>{status}</Text>}
				</View>
				{album && <Icon name="angle-right" color={theme.secondaryText} size={20} />}
			</Pressable>
			<Check label={item.title} checked={Boolean(selected || covered)} disabled={blocked}
				onPress={covered && !review ? edit : () => toggle(entry)} />
		</View>
	)
}

export const SelectionBar = ({ review = false }) => {
	const { t } = useTranslation()
	const theme = useTheme()
	const { enabled, list, open, clear, send, progress } = useCoda()
	if (!enabled || (!list.size && !progress)) return null
	return (
		<View style={[styles.bar, { borderColor: theme.tertiaryBack }]}>
			{progress ? <>
				<ActivityIndicator color={theme.primaryTouch} />
				<Text style={{ color: theme.primaryText }}>{t('Sending to Coda')} · {progress}</Text>
			</> : <>
				<Action icon={review ? 'times' : 'list'} label={review ? t('Deselect all') : `${t('Selected')}: ${list.size}`}
					onPress={review ? clear : () => open('selection')} />
				<Action primary icon="cloud-download" label={t('Download')} onPress={() => send()} />
			</>}
		</View>
	)
}

export const ArtistCoda = ({ name }) => {
	const { enabled, open } = useCoda()
	const { t } = useTranslation()
	if (!enabled || !name) return null
	return (
		<View style={{ marginTop: 16 }}>
			<View style={{ marginHorizontal: 20 }}>
				<Action icon="music" label={t('Discography in Coda')} onPress={() => open('artists', name)} />
			</View>
			<SelectionBar />
		</View>
	)
}

export const SelectReleases = ({ albums }) => {
	const { add, progress } = useCoda()
	const { t } = useTranslation()
	return <Action label={t('Select albums')} disabled={!!progress || !albums.length}
		onPress={() => add(albums.map(album => release(album)))} />
}

const styles = StyleSheet.create({
	action: { minHeight: 42, borderRadius: 16, flexDirection: 'row', alignItems: 'center',
		justifyContent: 'center', gap: 8, paddingVertical: 9, paddingHorizontal: 14, maxWidth: '100%' },
	check: { width: 44, height: 48, justifyContent: 'center', alignItems: 'center' },
	row: { marginLeft: 20, marginRight: 10, flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 5 },
	body: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
	cover: { width: 54, height: 54, borderRadius: 10 },
	bar: { paddingVertical: 10, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center',
		flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth },
})
