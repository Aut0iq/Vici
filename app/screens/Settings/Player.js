import React from 'react'
import { View, ScrollView, AppState, Platform, PermissionsAndroid } from 'react-native'
import Text from '~/components/Text'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'

import { useSettings } from '~/contexts/settings'
import { useSetSettings } from '~/contexts/settings'
import { useTheme } from '~/contexts/theme'
import ButtonMenu from '~/components/settings/ButtonMenu'
import ButtonSwitch from '~/components/settings/ButtonSwitch'
import Header from '~/components/Header'
import mainStyles from '~/styles/main'
import SelectItem from '~/components/settings/SelectItem'
import {
	isIgnoringBatteryOptimizations,
	openBatteryOptimizationSettings,
} from '~/../modules/audio-route'
import { CROSSFADE_OPTIONS } from '~/utils/crossfade'
import settingStyles from '~/styles/settings'

const FORMATS = [
	{ name: 'Raw', value: 'raw' },
	{ name: 'MP3', value: 'mp3' },
	{ name: 'AAC', value: 'aac' },
	{ name: 'Opus', value: 'opus' },
]

const BITRATES = [
	{ name: 'Default', value: 0 },
	{ name: '32', value: 32 },
	{ name: '48', value: 48 },
	{ name: '64', value: 64 },
	{ name: '80', value: 80 },
	{ name: '96', value: 96 },
	{ name: '112', value: 112 },
	{ name: '128', value: 128 },
	{ name: '160', value: 160 },
	{ name: '192', value: 192 },
	{ name: '256', value: 256 },
	{ name: '320', value: 320 },
]

const PlayerSettings = () => {
	const { t } = useTranslation()
	const insets = useSafeAreaInsets()
	const theme = useTheme()
	const settings = useSettings()
	const setSettings = useSetSettings()
	const [batteryFree, setBatteryFree] = React.useState(null)

	React.useEffect(() => {
		const check = () => isIgnoringBatteryOptimizations().then(setBatteryFree)
		check()
		const subscription = AppState.addEventListener('change', (state) => {
			if (state === 'active') check()
		})
		return () => subscription.remove()
	}, [])

	const togglePlayOnConnect = async () => {
		const enabled = !settings.playOnHeadphonesConnect
		if (enabled && Platform.OS === 'android' && Platform.Version >= 31) {
			await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT).catch(() => null)
		}
		setSettings({ ...settings, playOnHeadphonesConnect: enabled })
	}

	return (
		<ScrollView showsVerticalScrollIndicator={false}
			style={mainStyles.mainContainer(theme)}
			contentContainerStyle={mainStyles.contentMainContainer(insets)}
		>
			<Header title={t("Player")} />

			<View style={settingStyles.contentMainContainer}>
				<Text style={settingStyles.titleContainer(theme)}>{t('settings.player.Headphones')}</Text>
				<View style={[settingStyles.optionsContainer(theme), { marginBottom: 5 }]}>
					<ButtonSwitch
						title={t('settings.player.Play on connect')}
						icon="headphones"
						value={settings.playOnHeadphonesConnect}
						onPress={togglePlayOnConnect}
					/>
					<ButtonMenu
						title={batteryFree ? t('settings.player.Background allowed') : t('settings.player.Allow background')}
						icon={batteryFree ? 'check' : 'battery-half'}
						onPress={() => openBatteryOptimizationSettings()}
						isLast
					/>
				</View>
				<Text style={settingStyles.description(theme)}>{t('settings.player.Play on connect Description')}</Text>

				<View style={[settingStyles.optionsContainer(theme), { marginBottom: 5 }]}>
					<ButtonSwitch
						title={t('settings.player.Normalize')}
						icon="volume-up"
						value={settings.normalizeVolume}
						onPress={() => setSettings({ ...settings, normalizeVolume: !settings.normalizeVolume })}
						isLast
					/>
				</View>
				<Text style={settingStyles.description(theme)}>{t('settings.player.Normalize Description')}</Text>

				<Text style={settingStyles.titleContainer(theme)}>{t('settings.player.Crossfade')}</Text>
				<View style={[settingStyles.optionsContainer(theme), { marginBottom: 5 }]}>
					{CROSSFADE_OPTIONS.map(seconds => (
						<SelectItem
							key={seconds}
							text={seconds ? t('settings.player.Seconds', { seconds }) : t('settings.player.Off')}
							icon={seconds ? 'exchange' : 'ban'}
							isSelect={settings.crossfadeSeconds === seconds}
							onPress={() => setSettings({ ...settings, crossfadeSeconds: seconds })}
						/>
					))}
				</View>
				<Text style={settingStyles.description(theme)}>{t('settings.player.Crossfade Description')}</Text>

				<Text style={settingStyles.titleContainer(theme)}>{t('settings.player.Stream format')}</Text>
				<View style={[settingStyles.optionsContainer(theme), { marginBottom: 5 }]}>
					{FORMATS.map((item, index) => (
						<SelectItem
							key={index}
							text={item.name}
							icon={'file-audio-o'}
							isSelect={item.value === settings.streamFormat}
							onPress={() => {
								setSettings({ ...settings, streamFormat: item.value })
							}}
						/>
					))}
				</View>
				<Text style={settingStyles.description(theme)}>{t('settings.player.Stream format Description')}</Text>

				<Text style={settingStyles.titleContainer(theme)}>{t('settings.player.Max bitrate')}</Text>
				<View style={[settingStyles.optionsContainer(theme), { marginBottom: 5 }]}>
					{
						BITRATES.map((item, index) => (
							<SelectItem
								key={index}
								text={item.name}
								icon={'tachometer'}
								isSelect={item.value === settings.maxBitRate}
								onPress={() => {
									setSettings({ ...settings, maxBitRate: item.value })
								}}
								disabled={settings.streamFormat === 'raw'}
							/>
						))
					}
				</View>
				<Text style={settingStyles.description(theme)}>{t('settings.player.Max bitrate Description')}</Text>

				<Text style={settingStyles.titleContainer(theme)}>{t('Play similar songs')}</Text>
				<View style={settingStyles.optionsContainer(theme)}>
					<ButtonSwitch
						title={t('settings.player.Play seed first')}
						value={settings.playSeedFirst}
						onPress={() => setSettings({ ...settings, playSeedFirst: !settings.playSeedFirst })}
						isLast
					/>
				</View>
				<Text style={settingStyles.titleContainer(theme)}>{t('Queue')}</Text>
				<View style={settingStyles.optionsContainer(theme, true)}>
					<ButtonSwitch
						title={t('Enable repeat queue')}
						value={settings.repeatQueue}
						onPress={() => setSettings({ ...settings, repeatQueue: !settings.repeatQueue })}
					/>
					<ButtonSwitch
						title={t('settings.player.Save last queue')}
						value={settings.saveQueue}
						onPress={() => setSettings({ ...settings, saveQueue: !settings.saveQueue })}
						isLast
					/>
				</View>
				<Text style={settingStyles.description(theme)}>{t('settings.player.Save last queue Description')}</Text>
			</View>
		</ScrollView>
	)
}

export default PlayerSettings