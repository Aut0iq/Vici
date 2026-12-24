import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findPlaylists, playlistIndex } from '../app/utils/playlists.js'

const data = [
	{ id: 1, name: 'Мой рок', created: '2022', changed: '2025' },
	{ id: 2, name: 'Рок 2025', created: '2023', changed: '2024' },
	{ id: 3, name: 'Рок', created: '2021', changed: '2026' },
	{ id: 4, name: 'Ёлка', comment: '#user-pin' },
	{ id: 5, name: '🌙 Night Mix', comment: '#someone-pin' },
	{ id: 6, name: '90-е' },
	{ id: 7, name: '  night' },
]
const ids = items => items.map(item => item.id)

test('matches full names first, then prefixes and substrings', () => {
	assert.deepEqual(ids(findPlaylists(data, '  рОк ')), [3, 2, 1])
	assert.deepEqual(ids(findPlaylists(data, 'ЕЛКА')), [4])
	assert.deepEqual(ids(findPlaylists(data, 'night   MIX')), [5])
	assert.deepEqual(ids(findPlaylists(data, 'N')), [7, 5])
	assert.deepEqual(findPlaylists(data, '   '), [])
})

test('letter offsets land on each first playlist with pins kept separate', () => {
	const { items, offsets } = playlistIndex(data, 'user')
	assert.equal(offsets.get('★'), 0)
	assert.equal(items[0].id, 4)
	assert.equal(offsets.has('Ё'), false)
	assert.equal(items[offsets.get('М')].id, 1)
	assert.deepEqual(ids(items.slice(offsets.get('Р'), offsets.get('Р') + 2)), [3, 2])
	assert.deepEqual(ids(items.slice(offsets.get('N'), offsets.get('N') + 2)).sort(), [5, 7])
	assert.equal(offsets.get('#'), items.length - 1)
	assert.deepEqual(ids(data), [1, 2, 3, 4, 5, 6, 7])
})

test('reindexing after a deletion or unpinning updates the available letters', () => {
	const { items, offsets } = playlistIndex(data.slice(1), 'another')
	assert.equal(offsets.has('М'), false)
	assert.equal(offsets.has('★'), false)
	assert.equal(items[offsets.get('Ё')].id, 4)
	assert.equal(playlistIndex([], 'user').offsets.size, 0)
})

test('date sorting stays available and keeps pinned playlists at the top', () => {
	for (const [order, expected] of [['oldest', [4, 3, 1, 2]], ['newest', [4, 2, 1, 3]], ['changed', [4, 3, 1, 2]]]) {
		const { items, offsets } = playlistIndex(data.slice(0, 4), 'user', order)
		assert.deepEqual(ids(items), expected)
		assert.equal(offsets.size, 0)
	}
})
