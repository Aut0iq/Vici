import React from 'react'
import { View, StyleSheet, Pressable } from 'react-native'
import Text, { TextInput } from '~/components/Text'
import { useTranslation } from 'react-i18next'
import Icon from 'react-native-vector-icons/FontAwesome'

import { useConfig } from '~/contexts/config'
import { useCachedAndApi, getApi } from '~/utils/api'
import { useSettings } from '~/contexts/settings'
import { useTheme } from '~/contexts/theme'
import RotateIconButton from '~/components/button/RotateIconButton'
import IconButton from '~/components/button/IconButton'
import mainStyles from '~/styles/main'
import SongsList from '~/components/lists/SongsList'
import VerticalPlaylist from '~/components/lists/VerticalPlaylist'
import size from '~/styles/size'
import ScreenBackground from '~/components/ScreenBackground'

const Playlists = ({ navigation }) => {
	const { t } = useTranslation()
	const config = useConfig()
	const settings = useSettings()
	const theme = useTheme()
	const [newPlaylist, setNewPlaylist] = React.useState(null)

	const [favorited, refreshFavorited] = useCachedAndApi([], 'getStarred2', null, (json, setData) => {
		setData(json?.starred2?.song)
	}, [])

	const [playlists, refreshPlaylists] = useCachedAndApi([], 'getPlaylists', null, (json, setData) => {
		setData(json?.playlists?.playlist || [])
	}, [])

	const [alphabetical, setAlphabetical] = React.useState(false)
	const order = alphabetical ? 'title' : settings.orderPlaylist

	const onRefresh = (rotate) => {
		rotate()
		refreshFavorited()
		refreshPlaylists()
	}

	const addPlaylist = () => {
		if (!newPlaylist?.length) return
		getApi(config, 'createPlaylist', { name: newPlaylist })
			.then(() => {
				setNewPlaylist(null)
				refreshPlaylists()
			})
	}

	const header = (
		<View style={{ paddingRight: order === 'title' && playlists.length ? 18 : 0 }}>
			<View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginEnd: 20, marginTop: 30, marginBottom: 20 }}>
				<Text style={[mainStyles.mainTitle(theme), { flexShrink: 1, marginBottom: 0, marginTop: 0 }]}>{t('Your Playlists')}</Text>
				<RotateIconButton
					icon="refresh"
					size={size.icon.large}
					color={theme.primaryText}
					style={{ paddingHorizontal: 10 }}
					onPress={onRefresh}
				/>
			</View>
			<Pressable
				style={({ pressed }) => ([mainStyles.opacity({ pressed }), styles.subTitleParent, { marginTop: 0 }])}
				onPress={() => navigation.navigate('Favorited')}
			>
				<Icon name="heart" size={size.icon.small} color={theme.primaryTouch} style={{ marginEnd: 10 }} />
				<Text style={[mainStyles.subTitle(theme), { flex: 1 }]}>{t('Favorited')}</Text>
				<Text style={{ color: theme.secondaryText, fontWeight: 'bold', fontSize: 15 }}>
					{favorited?.length} <Icon name="chevron-right" size={15} color={theme.secondaryText} />
				</Text>
			</Pressable>
			<SongsList songs={favorited?.slice(0, settings.previewFavorited)} listToPlay={favorited} />

			<View style={[styles.subTitleParent, { marginTop: 10 }]}>
				{
					newPlaylist !== null ?
						<>
							<TextInput
								style={{
									height: 40,
									borderColor: theme.glassEdge || 'gray',
									borderWidth: 1,
									borderRadius: 14,
									backgroundColor: theme.glass,
									color: theme.primaryText,
									flex: 1,
									paddingHorizontal: 10,
									outline: 'none',
								}}
								onSubmitEditing={() => addPlaylist()}
								autoFocus={true}
								onChangeText={text => setNewPlaylist(text)}
								value={newPlaylist}
							/>
							<IconButton
								icon={newPlaylist?.length > 0 ? 'plus' : 'times'}
								size={size.icon.tiny}
								color={theme.secondaryText}
								style={{ padding: 10, paddingStart: 20 }}
								onPress={() => newPlaylist?.length > 0 ? addPlaylist() : setNewPlaylist(null)} />
						</> :
						<>
							<Icon name="list-ul" size={size.icon.small} color={theme.primaryTouch} style={{ marginEnd: 10 }} />
							<Text style={[mainStyles.subTitle(theme), { flex: 1 }]}>{t('Playlists')}</Text>
							{settings.orderPlaylist !== 'title' && (
								<Pressable accessibilityRole="button" accessibilityLabel={t('settings.playlists.Title')}
									accessibilityState={{ selected: alphabetical }}
									style={{ padding: 10 }} onPress={() => setAlphabetical(value => !value)}>
									<Icon name="sort-alpha-asc" size={size.icon.tiny}
										color={alphabetical ? theme.primaryTouch : theme.secondaryText} />
								</Pressable>
							)}
							<IconButton
								icon="plus"
								size={size.icon.tiny}
								color={theme.secondaryText}
								style={{ padding: 10 }}
								onPress={() => newPlaylist?.length > 0 ? addPlaylist() : setNewPlaylist('')} />
						</>
				}
			</View>
		</View>
	)

	return (
		<ScreenBackground>
			<VerticalPlaylist playlists={playlists} order={order} header={header} onRefresh={refreshPlaylists} />
		</ScreenBackground>
	)
}

const styles = StyleSheet.create({
	subTitleParent: {
		flexDirection: 'row',
		alignItems: 'center',
		marginTop: 10,
		marginBottom: 17,
		...mainStyles.stdVerticalMargin
	},
})

export default Playlists
