import React from 'react'
import { View, StyleSheet, Pressable } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useTranslation } from 'react-i18next'
import Icon from 'react-native-vector-icons/FontAwesome'

import Text from '~/components/Text'
import { reviewYear } from '~/utils/reviewArchive'

const Record = React.memo(({ size }) => (
	<View pointerEvents="none" style={[styles.record, { width: size, height: size, borderRadius: size / 2, right: -size * 0.21 }]}>
		<LinearGradient colors={['#120f19', '#4b3546', '#17141f', '#3a2837', '#0e0b13']}
			start={{ x: 0.3, y: 0 }} end={{ x: 0.7, y: 1 }} style={StyleSheet.absoluteFill} />
		{Array.from({ length: 13 }, (_, i) => {
			const d = size * (0.95 - i * 0.046)
			return <View key={i} style={[styles.groove, { width: d, height: d, borderRadius: d / 2 }]} />
		})}
		<View style={[styles.label, { width: size * 0.34, height: size * 0.34, borderRadius: size }]}>
			<View style={styles.center} />
		</View>
	</View>
))
Record.displayName = 'Record'

export const ReviewCover = ({ compact = false, children }) => (
	<LinearGradient style={[styles.cover, compact && styles.compact]} colors={['#63233c', '#af4051', '#f68451']}
		start={{ x: 0, y: 0.8 }} end={{ x: 1, y: 0 }}>
		<Record size={compact ? 112 : 248} />
		{children}
	</LinearGradient>
)

export const ReviewBanner = ({ onPress }) => {
	const { t } = useTranslation()
	return (
		<Pressable accessibilityRole="button" onPress={onPress} style={styles.banner}>
			<ReviewCover compact>
				<Text style={styles.bannerTitle}>{t('yearReview.title')}  {reviewYear()}</Text>
				<Icon name="long-arrow-right" color="#ffdc97" size={19} />
			</ReviewCover>
		</Pressable>
	)
}

const styles = StyleSheet.create({
	cover: { borderRadius: 24, overflow: 'hidden', justifyContent: 'center', padding: 22, minHeight: 170 },
	banner: { marginHorizontal: 20, marginVertical: 10 },
	compact: { flexDirection: 'row', justifyContent: 'flex-start', alignItems: 'center', gap: 12, paddingVertical: 14, paddingRight: 96, minHeight: 56, borderRadius: 18 },
	bannerTitle: { flexShrink: 1, fontSize: 16, fontWeight: '800', color: '#fff3de' },
	record: { position: 'absolute', justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
	groove: { position: 'absolute', borderWidth: 1, borderColor: '#f6bac823' },
	label: { backgroundColor: '#ffca76', justifyContent: 'center', alignItems: 'center', borderWidth: 4, borderColor: '#db7456' },
	center: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#25151f' },
})
