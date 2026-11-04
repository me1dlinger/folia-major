import { beforeEach, describe, expect, it } from 'vitest';
import {
    DEFAULT_ALBUM_TRACK_SORT,
    DEFAULT_TRACK_SORT,
    defaultTrackSortForScope,
    trackSortScopeOf,
} from '@/library/core/trackSort/trackSortScope';
import { useTrackListSortStore } from '@/library/core/trackSort/useTrackListSortStore';

// test/unit/library/core/trackSortScope.test.ts
// 曲目列表的排序是**每个列表自己一份**（scope 按集合身份算）：在专辑 A 改了排序，专辑 B 与别的列表都不受影响；
// 没记录过的 scope 用它的默认（专辑＝音轨号升序，其余＝标题升序）。

const albumScope = (id: string) => trackSortScopeOf({ source: 'navidrome', type: 'album', id });
const playlistScope = (id: string) => trackSortScopeOf({ source: 'navidrome', type: 'playlist', id });

describe('track sort scopes', () => {
    beforeEach(() => {
        useTrackListSortStore.setState({ choices: {} });
    });

    it('keys a scope by the collection identity and keeps a kind for the default', () => {
        expect(albumScope('al-1')).toEqual({ key: 'navidrome:album:al-1', kind: 'album' });
        expect(playlistScope('pl-1')).toEqual({ key: 'navidrome:playlist:pl-1', kind: 'other' });
        // 合成列表（全部曲目 / 随机 / 收藏 / 最近加入…）也有自己的稳定 id，所以也各记各的。
        expect(trackSortScopeOf({ source: 'navidrome', type: 'songs', id: '__navi_all_songs__' }).key)
            .toBe('navidrome:songs:__navi_all_songs__');
        // 没有集合时给一个空 scope，而不是崩掉。
        expect(trackSortScopeOf(undefined)).toMatchObject({ kind: 'other' });
    });

    it('defaults an album to track order and the rest to title', () => {
        expect(defaultTrackSortForScope(albumScope('al-1'))).toBe(DEFAULT_ALBUM_TRACK_SORT);
        expect(defaultTrackSortForScope(playlistScope('pl-1'))).toBe(DEFAULT_TRACK_SORT);
        // 没记录过时读到的就是默认。
        const store = useTrackListSortStore.getState();
        expect(store.choiceFor(albumScope('al-1'))).toEqual({ field: 'track', direction: 'asc' });
        expect(store.choiceFor(playlistScope('pl-1'))).toEqual({ field: 'name', direction: 'asc' });
    });

    it('remembers each list on its own: one album changing does not move the others', () => {
        const store = useTrackListSortStore.getState();
        store.setField(albumScope('al-1'), 'playCount');
        store.setDirection(albumScope('al-1'), 'desc');

        const after = useTrackListSortStore.getState();
        expect(after.choiceFor(albumScope('al-1'))).toEqual({ field: 'playCount', direction: 'desc' });
        // 另一张专辑、别的列表、以及同一个分区的另一首歌单，都还是各自的默认/自己的记录。
        expect(after.choiceFor(albumScope('al-2'))).toEqual({ field: 'track', direction: 'asc' });
        expect(after.choiceFor(playlistScope('pl-1'))).toEqual({ field: 'name', direction: 'asc' });
        expect(after.choices).toEqual({ 'navidrome:album:al-1': { field: 'playCount', direction: 'desc' } });
    });

    it('toggles only the direction of that one list', () => {
        const store = useTrackListSortStore.getState();
        store.toggleDirection(playlistScope('pl-1'));
        expect(useTrackListSortStore.getState().choiceFor(playlistScope('pl-1'))).toEqual({ field: 'name', direction: 'desc' });
        expect(useTrackListSortStore.getState().choiceFor(playlistScope('pl-2'))).toEqual({ field: 'name', direction: 'asc' });
    });
});