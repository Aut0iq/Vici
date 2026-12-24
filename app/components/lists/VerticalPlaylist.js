import React from 'react'
import { View } from 'react-native'
import { LegendList } from '@legendapp/list'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useConfig } from '~/contexts/config'
import { useTheme } from '~/contexts/theme'
import { playlistIndex } from '~/utils/playlists'
import mainStyles from '~/styles/main'
import size from '~/styles/size'
import Text from '~/components/Text'
import PlaylistItem from '~/components/item/PlaylistItem'
import OptionsPlaylists from '~/components/options/OptionsPlaylists'
import SideBarLetter from '~/components/button/SidebarLetter'

const VerticalPlaylist = ({ playlists, order, header, onRefresh }) => {
	const { username } = useConfig()
	const theme = useTheme()
	const insets = useSafeAreaInsets()
	const scroll = React.useRef(null)
	const [optionId, setOptionId] = React.useState(null)
	const [deleted, setDeleted] = React.useState([])
	const { items, offsets } = React.useMemo(() => {
		const visible = playlists.filter(item => !deleted.includes(item.id))
		return playlistIndex(visible, username, order)
	}, [playlists, deleted, username, order])
	const letters = React.useMemo(() => [...offsets.keys()], [offsets])
	const labels = React.useMemo(() => new Map([...offsets].map(([letter, index]) => [index, letter])), [offsets])
	const indexed = letters.length > 0
	const selectOption = index => setOptionId(items[index]?.id ?? null)
	const jumpToLetter = React.useCallback(letter => {
		const index = offsets.get(letter)
		if (index !== undefined) scroll.current?.scrollToIndex({ index, animated: false, viewOffset: insets.top + 8 })
	}, [offsets, insets.top])

	return <>
		<LegendList
			ref={scroll}
			data={items}
			style={{ flex: 1 }}
			contentContainerStyle={mainStyles.contentMainContainer(insets)}
			showsVerticalScrollIndicator={false}
			keyExtractor={item => String(item.id)}
			ListHeaderComponent={header}
			estimatedItemSize={size.image.small + 10}
			getEstimatedItemSize={index => size.image.small + 10 + (labels.has(index) ? 36 : 0)}
			renderItem={({ item, index }) => (
				<View style={{ paddingLeft: 20, paddingRight: indexed ? 40 : 20 }}>
					{labels.has(index) && (
						<Text style={{ height: 36, fontSize: 18, fontWeight: 'bold', color: theme.primaryTouch }}>
							{labels.get(index)}
						</Text>
					)}
					<PlaylistItem playlist={item} index={index} setIndexOption={selectOption} />
				</View>
			)}
		/>
		{indexed && <SideBarLetter alpha={letters} bottom={insets.bottom + 160} onPress={jumpToLetter} />}
		<OptionsPlaylists
			playlists={items}
			indexOption={items.findIndex(item => item.id === optionId)}
			setIndexOption={selectOption}
			deletePlaylists={deleted}
			setDeletePlaylists={setDeleted}
			onRefresh={onRefresh}
		/>
	</>
}

export default VerticalPlaylist
