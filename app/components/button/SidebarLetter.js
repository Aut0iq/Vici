import React from 'react'
import { View, PanResponder, Platform, StyleSheet } from 'react-native'
import { BlurView } from 'expo-blur'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import GlassView, { USE_BLUR } from '~/components/GlassView'
import Text from '~/components/Text'
import { useTheme } from '~/contexts/theme'

const IndexGlass = ({ radius, preview = false }) => {
	const theme = useTheme()
	return (
		<View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
			{USE_BLUR && <BlurView
				style={StyleSheet.absoluteFill}
				intensity={preview ? 48 : 26}
				tint={theme.barStyle === 'dark' ? 'light' : 'dark'}
				experimentalBlurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined}
			/>}
			<GlassView radius={radius} intensity={preview ? 0.52 : 0.3} style={StyleSheet.absoluteFill} />
		</View>
	)
}

const SideBarLetter = ({ alpha = [], onPress, bottom = 0 }) => {
	const theme = useTheme()
	const insets = useSafeAreaInsets()
	const [available, setAvailable] = React.useState(0)
	const [active, setActive] = React.useState(null)
	const start = React.useRef(0)
	const last = React.useRef(null)
	const height = Math.min(available, alpha.length * 22)
	const cell = alpha.length ? height / alpha.length : 0
	// On short screens show fewer labels but keep every letter reachable by dragging.
	const stride = cell ? Math.ceil(8 / cell) : 1
	const jump = React.useCallback(y => {
		if (!cell) return
		const index = Math.max(0, Math.min(alpha.length - 1, Math.floor(y / cell)))
		const letter = alpha[index]
		if (last.current === letter) return
		last.current = letter
		setActive(letter)
		onPress?.(letter)
	}, [alpha, cell, onPress])
	const end = () => {
		last.current = null
		setActive(null)
	}
	const responder = React.useMemo(() => PanResponder.create({
		onStartShouldSetPanResponder: () => true,
		onPanResponderGrant: event => {
			start.current = event.nativeEvent.locationY
			jump(start.current)
		},
		onPanResponderMove: (_, gesture) => jump(start.current + gesture.dy),
		onPanResponderRelease: end,
		onPanResponderTerminate: end,
		onPanResponderTerminationRequest: () => false,
	}), [jump])

	if (!alpha.length) return null
	return (
		<View pointerEvents="box-none" onLayout={event => setAvailable(event.nativeEvent.layout.height)}
			style={{ position: 'absolute', top: insets.top + 8, right: insets.right + 3, bottom,
				zIndex: 1000, justifyContent: 'center', alignItems: 'center', width: 30 }}>
			{!!height && <View {...responder.panHandlers} style={{ width: 30, height }}>
				<IndexGlass radius={15} />
				<View pointerEvents="none">
					{alpha.map((letter, index) => (
						<View key={index} style={{ height: cell, justifyContent: 'center' }}>
							{index % stride === 0 && <Text allowFontScaling={false}
								style={{ color: active === letter ? theme.primaryTouch : theme.primaryText,
									fontWeight: '600', fontSize: Math.min(13, Math.max(8, cell * stride - 1)),
									lineHeight: Math.floor(cell * stride), includeFontPadding: false, textAlign: 'center' }}>
								{letter}
							</Text>}
						</View>
					))}
				</View>
			</View>}
			{active && <View pointerEvents="none" style={{ position: 'absolute', right: 42,
				width: 58, height: 58, justifyContent: 'center', alignItems: 'center' }}>
				<IndexGlass radius={22} preview />
				<Text style={{ color: theme.primaryText, fontSize: 28, fontWeight: 'bold' }}>{active}</Text>
			</View>}
		</View>
	)
}

export default SideBarLetter
