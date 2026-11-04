import type { TrackSortDirection, TrackSortField } from '../../../utils/trackSorting';

// src/library/core/trackSort/trackSortScope.ts
// 曲目列表排序的「地方」：一个集合页面就是一个 scope，各记各的排序，互不影响。
// - 具体集合（专辑 / 歌手 / 歌单）用 `source:type:id`：同一个专辑下次进去还是上次选的排序；
// - 合成列表（全部曲目 / 随机 / 收藏 / 最近加入…）也有自己的稳定 id，同样各记各的；
// - 没有记录时用这个 scope 的默认：专辑是音轨号升序（专辑本来就该按曲序看），其余是标题升序。

export type TrackSortScope = {
    /** 存进存储用的键。 */
    key: string;
    /** 默认值按这个挑（专辑有一份不一样的默认）。 */
    kind: 'album' | 'other';
};

export type TrackSortChoice = { field: TrackSortField; direction: TrackSortDirection };

/** 专辑页的默认：音轨号升序。 */
export const DEFAULT_ALBUM_TRACK_SORT: TrackSortChoice = Object.freeze({ field: 'track', direction: 'asc' });
/** 其余列表的默认：标题升序。 */
export const DEFAULT_TRACK_SORT: TrackSortChoice = Object.freeze({ field: 'name', direction: 'asc' });

const NO_COLLECTION: TrackSortScope = Object.freeze({ key: 'none', kind: 'other' as const });

/** 集合描述 → scope（identity 用 source/type/id，见契约的 LibraryCollectionIdentity）。 */
export const trackSortScopeOf = (
    collection: { source?: string; type?: string; id?: string | number } | null | undefined,
): TrackSortScope => {
    if (!collection?.source || !collection.type) return NO_COLLECTION;
    return {
        key: `${collection.source}:${collection.type}:${String(collection.id ?? '')}`,
        kind: collection.type === 'album' ? 'album' : 'other',
    };
};

export const defaultTrackSortForScope = (scope: TrackSortScope): TrackSortChoice => (
    scope.kind === 'album' ? DEFAULT_ALBUM_TRACK_SORT : DEFAULT_TRACK_SORT
);