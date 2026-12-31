import React from 'react'
import { View, StyleSheet, ScrollView, Pressable, ActivityIndicator, Share, Platform, Keyboard, Switch } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Icon from 'react-native-vector-icons/FontAwesome'

import Text, { TextInput } from '~/components/Text'
import { ReviewCover } from '~/components/ReviewCover'
import { useConfig } from '~/contexts/config'
import { useSettings } from '~/contexts/settings'
import { getUrl } from '~/utils/api'
import { loadNavidromeReview, loadReview } from '~/utils/yearSources'
import { reviewScope, reviewYear } from '~/utils/reviewArchive'
import { disableAnnual, enableAnnual, getReview, isAnnual, readPassword, saveReview, subscribeReviews } from '~/services/annualReviews'
import mainStyles from '~/styles/main'

const gold = '#ffcb79'
const cream = '#fff2df'
const peak = values => values.indexOf(Math.max(...values))
const pad = n => String(n).padStart(2, '0')
const trackTitle = item => [item?.subtitle, item?.name].filter(Boolean).join(' — ')
const length = seconds => Math.floor(seconds / 60) + ':' + pad(Math.floor(seconds % 60))
const useLabels = () => {
	const { t } = useTranslation()
	return (key, vars) => t('yearReview.' + key, vars)
}

const Button = ({ onPress, label, selected, disabled, style, children }) => (
	<Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected, disabled }}
		onPress={onPress} disabled={disabled}
		style={({ pressed }) => [s.button, style, selected && s.selected, (disabled || pressed) && s.dim]}>
		{children || <Text style={[s.action, selected && s.ink]}>{label}</Text>}
	</Pressable>
)

const Stat = ({ label, value }) => (
	<View style={s.stat}>
		<Text adjustsFontSizeToFit numberOfLines={1} style={s.value}>{value}</Text>
		<Text style={s.note}>{label}</Text>
	</View>
)

const Calendar = ({ data, date, locale }) => {
	const t = useLabels()
	const counts = data.months.map(m => m.count)
	const [index, setIndex] = React.useState(() => peak(counts))
	const month = data.months[index]
	const hour = peak(data.hours)
	const share = count => Math.round(count / data.total * 100) + '%'
	const dayLabel = new Intl.DateTimeFormat(locale, { weekday: 'short' })
	const monthLabel = new Intl.DateTimeFormat(locale, { month: 'long' })
	const label = i => monthLabel.format(new Date(data.year, i, 1))
	return (
		<>
			<View style={s.panel}>
				<Text style={s.heading}>{t('months')}</Text>
				<View style={s.bars}>
					{counts.map((count, i) => (
						<Pressable key={i} style={s.column} onPress={() => setIndex(i)}
							accessibilityRole="button" accessibilityLabel={label(i) + ' · ' + count} accessibilityState={{ selected: i === index }}>
							<View style={[s.bar, { height: Math.max(2, 102 * count / Math.max(...counts)), backgroundColor: i === index ? gold : '#c85865' }]} />
							<Text style={[s.note, index === i && s.accent]}>{label(i).slice(0, 1).toUpperCase()}</Text>
						</Pressable>
					))}
				</View>
				<Text style={s.action}>{label(index)}  ·  {month.count}</Text>
				{month.artist && <Text style={s.note}>{month.artist.name}  ·  {month.artist.count}</Text>}
			</View>
			<View style={s.panel}>
				<Text style={s.heading}>{t('rhythm')}</Text>
				<View style={s.bars}>
					{data.weekdays.map((count, i) => (
						<View key={i} style={s.column}>
							<Text numberOfLines={1} adjustsFontSizeToFit style={s.note}>{count}</Text>
							<View style={[s.bar, { height: Math.max(2, 60 * count / Math.max(...data.weekdays)), backgroundColor: peak(data.weekdays) === i ? gold : '#c85865' }]} />
							<Text style={s.note}>{dayLabel.format(new Date(2024, 0, 1 + i))}</Text>
						</View>
					))}
				</View>
				<View style={s.grid}>
					<Stat value={date(data.recordDay, true) + ' · ' + data.record} label={t('record')} />
					<Stat value={pad(hour) + ':00'} label={t('peak')} />
					<Stat value={share(data.weekdays[5] + data.weekdays[6])} label={t('weekend')} />
					<Stat value={share(data.hours.slice(0, 6).reduce((a, b) => a + b, 0))} label={t('night')} />
				</View>
			</View>
		</>
	)
}

const Rankings = ({ data }) => {
	const t = useLabels()
	const categories = Object.keys(data.rankings)
	const [current, setCurrent] = React.useState(categories[0])
	if (!current) return null
	return (
		<View style={s.panel}>
			<Text style={s.heading}>{t('leaders')}</Text>
			<View style={s.wrap}>
				{categories.map(key => <Button key={key} selected={key === current} onPress={() => setCurrent(key)} label={t(key)} />)}
			</View>
			<Text style={s.note}>{t(current === 'lifetime' ? 'lifetimeNote' : data.server ? 'byTracks' : 'byListens')}</Text>
			{data.rankings[current].map((item, i) => (
				<View key={i} style={s.entry}>
					<Text style={s.index}>{pad(i + 1)}</Text>
					<View style={s.grow}>
						<Text style={s.action} numberOfLines={2}>{item.name}</Text>
						{!!item.subtitle && <Text style={s.note} numberOfLines={1}>{item.subtitle}</Text>}
					</View>
					<Text style={s.accent}>{item.count}</Text>
				</View>
			))}
		</View>
	)
}

const Results = ({ data }) => {
	const t = useLabels()
	const { i18n } = useTranslation()
	const locale = i18n.language?.split(/[-_]/)[0].slice(0, 2) || 'en'
	const [shareError, setShareError] = React.useState(false)
	const date = (at, utc = false) => new Date(at).toLocaleDateString(locale, {
		day: 'numeric', month: 'short', ...(utc ? { timeZone: 'UTC' } : {}),
	})
	const minutes = Math.round(data.duration / 60)
	const duration = Math.floor(minutes / 60) + ' ' + t('hours') + ' ' + minutes % 60 + ' ' + t('minutes')
	const unit = t(data.server ? 'lastPlays' : 'total')
	const share = async () => {
		const message = [
			'VICI  /  ' + t('title') + ' ' + data.year + '  ·  ' + (data.server || data.source === 'navidrome' ? 'Navidrome' : 'ListenBrainz'),
			unit + ' — ' + data.total,
			t('active') + ' — ' + data.active,
			t('artists') + ' — ' + data.artists,
			...['artists', 'tracks', 'albums'].map((key, index) => {
				const leader = data.rankings[key]?.[0]
				return leader && t(['artist', 'song', 'album'][index]) + ' — ' + trackTitle(leader)
			}),
			data.server && t('serverNote'),
		].filter(Boolean).join('\n')
		try {
			setShareError(false)
			if (Platform.OS === 'web') await navigator.share({ text: message })
			else await Share.share({ message })
		} catch (error) {
			if (error.name !== 'AbortError') setShareError(true)
		}
	}
	return (
		<>
			<View style={s.panel}>
				<Text style={s.note}>{unit}</Text>
				<Text style={s.big}>{data.total.toLocaleString(locale)}</Text>
				<View style={s.grid}>
					{!data.server && <Stat value={data.tracks} label={t('tracks')} />}
					<Stat value={data.artists} label={t('artists')} />
					{!!data.albums && <Stat value={data.albums} label={t('albums')} />}
					{!!data.genres && <Stat value={data.genres} label={t('genres')} />}
					<Stat value={data.active} label={t('active')} />
					<Stat value={data.bestStreak} label={t('streak')} />
					{!data.server && <Stat value={data.singles} label={t('singles')} />}
					{data.server ? <Stat value={data.favorites} label={t('favorites')} /> : <Stat value={data.repeats} label={t('repeats')} />}
				</View>
				{!!data.timed && <View style={s.divider}>
					<Text style={s.note}>{t('time')}</Text>
					<Text style={s.value}>{duration}</Text>
					<Text style={s.note}>{t('coverage', { n: data.timed, total: data.total })}</Text>
				</View>}
			</View>
			<Rankings data={data} />
			<Calendar data={data} date={date} locale={locale} />
			<View style={s.panel}>
				<Text style={s.heading}>{t('timeline')}</Text>
				{data.constant?.count > 1 && <View style={s.divider}>
					<Text style={s.note}>{t('constant')}  ·  {t('monthCount', { n: data.constant.count })}</Text>
					<Text style={s.action}>{data.constant.name}</Text>
				</View>}
				{['first', 'last', 'longest', 'mostInOneDay'].map(key => {
					const item = data[key]
					if (!item?.name) return null
					return <View style={s.divider} key={key}>
						<Text style={s.note}>{t(key)}  ·  {key === 'longest' ? length(item.duration) : date(item.at)}{item.count ? '  × ' + item.count : ''}</Text>
						<Text style={s.action}>{trackTitle(item)}</Text>
					</View>
				})}
			</View>
			{(Platform.OS !== 'web' || typeof navigator.share === 'function') && <Button selected label={t('share')} onPress={share} />}
			{shareError && <Text style={s.note}>{t('shareError')}</Text>}
		</>
	)
}

const YearReview = ({ navigation }) => {
	const { t: translate } = useTranslation()
	const insets = useSafeAreaInsets()
	const t = useLabels()
	const config = useConfig()
	const settings = useSettings()
	const now = new Date().getFullYear()
	const [year, setYear] = React.useState(reviewYear)
	const [user, setUser] = React.useState(settings.listenBrainzUser || '')
	const [server, setServer] = React.useState(Boolean(config?.query) && (!user.trim() || config.type === 'navidrome'))
	const [summary, setSummary] = React.useState(false)
	const [password, setPassword] = React.useState('')
	const [remember, setRemember] = React.useState(false)
	const [enabled, setEnabled] = React.useState(false)
	const [progress, setProgress] = React.useState(null)
	const [error, setError] = React.useState('')
	const [data, setData] = React.useState(null)
	const task = React.useRef(null)
	const busy = progress !== null
	const exact = server && !summary
	const scope = server ? (config?.username && !summary ? reviewScope(config) : null)
		: user.trim() ? reviewScope(null, user) : null
	const blocked = config?.offline ? 'offline' : server && (!config?.query || !config?.url || !config?.username) ? 'connect' : ''

	React.useEffect(() => {
		setPassword('')
		setEnabled(false)
		setRemember(false)
		if (!exact || !scope || Platform.OS === 'web') return
		let active = true
		isAnnual(scope).then(value => {
			if (active) setEnabled(value)
		}).catch(() => { if (active) setError('storageFailed') })
		return () => { active = false }
	}, [scope, exact])

	React.useEffect(() => {
		let active = true
		setError('')
		setData(null)
		setProgress(null)
		if (scope) getReview(scope, year).then(saved => {
			if (active && !task.current) setData(saved)
		}).catch(() => { if (active) setError('storageFailed') })
		const unsubscribe = subscribeReviews((key, saved) => {
			if (key === scope && saved.year === year) setData(saved)
		})
		return () => {
			active = false
			unsubscribe()
			task.current?.abort()
			task.current = null
		}
	}, [year, scope, config?.offline, config?.query, config?.url, server, summary])

	const forget = async () => {
		try {
			await disableAnnual(scope)
			setRemember(false)
			setEnabled(false)
		} catch {
			setError('storageFailed')
		}
	}

	const collect = async () => {
		Keyboard.dismiss()
		task.current?.abort()
		const controller = new AbortController()
		const started = new Date()
		task.current = controller
		setError('')
		setProgress({ n: 0 })
		const progress = (n, done, total) => {
			if (!controller.signal.aborted) setProgress({ n, done, total })
		}
		try {
			const options = { year, signal: controller.signal, progress }
			const secret = exact && enabled ? await readPassword(scope) : password
			const result = exact
				? await loadNavidromeReview({ ...options, config, password: secret })
				: await loadReview({ ...options, user, serverUrl: server ? query => getUrl(config, 'search3', query) : null })
			if (controller.signal.aborted) return
			setData(result)
			setPassword('')
			try {
				if (exact && remember && !enabled) {
					await enableAnnual(scope, secret)
					if (!controller.signal.aborted) setEnabled(true)
				}
				if (scope) await saveReview(scope, result, started)
			} catch {
				if (!controller.signal.aborted) setError('storageFailed')
			}
		} catch (e) {
			if (controller.signal.aborted) return
			const known = ['unknownUser', 'noProgress', 'rateLimit', 'loginFailed', 'historyUnsupported', 'historyChanged']
			setError(known.includes(e.message) ? e.message : 'unavailable')
			if (e.message === 'loginFailed' && enabled) await forget()
		} finally {
			if (controller === task.current) {
				task.current = null
				setProgress(null)
			}
		}
	}

	return (
		<ScrollView style={s.screen} keyboardShouldPersistTaps="handled" contentContainerStyle={mainStyles.contentMainContainer(insets)}>
			<View style={s.body}>
				<View style={s.row}>
					<Button label={translate('Back')} onPress={() => navigation.goBack()}>
						<Icon name="chevron-left" size={16} color={cream} />
					</Button>
					<Text style={s.heading}>{t('title')}</Text>
				</View>
				<ReviewCover>
					<Text style={s.brand}>VICI   /   {server ? 'NAVIDROME' : 'LISTENBRAINZ'}</Text>
					<Text style={s.year}>{year}</Text>
					<View style={s.row}>
						{[-1, 1].map(step => (
							<Button key={step} disabled={busy || year + step > now || year + step < 1970}
								onPress={() => setYear(year + step)} label={t(step < 0 ? 'previous' : 'next')}>
								<Icon name={step < 0 ? 'arrow-left' : 'arrow-right'} size={16} color={cream} />
							</Button>
						))}
					</View>
				</ReviewCover>
				<View style={s.panel}>
					<View style={s.row}>
						{[false, true].map(value => <Button key={String(value)} style={s.grow} selected={server === value} disabled={busy}
							label={value ? 'Navidrome' : 'ListenBrainz'} onPress={() => setServer(value)} />)}
					</View>
					{!server && <TextInput value={user} onChangeText={setUser} editable={!busy} autoCorrect={false} autoCapitalize="none"
						accessibilityLabel={t('username')} placeholder={t('username')} placeholderTextColor="#bca6ae" style={s.input} />}
					{server && <View style={s.row}>
						<Button style={s.grow} selected={!summary} disabled={busy} onPress={() => setSummary(false)} label={t('history')} />
						<Button style={s.grow} selected={summary} disabled={busy} onPress={() => setSummary(true)} label={t('snapshot')} />
					</View>}
					<Text style={s.note}>{t(exact ? 'historyNote' : server ? 'serverNote' : 'lbNote')}</Text>
					{exact && !!scope && <>
						<Text style={s.action}>{config.username} · {config.url}</Text>
						{!enabled && !blocked && <>
							{!/^https:\/\//i.test(config.url) && <Text style={s.accent}>{t('httpWarning')}</Text>}
							<TextInput secureTextEntry autoCapitalize="none" autoCorrect={false} value={password}
								onChangeText={setPassword} editable={!busy} accessibilityLabel={t('password')}
								placeholder={t('password')} placeholderTextColor="#bca6ae" style={s.input} />
							{Platform.OS !== 'web' && <View style={s.row}>
								<View style={s.grow}>
									<Text style={s.action}>{t('eachYear')}</Text>
									<Text style={s.note}>{t('remember')}</Text>
								</View>
								<Switch accessibilityLabel={t('eachYear')} disabled={busy} value={remember} onValueChange={setRemember} />
							</View>}
						</>}
						{enabled && <Button disabled={busy} label={t('forget')} onPress={forget} />}
						{(enabled || remember) && <Text style={s.note}>{t('annual')}</Text>}
					</>}
					{!server && user.trim() && user.trim() === settings.listenBrainzUser?.trim() ? <Text style={s.note}>{t('annual')}</Text> : null}
					{!!data?.savedAt && <Text style={s.accent}>{t(data.complete ? 'savedYear' : 'savedPreview', { date: new Date(data.savedAt).toLocaleDateString() })}</Text>}
					{data?.missing > 0 && <Text style={s.note}>{t('noMetadata', { n: data.missing })}</Text>}
					{!!blocked && <Text style={s.accent}>{t(blocked)}</Text>}
					{!!error && <Text accessibilityRole="alert" style={s.accent}>{t(error)}</Text>}
					{busy ? <View style={s.row}>
						<ActivityIndicator color={gold} />
						<Text style={[s.note, s.grow]}>{t(progress.total ? 'metadataProgress' : 'progress', progress)}</Text>
						<Button onPress={() => task.current?.abort()} label={t('cancel')} />
					</View> : <Button selected disabled={!!blocked || (!server && !user.trim()) || (exact && !enabled && !password)}
						onPress={collect} label={t(data ? 'refresh' : 'collect')} />}
				</View>
				{data?.undated > 0 && <Text style={s.note}>{t('missing', { n: data.undated })}</Text>}
				{data && (data.total ? <Results key={data.savedAt || 0} data={data} /> : <Text style={s.action}>{t('empty')}</Text>)}
			</View>
		</ScrollView>
	)
}

export default YearReview

const s = StyleSheet.create({
	screen: { backgroundColor: '#110d14' },
	body: { width: '100%', maxWidth: 650, alignSelf: 'center', padding: 16, gap: 14 },
	row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
	grow: { flex: 1 },
	wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
	brand: { color: cream, letterSpacing: 1.6, fontSize: 11, fontWeight: '800' },
	year: { color: cream, fontSize: 62, fontWeight: '800', letterSpacing: -3, marginBottom: 8 },
	panel: { borderRadius: 22, padding: 17, backgroundColor: '#271c26', gap: 12 },
	heading: { color: cream, fontWeight: '800', fontSize: 22, letterSpacing: -0.5 },
	input: { color: cream, fontSize: 16, paddingHorizontal: 14, paddingVertical: 11, backgroundColor: '#19131d', borderRadius: 14 },
	button: { borderRadius: 15, paddingHorizontal: 14, paddingVertical: 10, minHeight: 44, minWidth: 44, backgroundColor: '#493140', justifyContent: 'center', alignItems: 'center' },
	action: { color: cream, fontSize: 15, fontWeight: '700' },
	selected: { backgroundColor: gold },
	ink: { color: '#291725' },
	dim: { opacity: 0.46 },
	note: { color: '#d8c6ce', fontSize: 13, lineHeight: 19 },
	accent: { color: gold, fontWeight: '700' },
	big: { marginTop: -10, fontSize: 54, fontWeight: '800', color: gold, letterSpacing: -1.5 },
	value: { color: cream, fontSize: 23, fontWeight: '800' },
	grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 },
	stat: { width: '50%', paddingRight: 6 },
	entry: { flexDirection: 'row', gap: 12, alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#ffffff30', paddingTop: 10 },
	index: { fontWeight: '800', fontSize: 16, color: '#ed978a' },
	divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#ffffff30', paddingTop: 12, gap: 4 },
	bars: { flexDirection: 'row', alignItems: 'stretch' },
	column: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 6 },
	bar: { width: '69%', borderRadius: 5, maxWidth: 32 },
})
