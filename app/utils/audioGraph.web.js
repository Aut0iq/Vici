let graph = null
let elements = null

export const audioElements = () => {
	if (!elements) {
		const first = document.getElementById('audio')
		const second = document.createElement('audio')
		second.crossOrigin = first.crossOrigin
		elements = [first, second]
	}
	return elements
}

// A media element can only be attached to one AudioContext. The visualizer
// follows the same mix as the listener, even when the active element changes.
export const getGraph = () => {
	if (graph) return graph
	const Context = window.AudioContext || window.webkitAudioContext
	if (!Context) return null
	const context = new Context()
	const source = context.createGain()
	source.connect(context.destination)
	const gains = new Map()
	for (const element of audioElements()) {
		const gain = context.createGain()
		context.createMediaElementSource(element).connect(gain)
		gain.connect(source)
		gains.set(element, gain.gain)
	}
	graph = { context, source, gains }
	return graph
}

export const resumeGraph = () => graph?.context.resume().catch(() => { })
